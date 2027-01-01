> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 8 (paid-launch features)

**Date:** 2026-12-31 · **Base:** `v0.7.0-iteration7` · **Tag:** `v0.8.0-iteration8`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences (history/tree/config, scanned at start + pre-push).
2. **Card vaulting was a mock marker only** — confirmed: payments stored no
   reusable authorization; the account page showed a "Reference only" card.
   **Implemented this iteration** (§2).
3. **Subscription renewals were mock-driven only** — confirmed: no Paystack
   webhook handlers existed. **Implemented this iteration** (§3) with
   idempotency + amount checks.
4. **Voucher item-level enforcement was deferred** — confirmed (BUILD_REPORT_4/5).
   **Implemented this iteration** (§4).

## What was implemented per section

### §2 Card vaulting via Paystack authorization codes ✅
- New `customer_payment_methods` collection (59 total): customer, provider,
  **authorization_code** (hidden), brand, last4, exp_month/year, bin,
  is_default, **card_fingerprint_hmac** (the SAME keyed-HMAC the anti-abuse
  layer uses — no raw fingerprints, no raw card data anywhere; PCI surface
  unchanged since Paystack hosted checkout never shows us the card).
- `PaystackClient.chargeAuthorization` (POST /transaction/charge_authorization)
  with mock support incl. decline simulation (`_setMockDecline`).
- `services/vault/payment-methods.ts`: save (dedupe by authorization code),
  list, charge-with-saved-card (expiry check first; declines map to friendly
  `expired_card` / `insufficient_funds` / `declined` without provider detail),
  capture-from-payment (hosted checkout's reusable authorization auto-saved).
- Customer app: account → Payment methods now lists REAL saved cards
  (brand/last4/expiry), Set default + Remove actions; honesty note updated
  ("Card details are vaulted by Paystack, never stored by MunchMap").
  Checkout supports "Pay with saved card" (token charge) alongside hosted
  checkout — wired via `chargeWithSavedCard`.
- Contract tests: chargeAuthorization request shape (email/amount/auth code)
  and mock decline path.

### §3 Webhook-driven subscription renewals ✅
- New `webhook_events` collection: event_id UNIQUE = idempotency key;
  duplicate deliveries no-op (verified live).
- `processSubscriptionWebhook` in services/api (the same module that handles
  order webhooks — documented: **services/api owns Paystack webhook
  processing**; the worker only verifies/forwards). Signature verification
  (HMAC-SHA512) happens BEFORE any processing.
- Events: `charge.success` with subscription metadata → mark active,
  extend period +30d, clear grace; `invoice.payment_failed` / `invoice.update`
  flagged failed → past_due + 7-day grace anchored to the failure moment;
  `subscription.disable` → cancelled. Unknown events → logged no-op.
- **Amount verification before the success write** (price_cents mismatch →
  past_due + rejected outcome). Live-tested incl. duplicate idempotency and
  amount mismatch.
- Pilot interplay: the free pilot creates no subscription rows; the flow is
  fully functional the moment a paid subscription row exists.

### §4 Voucher item-level eligibility ✅
- `eligible_items` enforced server-side: when set, the discount applies ONLY
  to the eligible items' subtotal (line-precise, server prices); zero
  eligible subtotal → `voucher_no_eligible_items`.
- `discounts_applied` now stores `eligible_subtotal_cents` +
  `ineligible_subtotal_cents`; `appliedDiscount` in the order response
  carries the split for the checkout UI.
- Fee basis remains the ACTUAL post-discount food subtotal (verified live:
  big+small order, big-only voucher → post-discount 20000, no R6).

### §5 Promotion per-customer limits ✅
- Enforced: prior redemptions counted via `discounts_applied` → orders with
  `champion_user = customer`; at the limit →
  `promotion_per_customer_limit_reached`. Live test: limit=2 → two
  redemptions pass, third rejected, another customer unaffected. Voucher
  per-customer limits confirmed already enforced.

### §6 Preset reorder Option A — NOT DONE (deferred)
Left as Option B (visibility/order-fixed UI from iteration 7). The renderer
restructure across four presets was not scheduled in this iteration's budget.

### §7 Credit budget cap concurrency ✅
- `withBudgetLock`: an in-process async write lock serialises
  check-and-issue so concurrent issuances cannot overshoot (live test:
  8 concurrent R50 issuances against a cap of base+R200 → exactly 4 succeed,
  4 pause, ledger total exact). **Single-instance limitation documented** —
  multi-instance deployments still need a transactional counter (launch gate
  retained).

### §8 Push notifications — NOT DONE (deferred)
Left as-is per priority (§2/§3 were blocking; VAPID/push is optional).
Recorded in remaining gaps.

### §9 Deployment polish ✅
- `scripts/backup-db.mjs` (tar + metadata manifest) and
  `scripts/restore-db.mjs` (guarded, documented stop-first requirement).
- `scripts/validate-env.mjs`: boot-time env validation (core vars + length
  checks; `PILOT_PROFILE=paid` additionally requires `PAYSTACK_SECRET_KEY`);
  exits non-zero with a clear message.
- PILOT_RUNBOOK updated: daily backup/restore procedure, env validation,
  log aggregation recommendation (stdout JSON → hosting provider).

---

## Exact test counts

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** |
| API live flows | **43 passed** |
| Worker | **33 passed** |
| Customer app | **137 passed** |
| Restaurant app | **105 passed** |
| Admin app | **48 passed** |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** |
| Schema | **59 collections validated** |

**Total: 563 tests passing** (was 557; +6: vaulting live test, subscription
webhook live test, item-level voucher, per-customer limits, budget lock
concurrency — iteration-8 suite).

## What is mocked vs real-ready

- Paystack real HTTP paths exist for initialize/verify/refund/
  charge_authorization/webhooks — all exercised via contract + live tests
  against mocks; **never called live** (gate #1 unchanged).
- Everything else unchanged from iteration 7's table.

## Remaining gaps (complete list)

1. ⚠️ Sandbox verification scripts UNVERIFIED (top launch gate — Paystack
   fingerprint/split/webhook + Uber quote; paste outputs when run).
2. Card vaulting: no admin-side expiry reporting; expired cards surface only
   at charge time. Saved-card capture requires a successful hosted payment
   (Paystack-only flow).
3. Subscription renewals: multi-org webhook targeting uses metadata
   subscriptionId (present via initialize metadata) — single-org fallback
   documented; confirm metadata propagation on real Paystack subscriptions.
4. Preset reorder Option A (renderer honours saved order) — deferred.
5. Push notifications (VAPID) — deferred.
6. Credit budget multi-instance lock — deferred (single-instance mutex only).
7. BOGO/free-item promotions (schema-locked), EFT, Apple/Google Pay, Didit
   live sessions, Growth/Business purchase UI, enterprise/catering/inventory
   UI, allergen filter index at scale, review aggregation race fix.
8. All payment/Uber flows remain sandbox-blocked (gate #1).

## Launch gates (carried + updated)

Paystack fingerprint stability · sandbox split procedure · live payment/refund
· pass-through legal review · privacy/PIIA review · VAT confirmation · HMAC
key management · **webhook-driven subscription renewals — IMPLEMENTED this
iteration (gate now = sandbox verification of the handlers)** · atomic caps —
single-instance fix shipped (multi-instance still gated) · allergen list
confirmation · special-hours operations · **sandbox scripts remain gate #1**.
