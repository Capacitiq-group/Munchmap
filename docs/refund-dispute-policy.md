# Refund & Dispute Policy

Status: operational policy for launch. Implementation: `services/api/src/admin/admin-service.ts`
(refunds), `payments`/`refunds`/`chargebacks` collections, Paystack adapter.

## Core constraint: no restaurant wallet

There is **no restaurant wallet** in MunchMap — no internal balances, no payout runner,
no pending/available buckets. Money flows: customer → Paystack → restaurant subaccount
+ MunchMap main account, split at charge time (`bearer_type: all-proportional`).
Everything after settlement therefore needs one of the mechanisms below.

## Refund paths by settlement state

| State | Mechanism |
|---|---|
| Payment captured, **not yet settled** to the restaurant | **Paystack refund** (`POST /refund`) against the transaction. |
| Payment **already settled** to the restaurant subaccount | **Paystack reversal where possible** (Paystack can claw back from subaccount balances); otherwise, in order: **clawback** via Paystack, **invoice** the restaurant for the refunded amount, or a **settlement hold** applied to the next split (recorded as a `shortfall`/adjustment leg in `payment_breakdowns`). |
| Pay-at-till order | No Paystack payment exists → **no MunchMap refund obligation**; refunds are handled entirely by the restaurant at the till (cash/card), recorded as an `order_adjustments` row for history. |

The refund initiator (owner or admin) records a `refunds` row with status `pending`;
the Paystack webhook (`refund.processed` / `refund.failed`) is the source of truth.
Partial refunds record the exact amount; order `payment_status` recomputes to
`partially_refunded` or `refunded`.

## Platform fee rules on refund

- **`LOW_ORDER_FEE` (R6): non-refundable.** It is MunchMap revenue for facilitating
  the order and is explicitly marked `refundable: false` in `fee_ledger`.
- **`GROUP_ORDER_COORDINATION_FEE`: non-refundable once the group order is submitted**
  (submission creates the immutable financial record). If MunchMap cancels an order
  itself (restaurant cannot fulfil), MunchMap may, at its discretion, refund platform
  fees proactively — this is a courtesy action recorded via `order_adjustments`, never
  an automatic ledger edit.
- **`RESTAURANT_COMMISSION` and `INDIVIDUAL_SERVICE_FEE` are always 0**, so there is
  nothing to refund by definition.
- Restaurant-funded discounts travel with the food refund (the restaurant bears them
  by construction).
- **Munch Credits** used as payment are returned to the customer's credits ledger
  (`refund_reversal` positive entry) with a fresh 30-day expiry, not to their bank
  card. If credits were earned by a qualifying order that is later refunded, the
  earned credits are reversed (`refund_reversal` negative entry) — see credits rules
  in `pricing-fees.md`.

## Chargebacks / disputes

1. Paystack dispute webhook creates a `chargebacks` row (`open`, amount, stage).
2. Evidence window: `evidence_due_at` is tracked; restaurant submits fulfilment
   evidence (order record, KDS ticket, delivery job status, collection code use).
3. Outcomes: `won` (customer's bank reversal fails — order stands),
   `lost` (funds reversed). A lost chargeback after settlement follows the same
   clawback / invoice / settlement-hold ladder as refunds.
4. Fraudulent-charge patterns feed the abuse system (`abuse_checks`), which can
   restrict **credit eligibility only** — ordinary ordering is never blocked by the
   anti-abuse system.

## Adjustments, not edits

Submitted orders are immutable financial records. Any post-submission change
(item change, fee adjustment, refund, correction) is recorded as an
`order_adjustments` row (signed `amount_cents`, reason, payload). Stored fee lines
are never mutated; the difference is always additive history.
