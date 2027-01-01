# @munchmap/app-admin

MunchMap platform staff console — a TanStack Start port of the admin
screens of the old Express/MongoDB system. Staff are `account_type = staff`
users; every privileged operation re-verifies the role **server-side** and
proxies superuser operations through server functions. Fee and total values
always come from the server (`packages/fees` / `services/api`).

## Purpose

- Work the restaurant verification queue (approve / reject / suspend).
- Review KYC + documents + payout status per restaurant.
- Initiate refunds by order reference and work the refund queue
  (approve / reject) with linked order adjustments and read-only chargeback
  tracking (Paystack; no wallet on this platform).
- Moderate content reports (dismiss, hide flagged media, request correction,
  suspend restaurant).
- Resolve abuse-check appeals (fingerprints stay sealed).
- Run filtered fee reports (proving commission and individual service fees
  are zero).
- Inspect the champion credit ledger, the credits budget (issuance vs cap),
  subscriptions, and promotions/vouchers (read-only).

## Screens

| Route | Screen |
| --- | --- |
| `/login` | Staff sign-in with a TOTP MFA challenge step when the staff user has an active `restaurant_mfa` enrolment (`staffMfaRequiredFn` + `verifyStaffMfaFn`, reusing services/api `verifyTotpCode`). The PB token is held out of localStorage until the code verifies |
| `/` | Verification queue: restaurants filtered by `verification_status` tabs plus a **Suspended** tab (restaurants.status); rows show name, city, status badges, delivery/collection flags, cuisine count, submitted date and link to `/restaurants/:id` |
| `/restaurants/:id` | Approval review: KYC status card (trader type, Didit **status selects only** — raw decision JSON is never rendered), documents (COA / premises approve / reject with reason via `reviewDocument`), payout account presence (**bank name + verified_at only — never account numbers**), requirements checklist, final decision card — Approve calls `approveRestaurant` and renders the unmet-requirements list on failure; Reject takes a reason and calls `rejectRestaurant`; Suspend calls `suspendRestaurantFn` (restaurants.status = suspended, reason recorded on kyc_verifications.rejection_reason) |
| `/refunds` | Refund initiation by order reference (`initiateRefund` via server function), the refund queue (all refunds rows with mechanism + status; pending rows get Approve → `initiateRefund`/confirm and Reject → thin `rejectRefundFn` marking the row failed with the note; refunds.status only allows pending/processed/failed/reversed), expandable linked `order_adjustments` rows, and a read-only chargeback tracking table (status/stage/evidence_due_at) |
| `/reports` | `content_reports` moderation with status tabs and humanized reason badges (misleading_image, ai_misrepresentation, inappropriate_content, copyright, wrong_info, other). Actions: Request correction (status reviewing + note), Dismiss (`moderateContentReport`), Hide flagged media (status actioned + menu_item is_available=false or a hidden marker on media_assets.alt_text — never a delete), Suspend restaurant (status actioned + restaurants.status=suspended via `suspendFromReportFn`) |
| `/abuse-appeals` | `abuse_checks` with appeal_status submitted / under review; Move to under review (`markAppealUnderReviewFn`), resolve Uphold / Reject with note (`resolveAbuseAppeal`). Shows `hmac_key_version` + reason codes; **raw fingerprints are never fetched or rendered** |
| `/fee-report` | Fee report filtered by fee_identifier, date range, restaurant and channel (via order join): totals table, per-identifier breakdown, per-channel breakdown. Commission row renders "R0.00 (locked)", individual service fee row "R0.00" — always. Note: fees are computed by `packages/fees` server-side; this report aggregates `fee_ledger` only |
| `/champion-credits` | Champion credit ledger entries (user, order, entry_type earned/spent/expired/reversed, signed amount, expires_at) with entry-type filter |
| `/credits-dashboard` | Credit budget: issuance vs cap progress bar (cap = max(R200 floor, 5% of MRR from active/trial subscriptions) via `getCreditBudgetStatus` in services/api), paused warning, issuance-by-source this month, recent `credits_ledger` entries |
| `/subscriptions` | Org-anchored subscriptions (plan, status badge, price, current_period_end, orders_disabled, cancel_at_period_end) |
| `/vouchers-promotions` | Read-only promotions table (restaurant, code, type, status, redemption_count, attributed_revenue_cents) and vouchers table (code, type, value, status, expires_at) |

## Data rules (important)

- **No raw leaks.** Server functions return explicit projections. Account
  numbers, Paystack recipient/codes, Didit decision JSON and payment
  instrument fingerprints are structurally absent from every payload.
- **Server-side authorisation.** The browser token is only a door pass;
  `requireStaff` (src/server/guard.ts) re-validates it with
  `authRefresh` + `account_type === "staff"` before any superuser work.
- **Server-side fees.** All fee/total figures come from PocketBase records
  or services/api; the console never computes money.

## Routing

Routes are **code-based** (`src/app/routes.tsx`, `createRoute` +
`addChildren`) — no file-routing codegen in the data path. The TanStack
Start toolchain still requires a routes directory with a root route, so
`src/routes/__root.tsx` exists purely to satisfy the generator; the
`routeTree.gen.ts` it produces is NOT imported anywhere.

## Server functions

- `src/server/guard.ts` — `requireStaff` guard (authRefresh + role check +
  superuser client; also returns the staff email for the TOTP label).
- `src/server/data.ts` — GET reads: verification queue (flags + cuisine
  counts), restaurant review, refund lookup, refund queue (+ linked order
  adjustments), chargebacks, content reports (status tabs), abuse appeals,
  fee report (filters + breakdowns), champion credit ledger, credits
  dashboard (`getCreditBudgetStatus` + recent ledger), subscriptions,
  promotions/vouchers.
- `src/server/actions.ts` — staff-guarded proxies over `@munchmap/api`
  admin-service (`approveRestaurant`, `rejectRestaurant`, `reviewDocument`,
  `initiateRefund` with `PaystackClient`, `moderateContentReport`,
  `resolveAbuseAppeal`) plus thin status-level writes implemented directly
  on the superuser client: `suspendRestaurantFn`, `approveRefundFn`,
  `rejectRefundFn`, `requestCorrectionFn`, `hideReportedMediaFn`,
  `suspendFromReportFn`, `markAppealUnderReviewFn`, and the MFA step
  (`staffMfaRequiredFn`, `verifyStaffMfaFn` — findMfa + readStoredSecret +
  `verifyTotpCode` + markMfaUsed from services/api).

### Refund queue decision semantics (honest note)

`refunds.status` only allows `pending | processed | failed | reversed`, so a
staff-rejected refund is recorded as **failed** with the note folded into the
reason. Approving a pending row without a Paystack refund id routes through
admin-service `initiateRefund`; rows that already carry a Paystack refund id
were already charged by the domain layer, so approving them only confirms the
row as processed (preventing a double refund). The duplicate refunds row that
`initiateRefund` writes is reconciled onto the approved row and removed.

## Commands

```bash
pnpm --filter @munchmap/app-admin dev         # vite dev (SSR)
pnpm --filter @munchmap/app-admin build       # client + SSR bundle (dist/)
pnpm --filter @munchmap/app-admin start       # node runner (scripts/start.mjs, PORT env)
pnpm --filter @munchmap/app-admin type-check  # tsc --noEmit
pnpm --filter @munchmap/app-admin lint        # same as type-check
pnpm --filter @munchmap/app-admin test        # vitest (pure helpers)
```

Copy `.env.example` to `.env`. Requires `POCKETBASE_ADMIN_EMAIL` /
`POCKETBASE_ADMIN_PASSWORD` (superuser operations are proxied server-side
only) and `PAYSTACK_SECRET_KEY` for real refunds (`PAYSTACK_MOCK=1` keeps
the Paystack adapter in mock mode).

## Build status / toolchain notes (honest record)

- Verified (iteration 3): `type-check` passes, `vitest` 26/26 pass (14
  pre-existing + 12 new unit tests for the refund decision formatter, budget
  dashboard math, fee-report row locking and the report reason humanizer),
  `vite build` produces both the client bundle (`dist/client`) and the SSR
  server (`dist/server/server.js`).
- **Live end-to-end verified** against a real PocketBase (v0.26.2, bundled
  schema): staff sign-in (`account_type = staff`), verification queue
  (city via expanded location, KYC submitted dates), review screen
  (KYC card, documents, payout bank name only, requirements checklist),
  approve-gate rejection rendering the unmet requirements list, full
  approve flipping the restaurant to `active`/`approved` and the KYC to
  `approved`/`is_live`, refund lookup + partial refund initiation
  (Paystack mock, refund row `pending`), content report actioning, abuse
  appeal uphold (key version + reason code shown, fingerprint sealed).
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

Bugs discovered in pre-existing code during earlier end-to-end testing
(this port is forbidden from touching other packages, so they are
documented):

1. **`/fee-report` schema autodates — RESOLVED at schema level.** The
   bundled `database/pocketbase/schema/collections.json` now defines
   `created`/`updated` autodate fields on fee_ledger (and the other
   collections), so the `created` filter in services/api `feeReport()` has
   something to filter on. Not re-verified live against a running
   PocketBase in iteration 3 — the screen surfaces any server error.
2. **Server-side date sorting now possible.** With the autodates present,
   the queue still sorts in memory by KYC submission date (that ordering is
   what staff want), while refunds/chargebacks/ledgers/subscriptions sort
   server-side with `sort: "-created"`.
3. Related customer-side blocker: the fee engine writes
   `fee_ledger.belongs_to` uppercase (`"RESTAURANT"`) while the schema
   select allows only lowercase — see `apps/customer/README.md`.
4. **MFA challenge depth (honest stub).** The login MFA step keeps the PB
   token out of localStorage until the TOTP code verifies, and every
   privileged server function re-verifies the staff role — but the raw
   token still exists in browser memory between authWithPassword and
   verification, and TOTP verification does not re-run services/api
   rate-limiting or login-event recording (verifyMfaChallenge does; the
   admin MFA step is deliberately thinner, reusing only verifyTotpCode per
   the iteration-3 brief).

## PWA + web push (iteration-9)

The staff console is a PWA: `public/manifest.webmanifest` (name "MunchMap
Admin", theme `#0C453C`, dark `#161616` background), `public/sw.js` (module
service worker at `/sw.js`), `public/offline.html`, generated icons under
`public/icons/`. Cache rules live in `public/pwa-shared.js` (imported by
`sw.js` and by the vitest suite): app shell precached, static assets
stale-while-revalidate, HTML navigations network-first with the offline
fallback, `/api/` + `/_serverFn/` + cross-origin never cached.

Push is opt-in per device (header "Notifications" button). The VAPID key
comes from `getVapidPublicKeyFn` (`process.env.VAPID_PUBLIC_KEY ?? ""`) —
when unset (this build) the button reports the honest "Push is not
configured on this deployment". Subscriptions are persisted through
`savePushSubscriptionFn` (staff token → `requireStaff` re-verification →
services/api `PushService.subscribe`); sign-out calls `unsubscribePushFn`.

**HTTPS requirement:** PWA installability and web push require HTTPS in
production (`localhost` is exempt for development).
