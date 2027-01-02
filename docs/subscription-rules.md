# Subscription Rules

Status: implemented in `services/api/src/subscriptions/subscription-service.ts` and
`packages/types/src/domain.ts` (`SUBSCRIPTION_PLANS`, `SUBSCRIPTION_RULES`).

## Plans

| Plan | Monthly price | Status |
|---|---|---|
| **Starter** | **R399** | Validated |
| **Growth** | R799 | Proposed, unvalidated, configurable |
| **Business** | R1,499 | Proposed, unvalidated, configurable |
| **Enterprise / Franchise** | Custom pricing | Organisation/brand/location/franchise schema exists; no enterprise billing UI yet |

Growth/Business prices live in config and can change until validated. Plans differ by
**software features only** — never by fees.

## What plans can never gate

The following are unconditioned on every plan (and on no subscription at all):

- Basic order intake
- Payments
- Receiving orders
- QR / counter / waiter ordering
- Group orders
- Delivery
- KYC

Food commission is 0% on every plan; there is no commission, no individual service
fee, and no plan-based fee variation anywhere in the platform.

## Billing lifecycle

- **Monthly in advance.**
- **30-day trial** from subscription activation (`trial`) — Founding 30 participants are excluded from the trial (they already receive their own 30-day founding period).
- Failed renewal → `past_due` → **7-day grace** (`grace`) with new orders still
  allowed.
- **New orders disabled after grace** (`expired`): `subscriptions.orders_disabled`
  flags intake for *new* orders only.
- **Historical orders remain read-only** after cancellation — data is never held
  hostage.
- `cancel_at_period_end` supported; cancellation takes effect at period end.

## Organisation / franchise scaffolding

The schema ships now, the enterprise billing UI later:

- `organisations` → `brands` → `locations` → `restaurants` (1 restaurant per location,
  one public mini-website per location)
- `franchise_agreements` (area/master/single-store, commercial terms as text)
- Enterprise pricing is a sales conversation, not a fee-engine variant: the fee engine
  is plan-blind (0% commission always).

## Failure semantics

- `evaluateSubscriptionTimeline()` derives the effective state from
  `past_due` + `graceEndsAt`; it returns `newOrdersAllowed` (false only after grace)
  and `historyReadable` (always true).
- Renewal success re-activates within the same period; no fee re-computation happens
  on subscription events because fees are order-scoped.
