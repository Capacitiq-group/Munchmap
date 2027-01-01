# @munchmap/app-customer

Customer web app for MunchMap — a TanStack Start port of the screens of the
old Express/MongoDB system. The stack is new (TanStack Start + PocketBase +
services/api); the screens are the port. **Fee and total values always come
from the server** — the client never computes fees.

## Purpose

- Browse restaurants by city + cuisine, view menus, build a cart, and check
  out (delivery or collection).
- Track placed orders with the server-recorded fee breakdown.
- Counter-side collection verification page (public, rate-limited).
- Customer accounts (email + password; optional referral code at signup).

## Screens

| Route | Screen |
| --- | --- |
| `/` | Home hero with city + cuisine search bar linking to `/search/:city`; top-rated restaurants |
| `/search/:city` | Browse: cuisine filter chips, name search, sort dropdown (rating / delivery price / prep time), result cards, "Load more" pagination |
| `/restaurant/:slug` | Restaurant detail: menu (categories + items), per-restaurant cart in `sessionStorage`, delivery/collection toggle, checkout via server function |
| `/order-status` | Signed-in order list (champion or participant), 5s client-side polling, per-order fee breakdown read from the order record's `*_cents` fields, collection reference for collection orders; login prompt card when signed out |
| `/collect/:orderId?code=` | Counter-side collection verification (public): order ref + items preview, "Confirm collection" verifies the collection reference and `ready_for_collection` status server-side, then marks collected. Unauthenticated like the source, rate-limited server-side (in-memory limiter) |
| `/sign-in` | Customer sign-in (PocketBase `authWithPassword` client-side) |
| `/register` | Customer registration with optional referral code (permanent codes; the welcome-credit organic rule is enforced server-side by services/api) |

No reservations/booking CTAs. No social login (explicitly removed).
Google Pay / Apple Pay absent at launch.

## Data rules (important)

- **Public projection only.** Public screens read PocketBase directly and
  map records to `@munchmap/types` `PublicRestaurantDto`; only
  `status = "active"` restaurants are visible (collection rule) and no KYC,
  bank or owner fields are ever read.
- **No client-side fee computation.** The cart shows a display-only food
  subtotal (menu `price_cents` sums) and the restaurant's listed
  `deliveryPriceCents` when the fulfilment toggle is Delivery — nothing
  else. Pre-checkout screens carry the neutral note:
  “Low-order fee (R6 below R70) and coordination fees apply at checkout —
  computed server-side.”
- **Checkout submits only `menuItemId` + `quantity`** (+ fulfilment and
  delivery address fields). The server function resolves every price and
  fee through `@munchmap/api` `createOrder` and returns the server-computed
  totals + Paystack split.
- **Payments.** In mock mode (`PAYSTACK_MOCK=1` / mock key) the success
  panel reads “Mock payment: order created” with the order reference (and
  the collection reference for collection orders). In live mode the panel
  documents the redirect: the customer would be sent to Paystack's hosted
  checkout for the charge (initialization is a server-side step; not wired
  in this port).
- **Auth token storage trade-off.** The PocketBase SDK keeps the session
  token in `localStorage` (chosen for simplicity, matching the source
  system). This accepts XSS token-theft risk in exchange for avoiding a
  server-side session cookie round-trip. No social login.

## Routing

Routes are **code-based** (`src/app/routes.tsx`, `createRoute` +
`addChildren`) — no file-routing codegen in the data path. The TanStack
Start toolchain still requires a routes directory with a root route, so
`src/routes/__root.tsx` exists purely to satisfy the generator; the
`routeTree.gen.ts` it produces is NOT imported anywhere.

## Server functions

- `src/server/create-order.ts` — checkout; verifies the (optional) session
  token, resolves delivery mode from the restaurant's config, calls
  `createOrder`, returns tagged results (`OrderValidationError` mapped to
  field errors).
- `src/server/collection.ts` + `collect-limiter.ts` — public preview +
  confirm collection, in-memory sliding-window rate limit per order + IP.
- `src/server/register.ts` — customer account creation (users have no
  public create rule — mass-assignment fix), referral code resolution.

## Commands

```bash
pnpm --filter @munchmap/app-customer dev         # vite dev (SSR)
pnpm --filter @munchmap/app-customer build       # client + SSR bundle (dist/)
pnpm --filter @munchmap/app-customer start       # node runner (scripts/start.mjs, PORT env)
pnpm --filter @munchmap/app-customer type-check  # tsc --noEmit
pnpm --filter @munchmap/app-customer lint        # same as type-check
pnpm --filter @munchmap/app-customer test        # vitest (cart helpers)
```

Copy `.env.example` to `.env` and point it at your PocketBase instance.
Requires `POCKETBASE_ADMIN_EMAIL` / `POCKETBASE_ADMIN_PASSWORD` for the
server functions (superuser operations are proxied server-side only).

## Build status / toolchain notes (honest record)

- Verified: `type-check` passes, `vitest` 13/13 pass, `vite build` produces
  both the client bundle (`dist/client`) and the SSR server
  (`dist/server/server.js`).
- **Live end-to-end verified** against a real PocketBase (v0.26.2, bundled
  schema): SSR pages render real data (`/`, `/search/Cape Town`,
  `/restaurant/harbour-spoons` show the seeded restaurant, menu, prices);
  customer registration + referral tagging (`referred_by` + `referrals`
  row, permanent `referral_code` generated); sign-in + `/order-status`
  polling with the fee breakdown read from the order's `*_cents` fields;
  `/collect/:orderId?code=` preview + "Confirm collection" flipping the
  order to `collected` server-side; guest checkout reaching
  `services/api createOrder`.
- `@tanstack/react-start` is pinned to the exact version `1.168.61`
  instead of an open caret. Reason: newer 1.17x releases dropped Vite 6
  support — their build planning emits only `rolldownOptions`, which
  Vite 6 ignores, so `vite build` falls back to the default
  `index.html` entry and fails. `1.168.61` (via
  `@tanstack/start-plugin-core@1.171.50`) emits both `rollupOptions` and
  `rolldownOptions` and builds cleanly on the pinned `vite ^6.3.5`.
  pnpm still warns about the plugin's declared peer range
  (`vite >= 7`); it is a range mismatch only — the build and runtime work.
- `VITE_POCKETBASE_URL` is a build-time variable (Vite convention): set it
  when running `vite build`, not only at runtime.

## Known pre-existing blockers (outside this app — not modified here)

Two bugs were discovered in pre-existing code during end-to-end testing.
This port's instructions forbid touching other packages, so they are
documented rather than fixed:

1. **Checkout cannot complete against the bundled schema.**
   `packages/fees` writes `fee_ledger.belongs_to` as the uppercase engine
   enum (`"MUNCHMAP" | "RESTAURANT"`, see
   `packages/fees/src/types.ts` `FeeBeneficiary`), but the bundled
   PocketBase schema restricts `fee_ledger.belongs_to` to lowercase
   `["munchmap", "restaurant"]`
   (`database/pocketbase/schema/collections.json`). Every
   `createOrder` fails on the fee-ledger write with
   `validation_invalid_value: Invalid value RESTAURANT.` Fix: align the
   schema select values with the engine enums (or lowercase in
   `toFeeLedgerRecord`). Checkout is fully wired — the UI shows the
   server's error via the checkout result card until this is fixed.
2. **No `created`/`updated` autodates** exist on most collections in the
   bundled schema, so any sort/filter that references them (`sort:
   "-created"` etc.) fails with a PB 400. The customer app does not rely
   on them (orders sort by the explicit `submitted_at` field).


## PWA + web push (iteration-9)

The customer app is a PWA: `public/manifest.webmanifest` (name "MunchMap",
theme `#0C453C`, portrait), `public/sw.js` (module service worker served at
`/sw.js`), and `public/offline.html` (offline fallback for navigation
failures). Icons are generated 192/512 PNGs plus maskable variants under
`public/icons/`.

Cache strategy (shared rules in `public/pwa-shared.js`, imported by `sw.js`
and by the vitest suite so they cannot drift): the app shell (offline page,
manifest, icons) is precached; same-origin static assets are
stale-while-revalidate; HTML navigations are network-first (pages are SSR'd
and session-aware, so HTML is never cached); API and TanStack server-function
paths (`/api/`, `/_serverFn/`) and all cross-origin traffic are NEVER cached.

Push: the SW registers on boot; a "new version available — Refresh" banner
appears when a worker is waiting. Web push is opt-in per device (Account →
Notification preferences → "Order updates (push) on this device"). The VAPID
public key is fetched from `getVapidPublicKeyFn`
(`process.env.VAPID_PUBLIC_KEY ?? ""`) — when it is empty (this build), push
registration is skipped as a quiet no-op and the UI says so honestly; the app
never breaks when push is unconfigured. Subscriptions are persisted through
`savePushSubscriptionFn` → services/api `PushService.subscribe` with the
signed-in user id (token re-validated server-side); sign-out calls
`unsubscribePushFn`. `pushsubscriptionchange` re-subscribes silently when
permission was already granted. The "Install MunchMap" banner handles
`beforeinstallprompt`; a dismissal is remembered for 30 days (localStorage).

**HTTPS requirement:** PWA installability (manifest + service worker) and web
push require HTTPS in production — browsers only expose them on secure
origins (or `localhost` for development). Behind the pilot's TLS proxy this
is satisfied; plain-HTTP staging hosts will get no SW registration and no
push.
