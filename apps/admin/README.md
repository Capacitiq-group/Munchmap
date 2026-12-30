# @munchmap/app-admin

MunchMap platform staff console — a TanStack Start port of the admin
screens of the old Express/MongoDB system. Staff are `account_type = staff`
users; every privileged operation re-verifies the role **server-side** and
proxies superuser operations through server functions. Fee and total values
always come from the server (`packages/fees` / `services/api`).

## Purpose

- Work the restaurant verification queue (approve / reject with reasons).
- Review KYC + documents + payout status per restaurant.
- Initiate refunds by order reference (Paystack; no wallet on this platform).
- Moderate content reports.
- Resolve abuse-check appeals (fingerprints stay sealed).
- Run date-range fee reports (proving commission and individual service
  fees are zero).

## Screens

| Route | Screen |
| --- | --- |
| `/login` | Staff sign-in. `account_type = staff` is checked client-side for UX and re-verified server-side on every server function |
| `/` | Verification queue: restaurants filtered by `verification_status` tabs; rows show name, city, status badge, submitted date and link to `/restaurants/:id` |
| `/restaurants/:id` | Approval review: KYC status card (trader type, Didit **status selects only** — raw decision JSON is never rendered), documents (COA / premises approve / reject with reason via `reviewDocument`), payout account presence (**bank name + verified_at only — never account numbers**), requirements checklist, final decision card — Approve calls `approveRestaurant` and renders the unmet-requirements list on failure; Reject takes a reason and calls `rejectRestaurant` |
| `/refunds` | Refund initiation by order reference (`initiateRefund` via server function): lookup shows the server-side order total, amount validation, reason, refund starts `pending`. No wallet exists — the screen links to the refund & dispute policy docs |
| `/reports` | Open `content_reports` moderation list (reason, restaurant, media reference) with Actioned / Dismissed buttons (`moderateContentReport`) |
| `/abuse-appeals` | `abuse_checks` with appeal_status submitted / under review; resolve Uphold / Reject with note (`resolveAbuseAppeal`). Shows `hmac_key_version` + reason codes; **raw fingerprints are never fetched or rendered** |
| `/fee-report` | Date-range fee report (`feeReport`): low-order fee totals, coordination fee totals, commission row rendered as “R0.00 (locked)”, individual service fee row “R0.00”. Note: fees are computed by `packages/fees` server-side; this report aggregates `fee_ledger` only |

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
  superuser client).
- `src/server/data.ts` — queue, review, refund lookup, reports, appeals,
  fee report reads (GET server functions).
- `src/server/actions.ts` — staff-guarded proxies over `@munchmap/api`
  admin-service: `approveRestaurant`, `rejectRestaurant`, `reviewDocument`,
  `initiateRefund` (with `PaystackClient`), `moderateContentReport`,
  `resolveAbuseAppeal`.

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

- Verified: `type-check` passes, `vitest` 14/14 pass, `vite build` produces
  both the client bundle (`dist/client`) and the SSR server
  (`dist/server/server.js`).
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

Two bugs were discovered in pre-existing code during end-to-end testing
(this port is forbidden from touching other packages, so they are
documented):

1. **`/fee-report` cannot run against the bundled schema.**
   `services/api` `feeReport()` filters `fee_ledger` on `created`, but the
   bundled PocketBase schema defines no `created`/`updated` autodate
   fields on fee_ledger (or most other collections) — PocketBase answers
   400 "Something went wrong while processing your request." The screen
   and server function are wired correctly and surface the server error;
   adding autodate fields to the schema (or changing the filter to an
   explicit date column) fixes it. The row rendering (including the
   "R0.00 (locked)" commission row) is unit-tested in
   `test/validation.test.ts`.
2. **No `created`/`updated` autodates** also means the queue and lists
   cannot sort server-side by date; this console sorts in memory by KYC
   submission date instead.
3. Related customer-side blocker: the fee engine writes
   `fee_ledger.belongs_to` uppercase (`"RESTAURANT"`) while the schema
   select allows only lowercase — see `apps/customer/README.md`.
