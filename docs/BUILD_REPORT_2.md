> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 2 (vertical slice)

**Date:** 2026-12-31 · **Base:** Iteration 1 (`v0.1.0` history, 8 commits) · **Tag:** `v0.2.0-iteration2`

---

## 0. Zip comparison

The attached `munchmap.zip` is a **partial/alternate iteration-1 snapshot**, not the
delivered iteration-1 tree: it is missing the entire fee engine
(`packages/fees/src/{engine,coordination,discount,fee-ledger}.ts`), the auth/credits/
admin services (`services/api/src/{auth,credits,admin,email}`), and the schema
scripts — its apps/restaurant has a different (portal-style) internal structure.
The only artifact of value it contained was `pb_hooks/immutability.pb.js`
(server-side financial-record immutability) — **adopted, adapted to this repo's
schema field names, and verified live**. Everything else in this iteration builds
on the verified iteration-1 tree (219 tests, live-verified PocketBase).

## 1. What is now PERSISTED (vs in-memory in iteration 1)

Persistence was already wired for orders in iteration 1; iteration 2 completes the
payment/settlement side and proves every write with live tests:

| Collection | Written by | Verified by |
|---|---|---|
| `orders` (+ amounts in integer cents incl. `delivery_processing_fee_cents`, `delivery_quote_id`) | `createOrder` | Flow A/B/C live tests |
| `order_items` (server-side price snapshots) | `createOrder` | Flow A, Flow C |
| `order_participants` (+ `low_order_fee_share_cents` R6 apportionment) | `createOrder` (group) | Flow C |
| `fee_ledger` (one line per fee identifier + explicit zero audit lines; lowercase `belongs_to`) | fee engine via `createOrder`; adjustment rows via refunds | Flow A/B/C |
| `payments` (actual Paystack fee, per-party bearer allocation, split JSON) | `initializeOrderPayment` + webhook | Flow A, Flow C |
| `payment_breakdowns` (legs incl. `card_amount`, `credits_tender`, `restaurant_topup_from_credits`, `processing_fee_allocated`, pass-through fields) | webhook processing | Flow A |
| `delivery_jobs` (quote lifecycle + actual cost + other Uber fee fields) | Flow A test / service | Flow A |
| `discounts_applied` | `createOrder` | iteration-1 live e2e |
| `kitchen_tickets` | `createOrder` (in-restaurant channels) | Flow B |
| `refunds` (+ `mechanism`), `order_adjustments` | `refundOrderPayment` / `createOrderAdjustment` | Flow A, Flow C |
| `champion_credit_ledger` + `credits_ledger` (negative reversals) | champion credit service | Flow C |
| `subscriptions` (org-anchored lifecycle) | subscription service | subscription lifecycle test |

**Immutability now enforced inside PocketBase** (`database/pocketbase/pb_hooks/immutability.pb.js`):
orders' financial fields are locked even against superusers; ledgers are append-only;
financial records cannot be deleted. Verified live: `payment_status` update → 200;
`order_total_cents` edit → 400 "is immutable; create an order_adjustments record".
Subsequent changes are `order_adjustments` rows (Flow C proves the flow).

Schema rule fixes from iteration 1 remain: `_superusers` admin auth, owner status
lock (`@request.body.status:isset = false`), no bank/KYC/document fields behind
public rules, `restaurant_members` naming throughout.

## 2. Paystack adapter (mock + sandbox-ready)

- `initializeTransaction` mock with **all three delivery modes**:
  - Uber Direct marketplace delivery: subaccount = food; main = fees + delivery + pass-through
  - Marketplace collection: subaccount = food; main = fees
  - Restaurant courier: subaccount = food + delivery; main = 0 (fees none)
  - In-restaurant platform-paid: subaccount = 100% (restaurant bears the processing fee)
- `bearer_type: "all-proportional"` on every split payload.
- **Webhook amount check BEFORE write**: `charge.success` amount must equal the
  persisted order's expected Paystack charge (`order_total − credits`). Mismatch →
  payment row marked `failed`, order stays `unpaid`, nothing is written as success
  (live test: 999999 → rejected with `amount_mismatch_rejected`).
- Actual fee recorded from webhook `data.fees` or transaction verify
  (`payments.paystack_fee_cents` + `fee_restaurant_bearer_cents` /
  `fee_munchmap_bearer_cents`); 2.9%+R1 exists ONLY as the checkout estimate
  inside the pass-through calculation, never for accounting.
- **Card fingerprint stability**: the adapter's mock returns deterministic
  charges; instrument fingerprints are keyed HMAC-SHA256 over the normalized
  card value — same card across two mock transactions → same fingerprint (test).
  **TODO(sandbox)**: verify Paystack returns a stable authorization identifier for
  the same card live, so the HMAC input is stable end-to-end.

## 3. Three end-to-end flows (mock, live PocketBase)

**Flow A — marketplace delivery** (`flow-a-marketplace.live.test.ts`, 8 tests):
R285/R12 fixture (no fees; pass-through 44c; total R297.44; split 28500/1244) and
R55/R12 fixture (R6 fee; pass-through 58c; total R73.58); quote refusal paths
(`delivery_quote_required`, `quote_expired`, `delivery_unavailable`, `no_live_quote`);
init → webhook → `payments`/`payment_breakdowns`/`delivery_jobs` persisted; webhook
amount-mismatch rejected; post-settlement refund → `clawback` mechanism →
`order_adjustments` clawback record → R6/coordination/pass-through NOT refunded;
restaurant cancellation → R6 + delivery refunded with a fee-ledger adjustment row
(original row untouched, append-only).

**Flow B — counter order** (`flow-b-counter.live.test.ts`, 3 tests): till_cash
order → `payment_collected_by=restaurant_counter`, `payment_status=not_required`,
NO charged fee_ledger rows, NO payments/splits, `kitchen_tickets` created with the
items snapshot; restaurant cancel → no MunchMap refund rows; superuser cannot edit
financial fields (hook); adjustment path works.

**Flow C — group order** (`flow-c-group.live.test.ts`, 6 tests): 3 participants,
individual mock Paystack payments per participant summing exactly to the order
total; R6 assessed once and apportioned 300/200/100 by food share (organiser never
stuck with others' R6); champion credit tier R20 funded from the order's
coordination fees (R5×4 = 2000 → tier capped by construction; below R20 fees fund
nothing); refund → NEGATIVE reversal entry (-2000) + mirrored credits_ledger
reversal; submission immutable → `order_adjustments` row with prior_total payload.

**Subscription lifecycle** (`subscription.lifecycle.live.test.ts`): Starter R399
trial (14d) → charge → active (+30d period) → renewal failure → past_due (orders
STILL allowed) → grace 7d → orders disabled after grace (`createOrder` →
`subscription_orders_disabled`) → historical orders remain readable → reactivate →
active → cancel (access till period end; history read-only). Org-anchored
(`subscriptions.organisation` unique).

## 4. The 8 decisions — implemented rules with tests

1. **Credits over MunchMap's share** — credits offset FEES first, then delivery,
   then food (`allocateCreditsToShares`, tested). MunchMap tops the restaurant up
   from the credit budget. Breakdown legs: `card_amount`, `credits_tender`,
   `restaurant_topup_from_credits`, `processing_fee_allocated` (persisted, Flow A).
2. **Reward cost control** — hard monthly cap = 5% of MRR (configurable,
   `CreditBudgetConfig`, R200 floor). Issuance tracked by summing
   `credits_ledger` issuance sources per Johannesburg calendar month; `assertCreditBudgetAvailable`
   pauses NEW issuances when hit — existing credits stay spendable, pending
   credits vest. Risk note added to docs: at the 5-referrals/month cap one
   referrer can consume ~R150 (≈38% of a R399 Starter subscription; more with
   welcome credits) — see docs/pricing-fees.md addendum.
3. **R285/R12, R55/R12** — regression fixtures at BOTH the engine level
   (iteration-1 fees tests) and the persistence level (Flow A asserts the exact
   totals/splits/ledger rows).
4. **Group payments + R6 apportionment** — `apportionLowOrderFee`:
   `floor(R6 × own_food / consolidated_food)`, remainder to largest share
   (ties → first). Persisted on `order_participants.low_order_fee_share_cents`;
   participant totals sum exactly to the order total.
5. **Refund rules** — decision table in `refund-rules.ts` (tested): coordination
   non-refundable except restaurant/platform cancellation, platform error,
   duplicate charge, unavailable-item pro-rata; R6 non-refundable except
   restaurant/platform cancellation or payment error; delivery full if Uber
   failed, none once delivered; pass-through never refunded.
6. **Champion credit ledger** — tiers R20/R30/R40 funded FROM coordination fees
   on that order (cannot exceed them — tier selection caps by construction);
   30-day expiry; refund → negative entry; excess reversal supported.
7. **EFT instrument** — implemented: `bank_account` fingerprints via the same
   keyed HMAC-SHA256 (separate type space from cards; normalization tested).
   EFT as a *payment rail* remains deferred (launch scope = card + credits).
8. **Uber quotes** — adapter refuses to quote without a live quote
   (`no_live_quote`); flat configured-fee path REMOVED for Uber Direct;
   `{quote_id, fee_cents, eta_minutes, expires_at, deliverable}` validated at
   checkout (expired → `quote_expired`; undeliverable → `delivery_unavailable`,
   UI offers collection); quote id stored on the order; re-quote flagged via
   `quoteNeedsRefresh`; `delivery_jobs.cost_cents` holds the actual Uber cost;
   wait-time/cancellation/return-trip fees have dedicated fields (MunchMap costs,
   never deducted from restaurant settlement). Debounced quoting is an app-layer
   concern — noted in the adapter docs. Mock provider only in this iteration.

## 5. Delivery processing pass-through (locked §6) — implemented

`computeDeliveryProcessingPassThrough` (unit + live tested):
- Scope: Uber Direct marketplace delivery ONLY (guard throws otherwise).
- `T = food + MunchMap fees + delivery`; `F = published_fee(T) × 1.15` (card
  2.9%+R1 / EFT 2% / intl 3.1%+R1); `pass = floor(F × card_funded_delivery / T_card)`.
- Credits reduce the card-funded portion first (fees → delivery → food); a fully
  credits-covered delivery has zero pass-through (tested).
- Stored on `orders.delivery_processing_fee_cents`; breakdowns persist
  `processing_fee_delivery_calculated_cents` / `_actual_cents` / `_variance_cents`,
  `delivery_processing_fee_customer_cents`, `pass_through_disclosure_version`
  (2026-12-31.1) on a `delivery_processing_pass_through` leg.
- NOT in `fee_ledger` (live test asserts no 44c/58c fee-ledger row).
- Separate checkout line "Payment processing fee (delivery)" with the locked
  disclosure text returned by `createOrder` (`result.passThrough`).
- Non-refundable by default (refund-rules + Flow A).
- **Launch gate: legal review** (card surcharge rules, Paystack terms). Note:
  Paystack's dashboard "pass fees" feature is Nigeria-only — computed manually here.

## 6. Worker (§8)

- FastAPI app boots and serves `/health` → `{"status":"ok"}` (verified live).
- Write endpoints authenticated: unauthenticated `POST /links` and `POST /qr` →
  401; shared-secret auth passes into the service layer (400 = downstream link
  validation, correct). 33 pytest tests pass.
- No payout/wallet references remain (grep clean; only removal notes).
- Push notifications: DEFERRED (VAPID keys required) — no work done.

## 7. Test output (exact)

| Suite | Result |
|---|---|
| `packages/fees` (vitest) | **49 passed** |
| `services/api` unit (vitest) | **79 passed** |
| `services/api` live flows (real PB + hooks) | **18 passed** |
| `services/worker` (pytest) | **33 passed** |
| apps (restaurant/customer/admin) | **13 + 13 + 14 passed** |
| `pnpm turbo run type-check` | **7/7 packages green** |
| Schema validation + live import + live rule check | green (PB 0.29.3, hooks loaded) |

**Total: 219 tests passing.**

## 8. Mocked vs real-ready

| Component | State |
|---|---|
| Fee engine | real (pure; deterministic) |
| PocketBase persistence + rules + hooks | real (verified against PB 0.29.3 live) |
| Paystack adapter | mock implementation used in tests; real HTTP client ready behind `PAYSTACK_SECRET_KEY` (sandbox/live gated; no live keys used) |
| Uber Direct | mock quote provider only; live client NOT built (refuse-without-quote logic in place) |
| Resend email | real client (fetch), not exercised in tests beyond unit templates |
| Didit KYC | schema + statuses only (iteration-1 scope) |
| Subscriptions billing | mock charge path; webhook-driven renewals TODO |

## 9. Scaffolded vs implemented

**Implemented this iteration:** persistence completion, immutability hooks,
quote-gated Uber delivery, pass-through formula + breakdowns, webhook amount
verification, refund ladder with clawback records, refund rules table, R6
apportionment, champion credit tiers + reversals, credit budget cap, org-anchored
subscription lifecycle with order gating.

**Scaffolded only:** EFT payment rail (fingerprints done, rail deferred), Apple
Pay/Google Pay, push notifications, webhook-driven subscription renewals.

## 10. Open decisions

1. Pass-through legal review (card surcharge rules per jurisdiction) — before launch.
2. Referral economics: consider tightening the referral reward or the cap (see risk note).
3. Whether `restaurant_topup_from_credits` should be netted against the next
   settlement batch or invoiced monthly (currently per-transaction rows).
4. Champion credit tier funding when an adjustment REDUCES coordination fees
   below the issued tier — excess reversal implemented, product may prefer clawback-at-spend.

## 11. Updated launch gates

From iteration 1 (Paystack fingerprint stability, privacy/PIIA legal review, HMAC
key management, live payment test, VAT confirmation) PLUS:

6. **Pass-through legal review** (card surcharge rules, Paystack T&Cs) — §6 gate.
7. **Paystack sandbox split test** — procedure below.
8. **Uber Direct sandbox** — quote → deliver → webhook round-trip before enabling
   live Uber mode (mock provider must stay off in production).

### Paystack sandbox test procedure (no network in this build)

1. Set real `sk_test_...` + `PAYSTACK_MOCK` unset; import the schema; create a
   restaurant with `paystack_subaccount_code` from the dashboard subaccount.
2. **R297 split (all-proportional):** charge R297 with subaccount split
   R285/R12. Confirm the Paystack response and settlement report show the fee
   borne proportionally (~R272.51 restaurant / ~R11.49 MunchMap for a
   2.9%+R1 fee), and that `data.fees` is recorded verbatim in
   `payments.paystack_fee_cents`.
3. **Delivery variants:** (a) Uber Direct order — main-account share must equal
   fees + delivery + pass-through line; (b) restaurant-courier order — main share
   equals fees only; (c) collection — no delivery leg. Compare
   `payment_breakdowns` variance rows against `data.fees`.
4. **Card fingerprint stability:** pay twice with the same test card; confirm
   Paystack returns the same `authorization` identifier both times, then confirm
   the HMAC fingerprint (and `hmac_key_version`) match across the two
   `abuse_checks` rows.
5. **Webhook amount mismatch:** replay a `charge.success` with a tampered amount
   via the dashboard/manual signed request; confirm the payment row goes to
   `failed` and the order remains `unpaid`.

## 12. GitHub push

- Remote: `https://github.com/Capacitiq-group/Munchmap` (branch `main`)
- Tag: `v0.2.0-iteration2`
- Result: recorded in the final chat message (push executed after this report).

## 13. Non-negotiables — honoured

No wallet · no commission (0%) · no individual service fee · no cash/card-on-delivery
· no reservations · no catering service fee · no platform-funded discounts · no
arbitrary restaurant HTML/CSS/JS · no pre-moderation · no SMS · no social login ·
server-side fees always · webhook amount verified before write · bank/KYC never
public · no `.env`/secrets committed · no live provider keys used.
