# @munchmap/app-restaurant

MunchMap's restaurant portal — a TanStack Start (React 19 + Vite + Tailwind v4)
SSR app that ports the original restaurant-portal auth system onto the
monorepo's `@munchmap/api` domain layer and PocketBase.

## What is in this build

- **Complete auth flows** — register (user + draft restaurant + owner
  membership + verification email), email verification (auto-confirm via link
  token + neutral resend form), two-stage sign-in (password → mandatory TOTP
  challenge), MFA enrolment with QR + manual key (password-confirmed replace),
  functional forgot-password / reset-password pair, sign-out.
- **Portal status machine** — `unauthenticated | mfa_required | unverified |
  mfa_setup_required | no_restaurant_access | suspended | active`, enforced in
  route guards (loaders/beforeLoad) that redirect according to status.
- **/app shell** — sidebar navigation (Dashboard, Set up restaurant, Menu,
  Orders, Reviews, Billing, Settings) behind the protected layout.
- **/app/orders** — read-only order list (order_reference, status,
  payment_status, order_total_cents, submitted_at) fetched server-side **with
  the user's PocketBase token** so collection rules decide read access.
- **/app/settings** — theme picker (light/dark/system, persisted to
  localStorage) and the security activity panel from `securityOverview`
  (event, device summary, approximate location, unfamiliar flag).
- Other app pages are placeholder screens ("coming in the next build"), as in
  the source portal.

## How auth works (short version)

1. The browser authenticates against PocketBase (`auth-with-password`) via
   server functions; the resulting PocketBase token never touches client
   state. It lives **only** in an encrypted http-only session cookie.
2. Session layer (`src/lib/session.server.ts`, TanStack Start `useSession`):
   - `munchmap_portal` — `{token, userId, expiresAt}`, 12 h maxAge,
     sameSite=lax, secure in production, password = `SESSION_SECRET`.
   - `munchmap_portal_pending` — `{token, userId, email, expiresAt}`,
     5 min maxAge, holds the pre-MFA state between the password stage and the
     TOTP stage. Absolute expiry is re-checked on every read.
3. MFA is mandatory: sign-in returns `next: "mfa_required"` until a verified
   TOTP code; accounts without an enrolment get `mfa_setup_required` and are
   routed to `/auth/mfa-setup`. Replacing an active enrolment requires the
   account password.
4. All domain work runs server-side in TanStack Start server functions
   (`src/server/api.ts`) calling `@munchmap/api` (`register`, `login`,
   `verifyMfaChallenge`, `startMfaSetup`, `confirmMfaSetup`, `verifyEmail`,
   `resendVerification`, `requestPasswordReset`, `resetPassword`, `signOut`,
   `securityOverview`, `currentSession`, `loadMembership`). Domain errors
   (`AuthError`) are mapped to stable codes and rendered client-side from a
   local message map (`src/lib/messages.ts`).
5. Rate limits, unfamiliar-login emails, HMAC link tokens (24 h) and
   password-reset token binding are all owned by `@munchmap/api`.

## Architecture notes

- **Code-based routing** — routes are defined in `src/route-tree.tsx` with
  `createRootRoute`/`createRoute`; route generation is disabled
  (`tanstackStart({ router: { enableRouteGeneration: false } })`). No
  `routeTree.gen.ts`, so `tsc --noEmit` is independent of router codegen.
  `src/router.tsx` exports `getRouter()` for the Start plugin. Because the
  file-based generator normally writes the build-time routes manifest
  (`globalThis.TSS_ROUTES_MANIFEST`), `vite.config.ts` provides the same
  shape itself (one entry per route full path); this is tooling glue only —
  the app routes stay in `src/route-tree.tsx`.
- **Server-only isolation** — every server function imports `@munchmap/api`,
  the PocketBase clients and the session cookies **dynamically inside its
  handler**, so server-only modules never enter the client bundle and the
  Start import-protection rules stay satisfied.
- **PocketBase clients** — superuser client for domain writes/reads locked by
  rules (registration, MFA secrets, verification, login events), user-token
  client for rule-filtered reads (orders). `src/server/pb.server.ts`.

## Commands

```sh
pnpm --filter @munchmap/app-restaurant dev         # vite dev server (:3000)
pnpm --filter @munchmap/app-restaurant build       # vite build (SSR bundle)
pnpm --filter @munchmap/app-restaurant type-check  # tsc --noEmit (CI gate)
pnpm --filter @munchmap/app-restaurant lint        # alias of type-check
pnpm --filter @munchmap/app-restaurant test        # vitest run (session helpers)
```

`type-check` is the CI gate; the test suite covers the pure session/expiry
helpers in `src/lib/session-core.ts` (they run in plain node).

## Environment

Copy `.env.example` to `.env` (placeholders only there). Required for auth
flows:

| Variable | Purpose |
| --- | --- |
| `VITE_POCKETBASE_URL` | PocketBase URL as seen from the browser |
| `POCKETBASE_URL` | PocketBase URL as seen from the server |
| `POCKETBASE_ADMIN_EMAIL` / `POCKETBASE_ADMIN_PASSWORD` | superuser credentials (domain writes only) |
| `SESSION_SECRET` | >= 32 chars; encrypts the session cookie + salts device/IP hashes |
| `MFA_ENCRYPTION_KEY` | >= 32 chars; AES key for TOTP secrets at rest |
| `RESEND_API_KEY`, `RESEND_FROM_EMAIL`, `RESEND_FROM_NAME` | transactional email |
| `SUPPORT_EMAIL`, `PUBLIC_APP_URL` | email copy + link origin |

Plus `S3_*` and `FILE_PROCESSING_SERVICE_URL`/`TOKEN` placeholders for media
features that arrive in a later build.

## Documented deviations from the port spec

1. **vite ^7.0.0 instead of ^6.3.5** — `@tanstack/react-start@^1.168.0`
   declares a `vite >= 7` peer for its vite plugin; no 1.168+ release supports
   vite 6. `@tanstack/react-start` is additionally pinned `~1.168.0`
   (instead of `^1.168.0`) because 1.169+ moved to `vite >= 8`.
2. **Two pending-state cookies** — the spec's "separate `pending` cookie
   state" is implemented as a second encrypted cookie
   (`munchmap_portal_pending`, 5 min TTL) next to `munchmap_portal` (12 h),
   since `useSession` binds one maxAge per cookie.
3. **Client error-message map duplicated** — `@munchmap/api` is server-only
   (node:crypto), so the browser renders `AuthError` codes from a local copy
   in `src/lib/messages.ts` (canonical map remains in the api package).
4. **Build status: works** — `vite build` produces both environments
   (`dist/client` + `dist/server`). `dist/server/server.js` is a
   WinterCG-style fetch handler (default export `server.fetch(request)`), the
   standard Start build artifact — hosting it needs a runtime adapter
   (deploy preset / `vite dev` / your server of choice). Verified: type-check
   clean, vitest green, dev SSR + production fetch handler both return the
   expected redirects (`/` → `/auth/login`, `/app/*` → `/auth/login` while
   unauthenticated) and render the auth pages (200).

## PWA + web push (iteration-9)

The restaurant portal is a PWA: `public/manifest.webmanifest` (name
"MunchMap Restaurants", theme `#0C453C`), `public/sw.js` (module service
worker at `/sw.js`), `public/offline.html`, generated icons under
`public/icons/`. Cache rules live in `public/pwa-shared.js` (imported by
`sw.js` and by the vitest suite): app shell precached, static assets
stale-while-revalidate, HTML navigations network-first with the offline
fallback, `/api/` + `/_serverFn/` + cross-origin never cached.

Push is opt-in per device (header "Notifications" button). The VAPID key
comes from `getVapidPublicKeyFn` (`process.env.VAPID_PUBLIC_KEY ?? ""`) —
when unset (this build) the button reports the honest "Push is not
configured on this deployment" and nothing else happens. Subscriptions are
persisted through `savePushSubscriptionFn` (portal session cookie →
services/api `PushService.subscribe`); sign-out calls `unsubscribePushFn`.

**Real push path (iteration-9 proof):** `updateOrderStatusFn`
(`src/server/floor.ts`) sends one customer push after a successful floor
flip — "preparing" ("Your order … is being prepared") and "collected" — to
`order.champion_user` via services/api `PushService.sendToUser` with
`pushSenderFromEnv()` (mock-safe: `vapid_not_configured` when unset, logged
and written to `notification_log`; a push failure never fails the order
update). Payload copy is built by the pure helper `src/lib/push-payload.ts`.

**HTTPS requirement:** PWA installability and web push require HTTPS in
production (`localhost` is exempt for development).
