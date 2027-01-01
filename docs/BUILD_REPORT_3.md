> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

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

### apps/customer (55 tests; SSR build passes; live smoke-verified)
- **Home dashboard** with the conditional top block (active order status card
  XOR order-again + discovery — never both), SA cuisine taxonomy (12
  categories), deals strip (active promotions + vouchers), popular near you,
  five curated collections.
- **Discover / Explore** with editorial photo grid, heart favourites, and
  URL-param filters (area, cuisine, price, delivery/collection, rating,
  promotions); curated `/discover/{collection}` SSR pages with honest empty
  states when there is no supply.
- **Restaurant profile + menu**: hero with review-quote overlay (aggregate
  rating — no reviews collection exists, so no fabricated quotes), serif menu,
  collapsible categories, dish rows in ZAR, CTAs adapted to live toggles
  (delivery/collection/dine-in/group/contact — NO reservation CTA), **report
  buttons** on profile header, image lightbox, and menu item detail writing
  `content_reports` (all six reasons).
- **Cart & checkout**: server-side fees only, one-discount rule enforced in UI
  (voucher XOR promotion), Munch Credits toggle (balance + expiry), mock
  Paystack charge, Uber quote via the refuse-without-quote mock provider with
  re-quote on expiry, "Payment processing fee (delivery)" separate line with
  the locked disclosure, no delivery line on collection.
- **Group orders**: draft → shareable link → participants add items → submit →
  per-participant totals incl. R6 apportionment shares (verified live:
  382/218 with remainder to the largest share).
- **Orders**: status timeline (incl. `awaiting_payment_at_till` /
  `paid_at_till`), receipts from `*_cents` fields, reorder, report on
  completed orders.
- **Credits / Favourites / Account** pages incl. referral code display.
- **PUBLIC SSR + SEO**: `/restaurants/{slug}`, `/discover/{collection}`,
  `/food/{cuisine}/{area}` (supply-gated); Restaurant/LocalBusiness/Menu/
  Product JSON-LD; unique titles/descriptions + canonical; `sitemap.xml` +
  `robots.txt`; **noindex when the completeness gate fails**; 301 redirects on
  slug change; projection-only (no bank/KYC/owner/internal leaks — tested).

### apps/restaurant (47 tests; client+SSR builds pass)
- **Order intake**: accept/reject, status-flow transitions, detail drawer with
  integer-cents fee breakdown, group participants, delivery job status.
- **Counter + waiter order entry** (till methods gated by
  `pay_at_till_enabled`/`cash_at_till_enabled`; waiter links open table
  sessions) → orders land in KDS.
- **KDS board** (queued → preparing → ready → served) with **PocketBase
  realtime subscriptions** (user-token browser client) and tap-to-advance.
- **Menu management**: categories CRUD/reorder, items with ≤4 images (10MB
  server-checked), availability/featured toggles, allergens line.
- **Website & Profile editor**: 4 preset cards, bounded section reorder
  (set-preserving; removal structurally impossible), uploads with REQUIRED
  rights confirmation + alt text + per-image AI toggle (20 gallery / 10MB
  limits), AI disclosure master toggle → public badge, approved brand tokens +
  typography presets, desktop/mobile preview, **publish via validateProfile →
  profile + version + seo_profiles completeness**, **version history with
  rollback** (rollback republishes as a NEW version), content-reports banner.
- **Subscription screen**: Starter R399 status, trial countdown, per-state
  warnings incl. "New orders paused" banner, mock card stub, Growth/Business
  shown as "Coming — not purchasable".
- Tables view is read-only (session creation deferred).

### apps/admin (26 tests; client+SSR builds pass)
- MFA challenge step on staff login (services/api TOTP helpers).
- Approvals: pending → approved/rejected/**suspended**, flags + cuisine counts.
- KYC view: status selects only, payout bank name + verified_at only.
- **Refund queue**: approve/reject with mechanism display, linked
  `order_adjustments`, chargebacks read-only tracking.
- **Reports moderation**: dismiss / hide (never delete) / request correction /
  suspend with humanized reason codes.
- **Abuse appeals**: under-review move + uphold/reject; fingerprints never
  rendered.
- **Fee ledger reports**: identifier/date/restaurant/channel filters;
  commission + service-fee rows locked to "R0.00".
- Champion credit ledger view; **credits dashboard with the 5%-of-MRR budget
  progress + paused warning**; subscriptions list; vouchers/promotions
  read-only.

## Test counts and exact output

| Suite | Command | Result |
|---|---|---|
| Fee engine | `pnpm --filter @munchmap/fees test` | **49 passed (49)** |
| API unit | `pnpm --filter @munchmap/api test` | **86 passed (86)** |
| API live flows (real PB 0.29.3 + hooks) | `LIVE_PB=1 vitest run test/live` | **22 passed (22)** |
| Worker | `pytest tests -q` | **33 passed** |
| Customer app | `pnpm --filter @munchmap/app-customer test` | **55 passed (55)** |
| Restaurant app | `pnpm --filter @munchmap/app-restaurant test` | **47 passed (47)** |
| Admin app | `pnpm --filter @munchmap/app-admin test` | **26 passed (26)** |
| Type-check | `pnpm turbo run type-check` | **7/7 packages green** |
| Builds | customer / restaurant / admin | **3/3 pass** (client + SSR) |

**Total: 318 tests passing** (219 previous kept green + 99 new).

New tests cover the §9 checklist: checkout fees through the API layer (live
flows + customer server fns), one-discount rule, credits+card offset order,
R6 apportionment, report flow creating content_reports (live), AI badge
render logic, image limits (20/4/10MB), publish validation (mandatory fields),
indexation gate (noindex), public projection leak test, subscription state
machine (reused), delivery-flags migration rules (live, incl. the idempotency
bug fix), champion cap-at-fees (live).

## Mocked vs real-ready

| Component | State |
|---|---|
| Fees, persistence, rules, hooks | real (live-verified) |
| Paystack orders/refunds/subscriptions | mock adapter; real client ready behind `PAYSTACK_SECRET_KEY` |
| Uber quotes | mock provider (dev injects deliverable quotes; refuses with `UBER_DELIVERY_LIVE=1`); live client deferred |
| Resend | real client; dev sends are logged-only |
| Didit KYC | read-only statuses in admin; live sessions deferred |
| Payment-method vaulting | mock marker only (no real vault) |
| Reviews | aggregate-only (no reviews collection yet — honest UI) |
| Voucher redemption | display + code entry only; not wired into `createOrder` |

## What is deferred

Enterprise/franchise UI, catering workflow UI, Uber Direct live client, EFT
rail, Apple Pay/Google Pay, push notifications, reservations, ingredient/
recipe/inventory UI, Growth/Business purchase UI, webhook-driven subscription
renewals, table-session creation flow, real card vaulting, reviews collection.

## Honest notes

- Admin refund "reject" writes `failed` + reason (schema has no `rejected`
  status); double-refund guard reconciles staged vs Paystack-issued refunds.
- Media "hide" uses an alt-text marker (no hidden field in schema); menu items
  flip `is_available`.
- Allergens persist as an idempotent description line (no schema column).
- Trading hours live in the publish snapshot (no hours columns in schema).
- KDS realtime uses the user's own PB token client-side (rules are
  member-guarded); manual-refresh fallback documented.
- The restaurant app's client build was unblocked by moving four server fns
  into a clean module; root cause (a poisoned import graph pulling
  `node:crypto` client-side) documented in its README. Payment-method and
  marker flows are mock-only.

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
