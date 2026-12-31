# MunchMap

A unified monorepo for the MunchMap food-ordering platform: marketplace +
in-restaurant ordering, group orders, Munch Credits, restaurant mini-websites, and a
zero-commission commercial model.

## Stack

- **Frontends:** TanStack Start + React 19 + TypeScript (`apps/customer`,
  `apps/restaurant`, `apps/admin`)
- **Domain layer:** TypeScript over PocketBase (`services/api`) — auth, orders,
  payments, credits, admin
- **Worker:** Python FastAPI (`services/worker`) — short links, QR, Resend email,
  Paystack webhook receiver
- **Shared packages:** `packages/fees` (pure fee engine), `packages/types`,
  `packages/ui`
- **Data:** PocketBase (schema-as-code in `database/pocketbase`), pnpm workspaces +
  Turborepo

## Quick start

```bash
pnpm install --frozen-lockfile   # pnpm-lock.yaml is committed; CI uses the same

# fee engine tests (locked commercial rules)
pnpm fees:test

# api domain tests
pnpm --filter @munchmap/api test

# worker tests
pnpm worker:test

# PocketBase schema: build, validate, import against a running server
pnpm schema:validate
cd database/pocketbase
node scripts/build-schema.mjs
PB_URL=http://127.0.0.1:8099 PB_SUPERUSER_EMAIL=... PB_SUPERUSER_PASSWORD=... \
  node scripts/import-schema.mjs
node scripts/live-rule-check.mjs   # verifies the security rules live

# type-check everything
pnpm turbo run type-check
```

Environment variables: see `docs/.env.example` (consolidated reference) and the
per-app/worker `.env.example` files. Never commit real secrets.

## Documentation

| Doc | Contents |
|---|---|
| [docs/source-mapping.md](docs/source-mapping.md) | How the three source repos map into this one; fixed bugs |
| [docs/pricing-fees.md](docs/pricing-fees.md) | Fee identifiers, thresholds, worked examples |
| [docs/payment-flow.md](docs/payment-flow.md) | Paystack splits, credits tender, pay-at-till |
| [docs/refund-dispute-policy.md](docs/refund-dispute-policy.md) | No wallet; clawback/invoice/settlement hold; chargebacks |
| [docs/paia-manual.md](docs/paia-manual.md) | PAIA §51 manual (legal review is a launch gate) |
| [docs/subscription-rules.md](docs/subscription-rules.md) | Plans, trial/grace, what plans can never gate |
| [docs/mini-website.md](docs/mini-website.md) | Four presets, media rules, SEO |
| [docs/ecosystem-map.md](docs/ecosystem-map.md) | Runtime topology and data-flow rules |
| [docs/security.md](docs/security.md) | Threat-model fixes, protections, gaps |
| [docs/BUILD_REPORT.md](docs/BUILD_REPORT.md) | What is implemented/tested, what is deferred, launch gates |

## Commercial model (locked)

- Food commission **0% on every plan**; no individual service fee.
- Low-order fee R6 once per order below R70 food subtotal (delivery excluded,
  marketplace channels only, non-refundable).
- Group-order coordination fee R3/R4/R5 per participant by post-discount food
  subtotal.
- One restaurant-funded discount per order; credits are a payment method.
- In-restaurant channels carry zero platform fees; pay-at-till supported.
- No wallet, no cash delivery, no card-on-delivery, no reservations, no SMS,
  no social login at launch.
