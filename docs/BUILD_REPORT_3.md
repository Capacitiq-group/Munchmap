# MunchMap Build Report — Iteration 3 (thin apps + mini-website editor + public SSR)

**Date:** 2026-12-31 · **Base:** `v0.2.0-iteration2` · **Tag:** `v0.3.0-iteration3`

---

## Pre-start confirmations

1. **Lockfile** — ✅ `pnpm-lock.yaml` is committed (has been since iteration 1).
   The install command is now documented as `pnpm install --frozen-lockfile`
   (README Quick start) and CI was switched from `--frozen-lockfile=false` to
   `--frozen-lockfile` so CI can never silently mutate the lockfile.
2. **`restaurants.delivery_mode` semantics** — ⚠️ the schema DID use
   `delivery_mode = "collection"` (a mutually-exclusive model). **Migrated in
   this iteration** to the flags + route model: `delivery_enabled` (bool),
   `collection_enabled` (bool), `delivery_mode` = route only
   (`uber_direct` | `restaurant_courier` | `both`, empty string when delivery
   is off). All callers and tests updated (`PublicRestaurantDto`,
   `toPublicRestaurant`, the customer mapper, all live tests, the live rule
   check). A data migration ships at
   `database/pocketbase/scripts/migrate-delivery-flags.mjs` — idempotent, and
   the idempotency itself was bug-found-and-fixed during live testing
   (re-running on already-migrated rows would have cleared
   `collection_enabled`; the script now skips empty-route rows).
3. **Champion credit when coordination fees < tier amount** — implementation
   changed from not-issued to **cap-at-fees** (pre-start #3): below the lowest
   R20 tier the champion receives the coordination fees COLLECTED on the order
   (e.g. R15 of fees → R15 credit), never zero. Tier selection (R20/R30/R40)
   unchanged for orders whose fees cover a full tier. Live-tested in Flow C.
4. **Subscription renewals** — ✅ confirmed deferred: the mock covers state
   transitions only (trial → charge → grace → disable → reactivate → cancel);
   **"Paystack webhook-driven subscription renewal" is listed as a launch
   gate** (see §Updated launch gates below).

---

## What is implemented (per app, per feature)

*(filled after the app build below — see §Test counts for the verification)*

## Test counts and exact output

*(filled at the end)*

## Mocked vs real-ready

*(filled at the end)*

## What is deferred

Not built in this iteration (per the brief): enterprise/group/franchise UI,
catering workflow UI, Uber Direct live client, EFT rail, Apple Pay / Google
Pay, push notifications, reservations, ingredient/recipe/inventory UI,
Growth/Business purchase UI, webhook-driven subscription renewals.

## Updated launch gates

Carried from iteration 2 (Paystack fingerprint stability test, sandbox split
procedure, live payment/refund test, pass-through legal review, privacy/PIIA
review, VAT confirmation, HMAC key management) PLUS:

9. **Paystack webhook-driven subscription renewal** — the subscription state
   machine is driven by mock charges; production needs the
   `invoice.update`/`subscription.disable` webhook handlers wired to
   `markRenewalFailed` / `chargeSubscription`.
10. **Atomic caps under concurrency** — the credit budget check
    (`assertCreditBudgetAvailable`) is read-then-act; under concurrent
    issuances a short overshoot is possible. Move the check to a
    single-writer queue or a transactional counter before scaling issuance.
