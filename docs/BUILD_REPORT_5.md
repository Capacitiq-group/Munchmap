> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 5 (pilot readiness)

**Date:** 2026-12-31 · **Base:** `v0.4.0-iteration4` · **Tag:** `v0.5.0-iteration5`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences of the token in git history, working tree, and
   git config (re-scanned at the start and before the push this iteration).
2. **Reviews ownership** — an individual marketplace customer DOES have a
   tested path: the iteration-4 Gap 2 live test covers exactly this (order
   with `champion_user = customer1` → review created; another user →
   `not_order_owner`; undelivered order → `order_not_complete`; duplicate →
   `already_reviewed`). The reviews-service ownership check is champion OR
   order-participant, so group orders are covered by the same rule.
   **Group-order review rule (documented choice)**: ONE review per order
   (unique index on `reviews.order`), writable by the champion OR any
   participant — the simpler rule, kept. Docs updated in this report and
   pricing-fees notes.
3. **BOGO / free-item promotions** — they were never implemented and cannot be
   created: the schema locks `promotions.discount_type` to
   `percentage | fixed`. This iteration adds a schema-validator assertion so
   that stays structural (creating a BOGO type now fails CI). Pilot-supported
   types: **percent-off and fixed-off whole-order promotions**, documented in
   docs/pricing-fees.md.
4. **Hours default** — kept (`unconfigured = open` for pilot), now SURFACED:
   the restaurant website editor shows a loud amber warning banner when no
   `operating_hours` rows exist, and the bootstrap script configures Mon–Sun
   09:00–17:00 so a fresh pilot never hits the default by accident.

---

## What changed

### Deployment artifacts
- `deploy/pocketbase.Dockerfile` — PocketBase 0.29.3 + immutability hooks + JS migrations baked in (data volume external).
- `deploy/apps.Dockerfile` — one shared build for the three TanStack Start apps (`--build-arg APP=customer|restaurant|admin`), pnpm `--frozen-lockfile` inside the image.
- `deploy/worker.Dockerfile` — FastAPI worker.
- `docker-compose.pilot.yml` — PB + 3 apps + worker, env via `.env` (not committed), named volume for `pb_data`.
- No Dockerfiles bake secrets; the superuser is created by the bootstrap script, not the image.

### Pilot bootstrap
- `scripts/bootstrap-pilot.mjs` — creates superuser (first-bootstrap endpoint; falls back to login), one org/brand/location, an active collection-only restaurant, owner account + membership, a category + 3 priced items, Mon–Sun 09:00–17:00 hours, SEO profile. Prints one-time credentials (references the env values, never echoes passwords). **Production guard**: refuses production-looking hosts unless `ALLOW_PILOT_BOOTSTRAP=1`. Idempotency rules live-tested (see tests below); the hours loop treats validation failures as skips and verifies the 7-row state afterwards.

### Sandbox verification scripts (manual; all fail loudly without keys; nothing auto-passes)
- `scripts/paystack-verify-fingerprint.mjs` — two checkout pages for the same test card; fingerprint comparison runs only once the authorizations are provided; PASS requires stable HMAC.
- `scripts/paystack-verify-split.mjs` — R297 split (R285 subaccount, R12 main) with `bearer_type: all-proportional`; verifies amount + records the ACTUAL fee; two-phase (pay, then re-run with the reference).
- `scripts/paystack-verify-webhook.mjs` — correctly-SIGNED payload with a tampered amount; PASS = payments row `failed` + order `unpaid` (checked manually in PB; the endpoint itself must 200).
- `scripts/uber-verify-quote.mjs` — one live sandbox quote; prints the full quote shape.
- **None of these have been run with real keys in this build — all four are ⚠️ UNVERIFIED** (placeholders in the table below).

### Health, smoke, runbook
- Customer app serves `/health` (JSON) from the SSR server entry.
- `scripts/smoke-pilot.mjs` — PB reachable, admin login (optional env creds), 18 key collections present, worker `/health`, app SSR `/health`; exits non-zero on failure.
- `docs/PILOT_RUNBOOK.md` — env, compose up, bootstrap, smoke, day-one flow (onboarding/MFA → first card order → refund → counter order → group order), payments decision, delivery policy, incidents/rollback, backups, known limitations.

### Subscription billing decision (§6)
**Pilot = free** (documented waiver in PILOT_RUNBOOK §6): no subscription rows are created for the pilot restaurant and nothing mock-bills it. Webhook-driven renewals remain a launch gate for the paid launch. (Reversible decision — flipping to paid requires the renewal webhooks first.)

### Hours default (pre-start #4)
Warning banner implemented (see pre-start #4). No behavioral change to the open/closed engine.

---

## Sandbox results (⚠️ ALL UNVERIFIED — placeholders until run with real keys)

| Script | Result | Output |
|---|---|---|
| paystack-verify-fingerprint | ⚠️ NOT RUN (no sk_test_ keys in build) | paste here |
| paystack-verify-split | ⚠️ NOT RUN | paste here |
| paystack-verify-webhook | ⚠️ NOT RUN | paste here |
| uber-verify-quote | ⚠️ NOT RUN | paste here |

## Exact test counts and output

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit (incl. client contract tests) | **91 passed** |
| API live flows (real PB + hooks, incl. bootstrap idempotency) | **35 passed** |
| Worker | **33 passed** |
| Customer app | **79 passed** |
| Restaurant app | **56 passed** |
| Admin app | **26 passed** |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** |
| Schema validate | **54 collections OK** |

**Total: 369 tests passing** (was 366; +3 bootstrap idempotency live tests).

## Pilot-ready vs still blocked

**Pilot-ready (verified in this build):** stack artifacts + compose; bootstrap (idempotency live-tested); smoke script; app `/health`; hours warning; review ownership rules (live-tested); promotion-type lock (schema-validated); collection-only ordering incl. counter/till flow; group orders; refunds path (domain-tested); admin moderation; SSR public pages + SEO.

**Still blocked / not pilot-ready until verified:**
1. Card payments end-to-end (needs real `sk_test_` + the three Paystack scripts pasted).
2. Delivery (needs Uber sandbox quote round-trip + user approval; collection-only pilot is ready now).
3. Subscription billing (pilot is free by decision; renewals are a launch gate).
4. Card vaulting (mock marker only) — "saved card" is display-only.
5. Voucher item-level eligibility; promotion per-customer limits (vouchers only).
6. All sandbox scripts UNVERIFIED (§sandbox table).

## Launch gates (carried + updated)

Paystack fingerprint stability · sandbox split procedure · live payment/refund
· pass-through legal review · privacy/PIIA review · VAT confirmation · HMAC key
management · **webhook-driven subscription renewals** (waived for the free
pilot) · **atomic caps under concurrency** · allergen list confirmation ·
special-hours operations · **pilot waiver decision is RECORDED (free)**.

## Non-negotiables honoured
No new product breadth; no wallets/commission/service-fee/cash-delivery/
reservations/SMS/social login; no secrets committed; scripts refuse live keys.
