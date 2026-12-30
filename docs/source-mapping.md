# Source Mapping Note

How the three attached source repositories map into the new `munchmap` monorepo.
Written after unpacking and reading each repo (2026-12-31). One page, no code dumps.

## Sources

| Source repo | Stack | Role in monorepo |
|---|---|---|
| `munchmap-restaurant-portal` | TanStack Start (SSR/Nitro) + PocketBase + Resend + otpauth TOTP | Base for **apps/restaurant**; seed for the PocketBase schema; source of the auth system |
| `munchmap-official` | Express + MongoDB backend; React/Vite customer app; React admin app | **Feature/screen reference only** for apps/customer, apps/admin, services/api. Stack not carried over |
| `munchmap-automation` | Python FastAPI + httpx + qrcode + Resend | Base for **services/worker** (short links, QR, email, Paystack webhook receiver) |

## Detailed mapping

### From restaurant-portal → apps/restaurant + database/pocketbase
- `pb.json` (5 collections: `users`, `restaurants`, `restaurant_members`, `restaurant_mfa`, `auth_login_events`) is the seed for the new schema. The new repo keeps these collections and fixes their rules (below).
- `src/lib/auth/*` is ported to `services/api/src/auth/` (framework-agnostic core) and wrapped by TanStack Start server functions in `apps/restaurant`:
  - register + email verification (HMAC-signed single-use link tokens bound to account state, 24h TTL)
  - mandatory TOTP MFA (`otpauth`, AES-256-GCM-encrypted secrets, server-side verification, QR enrolment)
  - encrypted session cookie (12h, separate 5-minute MFA pending state)
  - in-memory sliding-window rate limits (login 10/10m, register 5/1h, forgot 5/30m, mfa_verify 8/5m, …)
  - unfamiliar-login detection via `auth_login_events` (device/IP salted-hash fingerprints; email on first sign-in from an unknown device)
- `src/lib/email/*` Resend templates ported to `apps/restaurant` + `services/api`.
- Known issues fixed in the port:
  1. **Stale rule references**: `restaurants.listRule/viewRule/updateRule` reference `members.user`/`members.role` but the collection is `restaurant_members`. Fixed to `restaurant_members_via(...)` lookups.
  2. **Owner self-activation**: the portal `restaurants.updateRule` lets owners write any field, including `status` (`draft → active`) with no field-level lock. Fixed with a PocketBase field update rule so `status` can only be changed by `_superusers`; owners update content fields only.
  3. Portal gaps not carried: `forgot-password` stub without route, unwired `securityOverview` panel (both completed in the port).

### From official → apps/customer, apps/admin, services/api (logic port, not stack)
- Express/MongoDB is **not** carried over; domain logic is reimplemented in TypeScript over PocketBase in `services/api`, with fees delegated to `packages/fees`.
- Screens ported as reference implementations (TanStack Start routes):
  - customer: home/search, restaurant detail (menu + cart + checkout), order status, QR collection page, user profile
  - restaurant: registration, onboarding wizard (trader type → documents → payout → plan), manage-restaurant form, orders tab, billing, marketing/QR/SEO tools
  - admin: verification queue, KYC/KYB review, review moderation
- Features **not present in any source** and therefore built new from the build brief: group orders, coordination fee, in-restaurant channels (QR_TABLE/DINE_IN/COUNTER/WAITER), pay-at-till, Munch Credits, welcome credit, referral, restaurant mini-websites, organisation/brand/location hierarchy.
- **Known bugs confirmed in the source (all fixed by construction in services/api):**
  1. Mass-assignment on restaurant creation — `MyRestaurantController.ts:48-52` spreads `req.body` into the model, so a client can set `verification.isLive:true` and bypass KYC. New code uses explicit whitelisted field mapping; status/verification fields are server-only.
  2. Public responses leak bank/KYC/user records — `RestaurantController.ts:27,67-76` returns full documents including `bankDetails`; order lists and admin populates even return the owner's bcrypt password hash. New code uses a public projection (slug, name, cuisines, hours, menus, ratings only) and never serialises bank/KYC/owner fields through public endpoints.
  3. Unknown menu items priced at R0 — `OrderController.ts:104` (`const price = menuItem ? menuItem.price : 0`). New order service rejects any cart item not present in the server-side menu (unknown `menu_item` → 400).
  4. Negative quantities accepted — `OrderController.ts:105` uses `parseInt`, so `-2` prices a line negatively. New order service validates positive integers server-side.
  5. 15% commission on delivery fees — `PaymentWebhookController.ts:41-43` computes `platformShareAmount = totalAmount * 15%` where `totalAmount` includes delivery; the Paystack subaccount was also created with `percentage_charge: 15`. New engine: `RESTAURANT_COMMISSION` is locked at 0; settlement is a explicit split computed by `packages/fees` (delivery goes to MunchMap for Uber Direct, restaurant for own courier), bearer `all-proportional`.
  6. Also fixed in the port: unauthenticated `/debug-orders`-style analytics endpoints (removed; all analytics scoped + auth-gated), sort-key injection (whitelist), webhook trusting `data.amount` for totals (server totals are authoritative; webhook records actual Paystack fee), Google OAuth state (no social login at launch — removed), committed credentials in `.env.example` (placeholders only).

### From automation → services/worker
- Kept: short-link service (`link_logic`/`link_service`/`shortcode` + tests), QR PNG generation (`qr_service`), Resend email service + templates (`email_service`), PocketBase client, Paystack webhook receiver with HMAC-SHA512 signature verification, `/health`.
- Removed: `payout_logic.py`, `payout_runner.py`, `scripts/run_payout_job.py`, `tests/test_payout_*`, payout status endpoint `/payouts/status/{restaurant_id}`, wallet balance fields, payout email templates, payout config. (No restaurant wallet in the new platform.)
- Changed: PocketBase admin auth migrated from `POST /api/admins/auth-with-password` to `POST /api/collections/_superusers/auth-with-password` (current PocketBase); new session-authenticated write endpoints (`POST /links`, `POST /qr`) — previously unauthenticated.
- Kept as-is: `seo_service.py` stub (Ollama SEO assistant deliberately unimplemented; stays scoped to keyword/tag suggestions in Phase 2+).

## What is deliberately NOT ported
- MongoDB/Express/Mongoose, React/Vite SPA stack, JWT-in-localStorage auth (replaced by PocketBase auth + encrypted SSR session cookies), Google OAuth (no social login at launch), Stripe remnants, wallet/payout runner, 15% commission, R5/R3 official fee values (superseded by the locked fee table: R6 low-order fee ≥ R70 threshold, R3/R4/R5 coordination tiers, 0% commission).
