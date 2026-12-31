# Pricing & Fees

Status: **locked rules** implemented in `packages/fees` (49 unit tests) and enforced
server-side by `services/api`. Clients never compute or submit fee amounts.

All money is **integer cents (ZAR)**. Never store floats for money.

## Fee identifiers

Only these four identifiers may ever appear in `fee_ledger.fee_identifier`:

| Identifier | Amount | Belongs to | Refundable | Applies to |
|---|---|---|---|---|
| `GROUP_ORDER_COORDINATION_FEE` | R3 / R4 / R5 per participant (tiered) | MunchMap | No | Group orders, marketplace channels only |
| `LOW_ORDER_FEE` | R6 once per order | MunchMap | **No** | Marketplace channels only |
| `RESTAURANT_COMMISSION` | **always 0** | Restaurant | n/a | Audit line on every order |
| `INDIVIDUAL_SERVICE_FEE` | **always 0** | MunchMap | n/a | Audit line on every order |

- **Food commission is 0% on every plan.** The fee engine emits explicit zero-amount
  audit lines for `RESTAURANT_COMMISSION` and `INDIVIDUAL_SERVICE_FEE` so every
  ledger is self-documenting proof that no commission and no service fee was charged.
  There is no plan or flag that can raise them.
- Delivery is **excluded from every fee basis**.

## Low-order fee

- **R6 (600c), once per order** — never per participant.
- Triggered when the **consolidated post-discount food subtotal < R70 (7000c)**.
- Delivery excluded from the basis (an R65 food order with R50 delivery still triggers it;
  an R70 food order does not).
- Applies to `MARKETPLACE_DELIVERY` and `MARKETPLACE_COLLECTION`.
- In-restaurant channels (`QR_TABLE`, `DINE_IN`, `COUNTER`, `WAITER`) and the reserved
  `CATERING` channel are **exempt** (zero platform transaction fees).
- Belongs to MunchMap. **Non-refundable** (see refund-dispute-policy.md).

## Group-order coordination fee

- Per participant, tiered on that participant's **post-discount food subtotal**
  (delivery excluded):

| Participant post-discount food subtotal | Fee |
|---|---|
| < R80 (8000c) | R3 (300c) |
| R80 – R120 inclusive (8000–12000c) | R4 (400c) |
| > R120 (12000c) | R5 (500c) |

- Applies only to group orders (`is_group_order = true`) on marketplace channels.
- One fee line per participant in `fee_ledger` (the participant linkage is stored).

## Fee basis

- **Post-discount food subtotal**, never pre-discount, never including delivery.
- Coordination fee: **per participant**.
- Low-order fee: **consolidated** across the whole order.

## Discounts (one per order)

- Restaurant-created, **restaurant-funded**, restaurant-specific promotions only.
  Not redeemable platform-wide. No MunchMap-funded customer discount budget at launch.
- **No stacking: one discount per order.** Credits are a payment method, not a discount.
- One group-level discount code at launch, **allocated proportionally across
  participants by pre-discount food subtotal**, integer cents, **remainder to the
  largest share** (ties → the first participant with the largest share).
- Each participant's allocation is stored at submission
  (`order_participants.discount_allocation_cents`) because submitted group orders are
  immutable financial records.

## Worked examples

### Example A — R285 food + R12 delivery, single marketplace order (no fees)

- Food subtotal: R285.00 (28500c), delivery R12.00 (1200c).
- Low-order fee: consolidated post-discount food subtotal 28500c ≥ 7000c → **R0**.
- Coordination fee: not a group order → **R0**.
- Order total: **R297.00**. MunchMap fee revenue: **R0**.
- Settlement (Uber Direct): restaurant share R285.00, MunchMap share R12.00.

### Example B — R55 food + R12 delivery, single marketplace order (R6 fee)

- Food subtotal 5500c < 7000c → low-order fee **R6**.
- Order total: 5500 + 1200 + 600 = **R73.00**.
- The R6 fee line is `refundable: false` in the ledger.
- Settlement (Uber Direct): restaurant share R55.00, MunchMap share R18.00 (fee + delivery).

### Example C — group order, two participants, discount code

Participants: P1 food R150.00, P2 food R60.00 (pre-discount). Order-level discount R50.00.
Delivery R15.00.

1. Discount allocation: proportional by pre-discount food subtotal.
   - P1: floor(5000 × 15000 / 21000) = 3571c
   - P2: floor(5000 × 6000 / 21000) = 1428c
   - Allocated 4999c, remainder 1c → **largest share (P1)** → P1 = 3572c, P2 = 1428c.
2. Post-discount subtotals: P1 = 11428c (R114.28), P2 = 4572c (R45.72).
3. Coordination fees: P1 → R4 (R80–R120 band), P2 → R3 (< R80). Total **R7**.
4. Low-order fee: consolidated post-discount food subtotal 16000c ≥ 7000c → **R0**.
5. Order total: 16000 + 1500 + 700 = **R182.00**.
6. Ledger: two `GROUP_ORDER_COORDINATION_FEE` lines (one per participant) + zero
   audit lines for commission/service fee.

### Example D — group order triggering the low-order fee once

Participants R30 + R20 + R10 (no discount). Consolidated post-discount food subtotal
= 6000c < 7000c → **one** `LOW_ORDER_FEE` line of R6 for the whole order (not three).
Coordination: each < R80 → R3 × 3 = R9. Fees total R15.

## Channels and in-restaurant ordering

- Order channels: `MARKETPLACE_DELIVERY`, `MARKETPLACE_COLLECTION`, `QR_TABLE`,
  `DINE_IN`, `COUNTER`, `WAITER`, `CATERING` (reserved, Phase 2).
- In-restaurant channels have **zero platform transaction fees** — no low-order fee,
  no coordination fee — even on group orders at the table.
- If MunchMap processes payment on an in-restaurant channel, the restaurant bears the
  proportional Paystack processing cost (bearer `all-proportional` with a zero
  MunchMap split).
- **Pay-at-till** is optional per restaurant (`pay_at_till_enabled`,
  `cash_at_till_enabled`) and available only on in-restaurant channels:
  - Cash at till only if `cash_at_till_enabled`; card/wallet at till if
    `pay_at_till_enabled`.
  - `payment_collected_by = restaurant_counter`, method ∈ `till_cash`, `till_card`,
    `till_wallet`, `till_other`.
  - No Paystack payment, no split, **no fee ledger**, no MunchMap refund obligation.
  - The order is still recorded for KDS / history / reporting.

## Catering (Phase 2, reserved)

- Restaurant-paid lead unlock **R79 per lead** (outside the fee ledger).
- No catering service fee; catering orders carry no platform fee.
- Canva template library is links only. Do **not** add `CATERING_SERVICE_FEE`.

## Pilot promotion types (iteration 5)

For the pilot, restaurant promotions support **percentage-off** and
**fixed-amount-off whole-order discounts** only. BOGO and free-item types are
not implemented: the schema locks `discount_type` to `percentage | fixed`
(enforced by the schema validator), so they are impossible to create — and the
checkout path rejects anything else with `invalid_discount_code`. Item-level
eligibility arrives with the promotion-eligibility work (voucher
`eligible_items` field exists but enforcement is deferred).

## Reward cost control (iteration 2/3)

Monthly credit issuance is capped at a configurable percentage of MRR
(default **5%**, R200 floor in launch months). When the cap is hit, new
issuances pause; existing credits remain spendable and pending credits vest.

**Risk note:** at the 5-referrals/month cap a single referrer can draw
R150 of credits (6 × R25 incl. their own) ≈ **38% of a R399 Starter
subscription**; with welcome credits in the mix the exposure is higher.
The budget cap is the binding control — monitor `credits_ledger` issuance
against MRR monthly (admin dashboard: /credits-dashboard).

## Enforcement

- `packages/fees` is pure and deterministic; identical inputs produce identical output,
  so stored fee lines can be re-derived and diffed to create `order_adjustments`
  records without mutating financial history.
- `services/api` computes all fees server-side; a client-submitted amount is ignored
  (and order creation never trusts client prices — menu prices resolve from
  `menu_items.price_cents` only).
