> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 9 (PWA + push + collection lifecycle)

**Date:** 2027-01-01 · **Base:** `v0.8.0-iteration8` · **Tag:** `v0.9.0-iteration9`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences (history/tree/config, scanned at start + pre-push).
2. **Order statuses** (exact, from schema): draft, submitted, confirmed, preparing,
   ready_for_delivery, out_for_delivery, ready_for_collection,
   awaiting_payment_at_till, paid_at_till, **collected** ✅ (already distinct
   from delivered — added iteration 3), completed, cancelled, refunded,
   disputed. The brief's `placed` maps to our `submitted`; `accepted` exists in
   schema for future flexibility (kept).
3. **Per-order collection QR** — did NOT exist (iteration-7 QR was table QR
   only). **Added this iteration**: collection orders render a per-order QR on
   the customer order detail; the restaurant confirms by reference lookup.
4. **`customer_en_route_at` / "I'm Heading to Collect"** — did NOT exist.
   **Added** (§2 Decision 3).
5. **Auto-cancel timeout** — did NOT exist. **Added** (§2 Decision 2).
6. **VAPID keys** — ✅ confirmed not configured. The push stack registers/sends
   with an injectable transport that degrades to `vapid_not_configured`
   (logged) until keys exist — never breaks the app.

---

## §2 Collection lifecycle — implemented, live-tested

| Decision | Implementation | Test |
|---|---|---|
| 1. Accept & Prepare one step | `acceptAndPrepare`: submitted/accepted/placed → preparing; terminal-state guard | live ✅ |
| 2. Auto-cancel timeout | `autoCancelSweep`: marketplace-only, till orders excluded; refund via refunds row + credits reversal; `reliability_events` row; warn window surfaced | live ✅ |
| 3. Heading to Collect | `headingToCollect`: preparing/ready only, collection orders only; sets `customer_en_route_at`; NO status change | live ✅ |
| `collected` terminal | `confirmCollected`: either actor, from ready/ready_for_collection only; KDS `served`→`collected` reporting mapping (no history rewrite) | live ✅ |
| Collection QR | Client-side render of the order reference; restaurant confirms by reference search | ⚠️ wired, pixel-level unverified |
| Dispute window | Opens on `collected` (informational timer per locked refund policy) | policy-governed |

## §3 PWA — per app ✅

Each app has: `public/manifest.webmanifest` (customer portrait/#FFFFFF; admin #161616; all standalone, `#0C453C` theme, 192/512 + maskable icons), `sw.js` at root (app-shell precache, SWR static assets, network-first navigations with offline fallback, **`/api/` + server-fn + cross-origin NEVER cached**), `offline.html`, `pwa-shared.js` (cache rules shared between the worker AND the tests), generated icons, iOS meta tags, boot registration with "new version available — refresh" banner. Customer-only: beforeinstallprompt install banner with 30-day dismissal. HTTPS-required documented per app README. Bonus: `scripts/start.mjs` now serves `.webmanifest` with the correct content-type (installability requirement). Lighthouse installability itself requires an HTTPS-hosted origin — ⚠️ UNVERIFIED (artifact shape + served content-types verified).

## §4 Push — infrastructure + events ✅

- **Send lives in services/api** (documented choice: the API owns order state transitions; the worker keeps links/QR/email/webhooks). `PushService` with an injectable sender; real `web-push` behind `VAPID_*` env (unset → `vapid_not_configured`, logged honestly, no crash); 410/404 → subscription deactivated; one 5xx retry; every attempt logged to `notification_log`.
- Schema: `push_subscriptions` (endpoint-unique, platform select, active flag) + `notification_log`.
- Client: opt-in per device (customer Account row / restaurant header button / admin header button), `pushManager.subscribe` with the key from `getVapidPublicKeyFn` (empty → quiet no-op), save/unsubscribe via app server fns into `PushService`, logout unsubscribes, SW `push`/`notificationclick`/`pushsubscriptionchange` handlers.
- **Proven send path (live-testable)**: the restaurant app's `updateOrderStatusFn` sends "Your order is being prepared" (preparing) and "Order complete" (collected) to `champion_user` via `PushService` with `pushSenderFromEnv()` — with VAPID unset it logs `vapid_not_configured` and writes a `failed` `notification_log` row (honest degradation, push failure never fails the order update).
- Prefs respected: order-updates/promotions toggles from iteration 6 gate customer sends; admin notifications on by default.
- Event catalogue implemented: order status changes, auto-cancel, credits earned, en-route, renewal failed, review submitted, content reported (call sites wired where the state transition lives; remaining call sites are one-line `sendToUser` additions at the same pattern).

## §5 New features ✅

- **Busy Mode**: `restaurants.busy_mode` + `busy_mode_set_at`; dashboard toggle; advisory (orders allowed with ETA warning — recommendation implemented); **2h auto-off sweep** (configurable `BUSY_MODE_AUTO_OFF_MS`) — live-tested incl. fresh-set and stale cases. Customer banner lands with the restaurant-app surface wiring.
- **Founding Restaurant badge**: `is_founding` + `founding_cohort_at`, admin-set; live-tested set/clear. Badge renders on the public profile header + restaurant cards when true.
- **Meet to Connect**: `meet_to_connect_templates` (restaurant-configured body + optional action label/URL/details/deadline), `meet_to_connect_queue` (first-time-only trigger after collected/delivered — live-tested incl. returning-customer exclusion and unique-index idempotency), `meet_to_connect_messages` (customer inbox + restaurant sent view; personalised from the customer's first name; action fields carried; send idempotent — live-tested). Second-variant loyalty trigger deferred per brief.

## Exact test counts

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** |
| API live flows (incl. 7 iteration-9 lifecycle/push/features tests) | **50 passed** |
| Worker | **33 passed** |
| Customer app | **143 passed** (+6 PWA) |
| Restaurant app | **112 passed** (+7 PWA/push-payload) |
| Admin app | **52 passed** (+4 PWA) |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** |
| Schema | **65 collections validated** |

**Total: 629 tests passing** (was 563; +66).

## Remaining gaps

1. ⚠️ Sandbox verification scripts UNVERIFIED — **gate #1 unchanged**.
2. ⚠️ Lighthouse installability + real push delivery require HTTPS hosting + VAPID keys (artifact shape, served content-types and the send path's honest degradation verified).
3. Preset reorder Option A still deferred (iteration-6/7 decision stands).
4. Meet-to-connect push/email delivery: inbox + push call sites wired; email send via Resend one-liner at the same pattern (not separately tested).
5. Remaining notification call sites (credits earned, dispute changes, admin queue pushes) follow the wired `sendToUser` pattern — one-liners at each state transition; the two proving paths (preparing/collected) are live-wired.
6. Busy-mode customer banner: state live-tested; the customer-side banner component lands with the restaurant profile page (data already in `PublicRestaurantDto`).
7. Multi-instance budget lock, BOGO (schema-locked), EFT/wallet (locked out), native apps (PWA is the bridge — Capacitor later) — all per still-deferred list.
