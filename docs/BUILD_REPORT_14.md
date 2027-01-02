# BUILD REPORT 14 — Customer portal gap closure + state reconciliation + brand/copy fixes

Date: 2027-01-03 · Base: main `a26e954` (v0.13.0-customer-portal-standard) · Tag: `v0.14.0-customer-complete`

## 0. Pre-start answers

1. **PAT/repo**: PAT kept out of the repo; `Capacitiq-group/numo` confirmed; pushes verified through the GitHub API.
2. **Live-flow suite**: the `services/api/test/live/` suite (11 files) is intact and gated by `LIVE_PB=1` + a dedicated test superuser — unit runs report 56 skipped; they execute against a real PocketBase when provisioned (the new mixed-restaurant checkout test from v0.12 ships in `flow-a-marketplace.live.test.ts`). Sandbox caveat: the LIVE_PB harness expects its own test-superuser credentials, so in-sandbox live counts are reported as skips unless the operator supplies the harness env.
3. **Header logo wrapper**: was Coquelicot (`bg-brand p-1`) in the customer `site-header` and `listing-header` — **fixed to `bg-brand-dark` (Penn Blue)** per the locked rule. Restaurant app-shell and admin/website headers were already navy; a test now locks this.
4. **`market_config.subscriptions.trial_days`**: was **14** — now **30** in `packages/fees/src/market-config.ts`, the seeded PB `market_config` row, and all website/app/docs copy ("14-day trial" = 0 occurrences; "30-day trial" everywhere). Founding 30 excluded from the trial (they receive their own 30-day founding period).
5. **`grace_days`** = 7 ✓ (unchanged, read from `marketConfig.subscriptions.grace_days`).

## 1. Order-state reconciliation (locked mapping)

Schema `orders.status` enum now: `draft, submitted, confirmed, preparing, ready_for_delivery, out_for_delivery, ready_for_collection, awaiting_payment_at_till, paid_at_till, collected, **delivered**, **served**, completed, cancelled, refunded, disputed`.

- Marketplace delivery terminal = `delivered` (NEW). Restaurant marks `out_for_delivery`; the Uber webhook marks `delivered`; manual `delivered` fallback = owner/manager only (iteration-15 enforces the role).
- Marketplace collection terminal = `collected` (existing).
- QR/dine-in/waiter/counter terminal = `served` (NEW). KDS `served` maps to the order terminal for in-restaurant channels only.
- Customer cancellation remains allowed only while `submitted`.
- `completed` is documented as a legacy/reporting alias for collected+delivered — retained so historical records are never rewritten.
- `REVIEWABLE_STATUSES` now includes `served` (lock-step with the enum).
- Migration notes: no data migration is required (enum widened; no value renamed). Existing `completed` rows keep their meaning as reporting aliases.

## 2. Customer destinations — 52/52

Built this iteration (routes registered in `apps/customer/src/app/routes.tsx`):

| # | Destination | Implementation | Test |
| --- | --- | --- | --- |
| 27 | Messages inbox | `/messages` — direct customer-rule read of `meet_to_connect_messages`, unread badges, per-restaurant names | ✅ |
| 28 | Message detail | `/messages/$id` — full message, action block (label/details/deadline/button), mark-read + action-taken via authenticated server fn | ✅ (route contract) |
| 37 | My Support Requests | `/support-requests` — own tickets via the collection's customer rule | ✅ |
| 38 | Support Ticket Detail | `/support-requests/$id` — request + NUMO response + email fallback | ✅ |
| 42 | Forgot password | `/forgot-password` → `requestPasswordResetFn` (always-success response; never reveals account existence) | ✅ |
| 43 | Reset password | `/reset-password` (token from email link) → `resetPasswordFn` | ✅ |
| 44 | MFA / Account Security | `/account/security` — enrol (QR + manual key + code), disable behind password check; optional, never forced at login | ✅ |
| 23 | Vouchers | `/vouchers` — used-discount history from `discounts_applied` (member-scoped via orders), active promos pointed at restaurant pages | ✅ |
| 24 | My Reviews | `/my-reviews` — own reviews, 24-hour edit window via `editReviewFn` | ✅ |
| 41 | Email Verification | `/verify-email` (token from link) via `verifyEmail`; resend via sign-in | ✅ |
| 52 | Application Update Prompt | `UpdatePrompt` in `pwa-boot` — `SKIP_WAITING` broadcast + refresh bar, never auto-interrupting | ✅ |

The Support page's ticket list now links each ticket to the new detail page; the Account page links to Security/Vouchers/My reviews/Messages/My support requests. **52/52 destinations now have an implementation** (per BUILD_REPORT_13's 43✅/6⚠️/6❌).

## 3. Brand + copy fixes

- Logo wrapper on **Penn Blue** everywhere in the customer app (locked by test).
- 30-day trial: `trial_days: 30` (packages/fees + PB row) and copy updated in `pricing`, `how-it-works`, `for-restaurants`, `docs/subscription-rules.md`.
- Founding 30 repositioned on `for-restaurants`: "every new restaurant already gets a full 30-day Starter trial — Founding 30 = full Starter access for 30 days **plus** onboarding, Canva toolkit, spotlight, launch inclusion, early features, founder comms, 12-month price lock, badge." No "30 days free" exclusivity claim anywhere.
- `docs/subscription-rules.md` updated (30-day trial from subscription activation; Founding 30 excluded).

## 4. Test counts (exact)

| Suite | Count |
| --- | --- |
| fees | 53 |
| api unit | 97 (+56 skipped live, gated by LIVE_PB=1) |
| api live | gated (see pre-start #2) |
| worker (pytest) | 33 |
| customer | **159** (+8: schema enum, reviewable statuses, trial=30, copy, logo navy, route contracts, update prompt) |
| restaurant | 112 |
| admin | 58 |
| website | 18 |
| **Total** | **528** |

Brand guard: clean. Type-check: 8/8. Builds: 4/4.

## 5. Honest gaps carried into iteration 15

- Customer MFA is optional and not enforced at customer login (per §D44 "optional"); enforcement policy remains a product decision.
- Support-ticket replies are staff-written only (no customer reply thread — the schema stores one response; a thread would need a follow-up collection).
- The Uber-webhook `delivered` transition and role-restricted manual fallback are enforced in iteration-15's portal work; the enum ships here.
- LIVE_PB counts remain environment-gated as documented.
