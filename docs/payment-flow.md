# Payment Flow

Status: implemented in `packages/fees/src/settlement.ts` (pure, tested) and
`services/api/src/payments/paystack.ts` (adapter with mock mode).

## Principles

1. **Split with Paystack**, `bearer_type: "all-proportional"` where supported:
   restaurants bear the processing cost on their share; MunchMap bears it on its fees.
2. **Record the ACTUAL fee** Paystack returns per transaction
   (`payments.paystack_fee_cents` + per-party allocation). Never hardcode 2.9% + R1
   for accounting. (The mock adapter's 2.9% + R1 model is a test stand-in only.)
3. **No restaurant wallet.** Settlement information lives in `payment_breakdowns`.
4. **No cash on delivery. No card on delivery at launch.**
5. Payment methods at launch: **card, EFT, Munch Credits** (combinable with card).
   Apple Pay / Google Pay are optional/deferred (Google first).
6. Munch Credits are a **payment tender, not a discount**.

## Delivery modes and where the delivery money goes

| Mode | Customer pays delivery to | Restaurant share includes delivery? | MunchMap share includes delivery? |
|---|---|---|---|
| `UBER_DIRECT` | MunchMap (in its split share) | No | **Yes** — MunchMap pays Uber separately from `delivery_jobs.quote_cents`. Uber is **not** a Paystack subaccount. |
| `RESTAURANT_COURIER` | Restaurant (in its split share) | **Yes** | No |
| `COLLECTION` | — (no delivery) | — | — |

Delivery is **excluded from fee calculations** and **never deducted from restaurant
settlement** — the internal courier cost (`delivery_jobs.quote_cents`) is MunchMap's
own cost line, invisible to the restaurant's settlement.

## Split payload construction

Computed by `computeSettlement()`:

```
restaurant_receivable = post-discount food subtotal
                      + (delivery if RESTAURANT_COURIER)
munchmap_receivable   = charged platform fees
                      + (delivery if UBER_DIRECT)
customer_payable      = restaurant_receivable + munchmap_receivable − credits_applied
```

Paystack transaction (`POST /transaction/initialize`):

```json
{
  "email": "customer@example.com",
  "amount": 29700,
  "currency": "ZAR",
  "reference": "PM_<order_reference>_<suffix>",
  "callback_url": "https://app.example.com/order-status",
  "bearer": "all-proportional",
  "subaccount": "<restaurant paystack_subaccount_code>",
  "split": { "type": "flat", "bearer_type": "all-proportional",
             "subaccounts": [{ "subaccount": "ACCT_...", "amount": 28500 }] }
}
```

- `subaccountAmountCents = min(restaurant_receivable, customer_payable)` — the
  restaurant subaccount is funded first.
- `mainAccountAmountCents = customer_payable − subaccountAmountCents`.
- When MunchMap's share is zero (own-courier orders, no fees), the restaurant
  subaccount carries 100% of the charge and therefore 100% of the processing fee —
  exactly the intended "restaurant bears processing on its share".

## In-restaurant payments through MunchMap

Channels `QR_TABLE`, `DINE_IN`, `COUNTER`, `WAITER` have zero platform fees, but
MunchMap may still process the payment. With `bearer_type: "all-proportional"` and a
zero MunchMap split, the restaurant bears the full processing fee — the locked rule.

## Pay-at-till

`payment_collected_by = restaurant_counter`:

- Requires `pay_at_till_enabled` (card/wallet at till) or `cash_at_till_enabled`
  (till_cash) on the restaurant, and an in-restaurant channel.
- Method stored on the order: `till_cash | till_card | till_wallet | till_other`.
- **No Paystack payment, no split, no fee ledger, no MunchMap refund obligation.**
- The order still exists for KDS, history and reporting.

## Credits + card top-up rules

- Credits are tender: `customer_payable = receivables − credits_applied`.
- `payment_method` on the order becomes `munch_credits` (fully covered) or
  `credits_plus_card` (split tender).
- The Paystack charge is the remainder only.
- **Edge case — credits exceed MunchMap's share:** the restaurant subaccount is capped
  at the card charge; the shortfall is recorded as a `shortfall` leg in
  `payment_breakdowns` and settled off-Paystack per transaction (no wallet). The
  settlement engine emits an explicit warning for this.
- **Fully credits-paid orders:** no Paystack charge at all; the restaurant settlement
  is MunchMap's liability, recorded in `payment_breakdowns`.

## Webhooks and reconciliation

- Signature: HMAC-SHA512 over the raw body with the secret key, timing-safe compare
  (`verifyWebhookSignature`). No processing without a valid signature.
- `charge.success` → mark `payments.status = success`, record
  `paystack_fee_cents` from **verification** (`GET /transaction/verify/:reference` →
  `data.fees`), allocate fee bearing via `recordActualPaystackFee()`, write
  `payment_breakdowns` legs, advance order `payment_status`.
- Order totals are NEVER overwritten from webhook payloads (the source repo trusted
  `data.amount`; here server totals are authoritative).
- Refund events (`refund.processed` / `refund.failed`) update `refunds.status` and
  recompute order `payment_status` (`refunded` / `partially_refunded`).

## Paystack adapter gate (mock → sandbox → live)

| Mode | Trigger | Behaviour |
|---|---|---|
| Mock (default in dev/CI) | no `PAYSTACK_SECRET_KEY`, `sk_test_mock*`, or `PAYSTACK_MOCK=1` | Deterministic local charges/fees; no network. |
| Sandbox | `sk_test_...` real test key + `PAYSTACK_MOCK` unset | Real Paystack test API; test cards. |
| Live | `sk_live_...` | Requires the launch gate: live payment test + Paystack fingerprint stability test (see BUILD_REPORT). |

The adapter throws `PaystackError` with the raw body on non-2xx or `status:false`.

## EFT

EFT is accepted as a Paystack-initiated method where available; unreferenced manual
EFT is out of scope at launch (reconciliation ambiguity + the no-wallet rule).
