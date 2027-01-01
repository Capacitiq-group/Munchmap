> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 4 (close gaps + pilot readiness)

**Date:** 2026-12-31 · **Base:** `v0.3.0-iteration3` · **Tag:** `v0.4.0-iteration4`

---

## Pre-start answers

1. **PAT** — ✅ verified: zero occurrences of the token in git history
   (`git log --all -p`), working tree, and `git config`. The only secret-adjacent
   strings are doc placeholders (`sk_live_...` in the launch-gate table).
2. **KDS cross-restaurant isolation** — there was NO test proving it. Added this
   iteration (`services/api/test/live/iteration4.live.test.ts` §8): a member of
   restaurant A cannot (a) LIST restaurant B's `kitchen_tickets` (empty result),
   (b) VIEW B's ticket by id (blocked), (c) ADVANCE B's ticket status (update
   rejected — ticket stays `queued`), (d) RECEIVE realtime events for B's
   tickets (subscribed as A, B's ticket updated twice via superuser — zero
   events delivered; sanity check proves the events themselves fired).
3. **Rating source** — `restaurants.average_rating` / `review_count` had **NO
   writer anywhere in the codebase** (verified by grep: the only references were
   reads in the public projection). They were dead 0.00 data. This iteration
   migrates the source to **computed-from-published-reviews**: the reviews
   collection is new (Gap 2), `recomputeRestaurantRating` is now the ONLY
   writer of those columns (on review create/edit/unpublish), and no other
   source exists to remove.

---

## What was implemented per gap

### Gap 1 — voucher/promotion redemption wired into createOrder
- `createOrder` accepts `discountCode` (a promotion OR voucher code) XOR
  `promotionId` — submitting both is rejected with `discount_conflict`.
- Server validation: existence, status, expiry, day window (vouchers),
  usage cap, per-customer limit (vouchers), eligible restaurant
  (cross-restaurant codes → `discount_wrong_restaurant`), minimum spend on the
  pre-discount food subtotal, and the one-discount-per-order lock (already
  structurally single-input; now explicit).
- Applied per locked rules: proportional allocation across participants by
  pre-discount food subtotal (integer cents, remainder to largest share,
  stored per participant), fee basis is POST-discount (verified live:
  R85 − R10 = R75 → tier math on R75; consolidated low-order threshold on the
  post-discount total).
- **Live test caught a real bug**: the resolved voucher discount was resolved
  but never fed into the fee engine (`orderDiscountCents` read only the
  promotion path) — fixed and covered.
- `discounts_applied` row persisted for both kinds (`restaurant_funded` flag:
  true for promotions, false for vouchers); `promotions.redemption_count` +
  `attributed_orders_count` + `attributed_revenue_cents` increment; vouchers
  get `redemption_count`.
- Response returns `appliedDiscount {kind, code, totalDiscountCents,
  restaurantFunded}`; customer checkout displays it and maps every server
  error code to friendly copy.

### Gap 2 — reviews collection
- New `reviews` collection (54 total): restaurant/order (unique per order)/
  customer, rating 1–5 required, text ≤2000, published default true, reported_count.
- Rules: public read of published reviews; author visibility of own unpublished
  review; writes go through `reviews-service` (create = ownership via
  champion/participant + completed-status check; author edit within the
  proposed-and-adopted **24h window**; unpublish is admin/superuser-side).
- **Aggregate rating recomputed from published reviews** on create/edit/
  unpublish — single source (see pre-start #3).
- Customer app: review submission on completed orders (star selector + text +
  friendly duplicate/ownership errors), reviews list on the profile, report on
  reviews (`content_reports.target_type = "review"` + review relation).
- Restaurant app: read-only `/app/reviews`. Admin: unpublish action from the
  moderation queue.

### Gap 3 — structured allergens
- `menu_items.allergens` selectMulti with the 13 SA/EU values (gluten, dairy,
  eggs, nuts, peanuts, soy, fish, shellfish, sesame, mustard, sulphites, lupin,
  molluscs) + `allergen_confirmed_none` — the editor enforces disclose-XOR-
  confirmed-none (empty = undisclosed, server- and client-side validation).
- Migration `scripts/migrate-iteration4.mjs` parses legacy "Allergens: …"
  description lines into the field (only known tokens; unparseable lines are
  left untouched — never guessed) and strips the line on success.
- Customer app: allergen chips on menu rows + item lightbox ("No allergens"
  chip when confirmed-none; nothing rendered when undisclosed).

### Gap 4 — trading hours as operational data
- New `operating_hours` (restaurant × day 0–6, open/close HH:MM, is_closed;
  **day_of_week not `required` — PocketBase treats numeric 0 (Sunday) as
  blank**, caught by the live test) and `special_hours` (date, open/closed,
  times, note) collections.
- `computeIsCurrentlyOpen` (pure, Africa/Johannesburg UTC+2, special-day
  override wins, overnight windows wrap, **no hours configured = open** so a
  pilot restaurant that skips setup is not locked out) is wired into
  `createOrder` (`restaurant_closed` rejection, live-tested) — no snapshot
  field exists.
- Restaurant editor writes hours live via `saveOperatingHours` + special-hours
  upsert; the publish snapshot no longer contains hours (publish payload test
  updated); migration extracts hours from existing snapshots.
- Customer app + SSR render live hours with a distinct grey "Closed" badge and
  disabled ordering CTAs.

### Gap 5 — media moderation_status
- `media_assets.moderation_status` (live|reported|hidden|removed) +
  `reported_count`. Admin "actioned" on an image report sets `hidden` (the
  alt-text marker hack is gone — migration restores marker texts and sets the
  field). Public projection excludes hidden/removed everywhere (customer
  gallery/lightbox/header) while owners see "Hidden by admin" in the editor.
- Reporting an image increments `reported_count` and moves status to
  `reported`; admin decides hidden/removed.

### §7 — real client stubs wired
- **Uber Direct**: `UberDirectHttpClient` (OAuth2 client-credentials →
  `POST /v1/customers/{id}/delivery_quotes`, parses `fee` to cents, returns
  `{quote_id, fee_cents, eta_minutes, expires_at, deliverable}`), active when
  `UBER_CLIENT_ID`/`UBER_CLIENT_SECRET`/`UBER_CUSTOMER_ID` are set; mock
  fallback otherwise. Refuse-without-quote semantics unchanged.
- **Resend**: real fetch client already existed; now has a testable `baseUrl`
  and honest `not_configured` / `rejected` paths (no throw, no detail leak).
- **Paystack**: real HTTP path already present; contract tests now verify the
  exact request shapes (all-proportional split payload, bearer, fee parsing,
  refund body, error mapping).
- All three verified with **contract tests against a local HTTP server** (no
  live network anywhere). `docs/.env.example` documents `UBER_*`.

### §8 — KDS isolation test
Added (see pre-start #2). Result: **all four isolation guarantees hold live**.

---

## Schema changes (migrations)

| Collection | Change |
|---|---|
| `reviews` | NEW (54 collections now) |
| `operating_hours`, `special_hours` | NEW |
| `vouchers` | + min_food_subtotal_cents, usage/per-customer limits, redemption_count, restaurant relation, eligible_items, days_window |
| `menu_items` | + allergens (13-value selectMulti), allergen_confirmed_none |
| `media_assets` | + moderation_status, reported_count |
| `content_reports` | + target_type, review relation |
| `restaurants.delivery_mode` | (iteration-3 carryover) route-only model |

Data migrations in `scripts/migrate-iteration4.mjs` (allergen parsing, media
marker → moderation_status, snapshot hours → operating_hours; idempotent).
The PB `required`-vs-numeric-0 quirk (day_of_week = Sunday) surfaced and is
documented in the schema source.

## Exact test counts and output

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** (123 total, 32 skipped without LIVE_PB) |
| API live flows (real PB 0.29.3 + hooks) | **32 passed** |
| Worker | **33 passed** |
| Customer app | **79 passed** |
| Restaurant app | **56 passed** |
| Admin app | **26 passed** |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** (client + SSR) |

**Total: 366 tests passing** (was 318; +48 new tests, including the §8
isolation test and contract tests for all three real clients).

## What is mocked vs real-ready

Real (live-verified against PocketBase 0.29.3): fee engine, persistence,
schema rules + hooks, hours, reviews, moderation, redemption.
Contract-tested, env-gated, **never live-called in the repo**: Paystack
(activate with `PAYSTACK_SECRET_KEY`), Uber Direct (activate with
`UBER_CLIENT_ID`/`UBER_CLIENT_SECRET`/`UBER_CUSTOMER_ID`), Resend (activate
with `RESEND_API_KEY`; `baseUrl` injectable for testing).

## Remaining stubs and gaps (read before deploying)

1. **Paystack sandbox**: fingerprint stability, R297 split, webhook amount
   mismatch — procedure in BUILD_REPORT_2 §11, still pending real keys.
2. **Uber Direct sandbox**: quote → deliver → webhook round-trip before
   enabling `UBER_*` in production.
3. **Webhook-driven subscription renewals** — still mock-driven (launch gate).
4. **Credit budget cap concurrency** — read-then-act; single-writer or
   transactional counter needed before scaling issuance (launch gate).
5. **Didit KYC** — statuses read-only; live sessions not wired.
6. **Card vaulting** — mock marker only.
7. **Voucher eligibility per-item/category** — schema field exists
   (`eligible_items`); enforcement currently accepts the voucher across the
   whole order (items filtering deferred — documented).
8. **Promotion per-customer limits** — the promotion path validates usage
   caps; per-customer counting for promotions (as opposed to vouchers) is
   deferred — `per_customer_limit` is enforced on vouchers only.
9. **Reviews edit window** — implemented (24h) but no UI for editing yet.
10. **Allergen filter in discovery** — display only (filter deferred per brief
    option).

## Updated launch gates

Carried (Paystack fingerprint stability, sandbox split procedure, live
payment/refund, pass-through legal review, privacy/PIIA review, VAT
confirmation, HMAC key management, webhook-driven subscription renewals,
atomic caps under concurrency) PLUS:

11. **Allergen data review** — confirm the 13-value SA/EU list with the
    operator before launch; "not disclosed" items render no chips (deliberate).
12. **Special-hours operations** — restaurants manage special closures
    themselves; no admin override tooling yet.
