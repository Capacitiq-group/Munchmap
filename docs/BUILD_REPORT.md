# MunchMap Build Report

**Date:** 2026-12-31 · **Repo:** `munchmap` (monorepo, pnpm + Turborepo)
**Sources:** munchmap-restaurant-portal, munchmap-official, munchmap-automation (attached zips)

---

## 1. Source findings

All three repos were unpacked, read end-to-end and mapped before any build (see
[docs/source-mapping.md](source-mapping.md) for the full mapping). Key findings:

### munchmap-restaurant-portal (TanStack Start + PocketBase)
- 5-collection schema (`users`, `restaurants`, `restaurant_members`,
  `restaurant_mfa`, `auth_login_events`); TanStack Start SSR with encrypted
  session cookies; mandatory TOTP MFA (otpauth, AES-256-GCM at rest); HMAC-signed
  single-use email tokens; in-memory sliding-window rate limits; device/IP
  salted-hash fingerprints; unfamiliar-login emails.
- **Bug fixed:** `restaurants.listRule/viewRule/updateRule` referenced a
  `members.` prefix while the collection is `restaurant_members` — stale rules.
- **Bug fixed:** owners could write any restaurant field including `status`
  (self-activation) — now locked via `@request.body.status:isset = false`
  (verified live: owner attempt → 4xx, superuser → 200).
- **Gaps completed in the port:** forgot/reset-password flow was a stub without a
  route; the security overview was never wired into a route.

### munchmap-official (Express/Mongo + React/Vite)
- **Confirmed bugs (all fixed by construction in the new code):**
  1. Mass-assignment on restaurant creation — `MyRestaurantController.ts:48-52` spreads `req.body`; a creator could set `verification.isLive:true` and bypass KYC.
  2. Public GET returned full records incl. `bankDetails`; order lists and admin populates even leaked the owner's bcrypt password hash (`RestaurantController.ts:27,67-76`, `MyRestaurantController.ts:132-138`, `AdminController.ts:15-29`).
  3. Unknown menu items priced at R0 — `OrderController.ts:104` (`menuItem ? price : 0`).
  4. Negative quantities accepted — `parseInt("-2")` with only `isString()` validation (`OrderController.ts:105`, `validation.ts:99`).
  5. 15% commission applied to the whole `totalAmount` **including delivery fees and the platform's own fees** — `PaymentWebhookController.ts:41-43`; Paystack subaccount also created with `percentage_charge: 15`.
  6. Additionally fixed: unauthenticated `/debug-orders`-style endpoints; sort-key injection (`RestaurantController.ts:68`); webhook trusting `data.amount` for order totals; Google OAuth state never validated + JWT in URL; credentials committed in `.env.example`; decorative subscription gating (flags defined but never enforced).
- No group ordering, no credits/referral, no in-restaurant channels, no
  reservations anywhere in the sources — those features are new builds from the
  brief. Reservations did not exist, so no booking CTAs needed removal (verified
  by grep).

### munchmap-automation (Python FastAPI)
- Short links, QR PNGs, Resend email, Paystack webhook receiver, payout runner +
  wallet expectations.
- **Kept:** links/QR/email/webhook + their tests. **Removed:** payout runner,
  `payout_logic`, `/payouts/status`, wallet fields, payout emails (no-wallet platform).
- **Changed:** PocketBase admin auth migrated from `/api/admins` to
  `/api/collections/_superusers` (current PocketBase); write endpoints now require
  authentication (previously unauthenticated); restaurant-scoped link authorization.

---

## 2. What is implemented and tested

### Phase 0 — scaffold, schema, auth port, CI ✅
- Monorepo: pnpm workspaces + Turborepo; CI (GitHub Actions) runs type-check, lint,
  fees tests, api tests, worker tests, schema validation, **live PocketBase import**.
- PocketBase schema: **51 collections** generated from a readable source
  (`database/pocketbase/schema/collections.source.mjs`) with deterministic IDs;
  money fields enforced integer-cents by validator; sensitive fields hidden +
  isolated in superuser-only collections.
- Security rules **verified against a live PocketBase 0.29.3** (see §5): owner
  content updates pass; owner self-activation blocked; superuser activation works;
  anonymous reads only see `active` restaurants; anonymous creates blocked.
- Auth port from portal: register + email verification (HMAC tokens, 24h),
  mandatory TOTP MFA (AES-256-GCM, QR enrolment, password-guarded replacement),
  encrypted session cookies, rate limits, login events + unfamiliar-login emails,
  password reset (completed vs portal stub), security overview (wired vs portal gap).

### Phase 1 — pure fee engine ✅ (49 tests)
- `GROUP_ORDER_COORDINATION_FEE` (R3/R4/R5 tiers on post-discount per-participant
  food subtotal), `LOW_ORDER_FEE` (R6 once/order < R70 consolidated post-discount,
  delivery excluded, marketplace-only, non-refundable), `RESTAURANT_COMMISSION`
  and `INDIVIDUAL_SERVICE_FEE` locked at 0 with explicit zero audit lines.
- Discount allocation (proportional by pre-discount food subtotal, remainder to
  largest share, deterministic tie-break), in-restaurant exemptions, CATERING
  reserved, deterministic output for immutable submissions.
- Settlement: Uber Direct vs own courier vs collection; `all-proportional`
  bearer; credits as tender with shortfall handling; pay-at-till (no split, no
  fee ledger); actual-fee recording helper.
- Brief worked examples covered: R285/R12 (no fee) and R55/R12 (R6 fee).

### Phases 2–5 — domain layer ✅ (53 tests)
- Orders: server-side menu resolution (unknown items **rejected**, not R0),
  positive integer quantities, prices only from `menu_items`, fees engine
  server-side (client amounts ignored), one restaurant-funded discount per order,
  pay-at-till flags, collection references, immutable submissions,
  public projection (bank/KYC/owner/paystack structurally absent).
- Paystack adapter: `all-proportional` splits, HMAC-SHA512 webhook verification,
  mock mode (no live keys), actual-fee recording, refunds.
- Credits: welcome credit rules (organic only, 2 orders ≥ R400/30d, one per
  keyed-HMAC instrument), referral (R25, ≥ R200 referrer month, 30-day window,
  monthly cap 5 with 6th accept-and-void, no double dipping), credits ledger with
  30-day expiry, abuse checks (never block ordering; appeals recorded).
- Profiles: four presets, bounded sections, approved colour tokens only, gallery
  ≤ 20 × 10MB, menu images ≤ 4, rights + alt-text gates, AI disclosure warnings.
- Subscriptions: trial/grace/expiry timeline; software-feature-only gating.
- Admin: approvals without preauth (source-repo bug fixed), document review,
  refunds, reports moderation, abuse appeals, fee report proving 0 commission.

### Phase 7 — worker ✅ (33 tests)
- Ported links/QR/email/webhook with tests; payouts removed; `_superusers` auth;
  authenticated write endpoints with restaurant-ownership authorization; live
  smoke test of the full app passed (14 checks).

### Phases 6/8 — apps
See §4 for per-app status (ported screens + auth flows; build/type-check status
recorded honestly below).

---

## 3. Test output summary

| Suite | Command | Result |
|---|---|---|
| Fee engine | `pnpm fees:test` | **49 passed** |
| API domain | `pnpm --filter @munchmap/api test` | **53 passed** |
| Worker | `pnpm worker:test` | **33 passed** |
| Schema validation | `pnpm schema:validate` | 51 collections OK |
| Live rule check | `database/pocketbase/scripts/live-rule-check.mjs` | 7/7 checks passed on PB 0.29.3 |
| Workspace type-check | `pnpm turbo run type-check` | green (incl. apps — see §4) |

*(App test/type-check results are recorded in §4 exactly as measured.)*

## 4. Honest status per phase

| Phase | Status |
|---|---|
| 0 scaffold/schema/auth/CI | **Done** (schema live-verified; auth port complete) |
| 1 fee engine | **Done, fully tested** |
| 2 domain + Paystack adapter | **Done with mock tests; live keys not used (by design)** |
| 3 marketplace orders/group orders | **Core implemented + tested at service level** (group draft/join/submit via createOrder primitives; champion multi-participant submission covered by engine tests; end-to-end UI flow is a stub in the customer app) |
| 4 in-restaurant channels/tables/KDS/pay-at-till | **Schema + fee rules + pay-at-till settlement done**; KDS UI is a placeholder screen |
| 5 credits/referral/abuse | **Rules + ledger + fingerprints implemented and unit-tested**; expiry sweep job is a documented TODO |
| 6 mini-website editor | **Validation implemented + tested; editor UI and SSR public pages are scaffolded screens** (four presets enforced in code) |
| 7 worker | **Done** (payouts removed, auth added, superusers auth) |
| 8 admin panel | **Core screens + service functions implemented** (approvals, KYC review, refunds, reports, appeals, fee report) |
| 9 docs/build report | **Done** (this document) |

### Deferred / TODO (explicit, not hidden)
- **Expiry sweep job** for expiring credits (cron/worker) — rules exist, the
  scheduled job does not.
- **Uber Direct provider** integration in `services/api` (schema + cost routing
  done; the worker-style provider client is stubbed; mock provider only). No live
  keys used anywhere.
- **Group-order real-time collaboration** (participants joining a live cart) — the
  financial primitives (participants, allocations, immutable submission,
  adjustments) are done; the multiplayer join UX is not.
- **Enterprise billing UI** — org/brand/location/franchise schema exists; no UI.
- **Push notifications** — accepted at launch per brief (email only); channels in
  schema are future-ready.
- **App production builds** — type-check is the CI gate; SSR production builds
  recorded per-app in their READMEs (best-effort; toolchain-beta dependent).
- **VAT handling** — launch gate; no VAT fields emitted until confirmed.

## 5. Live PocketBase verification (not just paper rules)

Ran against PocketBase **v0.29.3** with the full 51-collection import:

```
owner content update:          200 OK (allowed)
owner sets status=active:      404 BLOCKED (correct — rule hides the mutation)
superuser sets status=active:  200 OK (platform operations)
anon read ACTIVE restaurant:   200 OK (public listing)
anon read DRAFT restaurant:    404 BLOCKED (no pre-launch leak)
anon create restaurant:        403 BLOCKED
anon create user:              403 BLOCKED (signup flows through server functions)
```

CI repeats this via the `PocketBase schema import against live binary` job.

## 6. Commands

```bash
pnpm install
pnpm turbo run type-check        # all packages incl. apps
pnpm fees:test                   # fee engine (49)
pnpm --filter @munchmap/api test # domain (53)
pnpm worker:test                 # worker (33)
pnpm schema:validate             # schema gate
# PocketBase (optional, strongest check):
cd database/pocketbase && node scripts/build-schema.mjs && node scripts/import-schema.mjs && node scripts/live-rule-check.mjs
```

## 7. External setup needed (launch)

1. **Paystack**: sandbox keys first; fingerprint stability test (charge the same
   instrument twice, confirm stable `data.fees` + authorization reuse behaviour);
   subaccount `bearer_type: all-proportional` verification on a real charge;
   then the live payment test. Mock adapter must be off (`PAYSTACK_MOCK` unset,
   real `sk_...`).
2. **Privacy/PIIA legal review** of `docs/paia-manual.md` + privacy notice wording
   (legitimate-interest statement for instrument fingerprints) — launch gate.
3. **HMAC key management**: generate `HMAC_FINGERPRINT_KEY` per environment;
   store separately from other secrets; rotation runbook = bump
   `HMAC_FINGERPRINT_KEY_VERSION` (fingerprints are versioned).
4. **Live payment test** (small real charge end-to-end incl. split + fee record).
5. **VAT confirmation** — pricing display and invoices currently exclude VAT
   pending confirmation.
6. PocketBase deployment + `_superusers` credential handling; S3-compatible storage
   for KYC documents/media.
7. Resend domain verification (SPF/DKIM); Uber Direct account (Phase 2 for live
   dispatch).

## 8. Non-negotiables honoured

No wallet · no commission (0% always) · no individual service fee · no cash
delivery · no card-on-delivery · no reservations · no catering service fee · no
platform-funded discounts · no arbitrary restaurant HTML/CSS/JS · no
pre-moderation · no SMS · no social login · server-side fee calculation only ·
no live provider credentials in the repo · no input zips or secrets committed ·
`.git` history included in the delivery zip.
