# MunchMap Ecosystem Map

How the monorepo pieces fit together.

## Repository layout

```
apps/
  customer/    TanStack Start + React + TS — ordering experience (web)
  restaurant/  TanStack Start + React + TS — restaurant portal (auth port from portal repo)
  admin/       TanStack Start + React + TS — platform staff console
services/
  api/         TS domain layer (PocketBase + Paystack + Resend + fees) + PB hooks
  worker/      Python FastAPI — short links, QR codes, Resend email, Paystack webhook receiver
packages/
  ui/          shared components + money formatting
  types/       shared TS types, PB collection constants, client factories
  fees/        pure fee engine (the locked commercial rules), 49 tests
database/
  pocketbase/  schema source → collections.json + JS migration, validators, import/live-check
docs/          product + operational documentation
```

## Runtime topology

```
                         ┌────────────────────────────┐
   Customers ───────────▶│ apps/customer (TanStack)   │──┐
   Restaurant staff ────▶│ apps/restaurant (TanStack) │──┼──▶ PocketBase (records + auth)
   Platform staff ──────▶│ apps/admin (TanStack)      │──┘        ▲
                         └────────────┬───────────────┘           │
                                      │ server functions          │
                                      ▼                           │
                         ┌────────────────────────────┐           │
                         │ services/api (TS domain)   │───────────┘
                         │  · auth service (ported)   │──▶ Paystack API (payments, splits)
                         │  · orders + fee engine     │──▶ Uber Direct (delivery)
                         │  · credits/referrals       │──▶ Resend (email)
                         │  · admin/approvals         │──▶ Didit (KYC/KYB)
                         └────────────────────────────┘
                         ┌────────────────────────────┐
   Stickers/QR ─────────▶│ services/worker (Python)   │──▶ PocketBase (short_links, qr_codes)
                         │  /r/{code} redirect        │──▶ Resend (email templates)
                         │  /links /qr /webhooks      │
                         └────────────────────────────┘
```

## Data flow rules

1. **Apps read** public catalog data (restaurants, menus, cuisines) directly from
   PocketBase with the public-safe projections.
2. **Apps never write** financial records. `orders`, `fee_ledger`, `payments`,
   `payment_breakdowns`, `refunds`, `chargebacks`, credits ledgers, referrals,
   `abuse_checks` have null client rules — only `services/api` (superuser client,
   after domain-level authorisation) writes them.
3. **Fees are engine-computed** (`packages/fees`) inside `services/api`; the client
   submits only `menuItemId` + quantity (+ channel/delivery details/discount code/
   credits intent).
4. **Worker** owns short links + QR + outbound webhook verification; its write
   endpoints require a PocketBase user token or the shared worker secret.

## Where each locked rule lives

| Rule | Where |
|---|---|
| Fee identifiers, thresholds, tiers | `packages/fees/src/{types,coordination,low-order,engine}.ts` |
| Discount allocation | `packages/fees/src/discount.ts` |
| Settlement / split / credits tender / pay-at-till | `packages/fees/src/settlement.ts` |
| Server-side fee enforcement + bug fixes (R0 items, negative qty, mass-assignment, public leaks) | `services/api/src/orders/order-service.ts` |
| Auth (register/MFA/sessions/rate limits/unfamiliar login) | `services/api/src/auth/*` + `apps/restaurant` session layer |
| Credits / welcome / referral / abuse HMAC | `services/api/src/credits/credits-service.ts` |
| Mini-website validation | `services/api/src/profiles/profile-service.ts` |
| Subscription lifecycle | `services/api/src/subscriptions/subscription-service.ts` |
| Status locks (no self-activation) | `database/pocketbase/schema` rules (`@request.body:isset`) |
| Worker auth | `services/worker/app/auth_dependency.py`, `link_authz.py` |

## Environments

- Local: `pocketbase serve` + `pnpm dev` per app + `uvicorn` worker; schema via
  `pnpm schema:validate` + `database/pocketbase/scripts/import-schema.mjs`.
- CI: type-check, lint, fees tests, api tests, worker tests, schema validation
  (`.github/workflows/ci.yml`).
- Launch gates are listed in `docs/BUILD_REPORT.md`.
