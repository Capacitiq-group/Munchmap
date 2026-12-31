# MunchMap — Single-Restaurant Pilot Runbook

Day-one operation guide. Everything here is runnable; anything not yet verified
with real keys is marked ⚠️ UNVERIFIED.

## 1. Prerequisites

- Docker (or Node 22 + Python 3.12 + a PocketBase 0.29.3 binary for a bare-metal run)
- A `.env` file (copy `docs/.env.example`; NEVER commit it). Minimum for a
  **free pilot**: `POCKETBASE_URL`, `POCKETBASE_ADMIN_EMAIL`,
  `POCKETBASE_ADMIN_PASSWORD`, `SESSION_SECRET` (≥32 chars),
  `MFA_ENCRYPTION_KEY` (≥32 chars), `HMAC_FINGERPRINT_KEY`.
  Card payments need `PAYSTACK_SECRET_KEY` (sk_test_ for sandbox).
  Generate secrets: `openssl rand -base64 48`.

## 2. Start the stack

```bash
docker compose -f docker-compose.pilot.yml --env-file .env up -d
# bare metal alternative:
#   pocketbase serve --http=127.0.0.1:8090 --dir ./pb_data --hooksDir ./database/pocketbase/pb_hooks
#   pnpm --filter @munchmap/app-customer dev  (and restaurant/admin as needed)
#   cd services/worker && uvicorn app.main:app --port 8080
```

## 3. Bootstrap the pilot tenant

```bash
PILOT_ADMIN_EMAIL=admin@pilot.munchmap.local \
PILOT_ADMIN_PASSWORD='change-me-123' \
PILOT_OWNER_EMAIL=owner@pilot.munchmap.local \
PILOT_OWNER_PASSWORD='change-me-123' \
PB_URL=http://127.0.0.1:8090 \
node scripts/bootstrap-pilot.mjs
```

Creates the superuser, one active restaurant (collection-only, dine-in +
pay-at-till on), an owner account, a menu category with 3 priced items, and
Mon–Sun 09:00–17:00 hours. Idempotent — re-running keeps rows and reports
counts. Refuses to run against a production-looking host unless
`ALLOW_PILOT_BOOTSTRAP=1`.

## 4. Smoke check

```bash
PB_URL=http://127.0.0.1:8090 WORKER_URL=http://127.0.0.1:8080 APP_URL=http://127.0.0.1:3000 \
PILOT_ADMIN_EMAIL=... PILOT_ADMIN_PASSWORD=... \
node scripts/smoke-pilot.mjs
```

Expect: `SMOKE PASS`. Any FAIL means the stack is not up — fix before onboarding.

## 5. Day-one flow

1. **Restaurant onboarding**: log into the portal (`:3001`) as the owner —
   MFA setup is mandatory on first login (scan the QR with an authenticator
   app). The restaurant is already active (bootstrap); adjust menu, hours
   (the editor warns if unset — unconfigured = always open), profile, and
   publish the mini-website.
2. **First order (card)**: use the customer app (`:3000`), add items, checkout
   with a test card. Sandbox: Paystack hosted page → webhook marks paid. ⚠️
   UNVERIFIED until run with real `sk_test_` keys.
3. **Refund**: admin app → refunds queue → approve (Paystack refund; post-
   settlement refunds follow the clawback ladder). ⚠️ UNVERIFIED with real keys.
4. **Counter order**: portal → Counter → pick items → till_cash → order lands
   in KDS (no Paystack, no fee ledger).
5. **Group order (optional)**: customer app → Start a group order → share the
   link → participants join → submit → per-participant totals incl. R6 shares.

## 6. Payments in the pilot (decision recorded)

**The pilot restaurant is FREE** (documented waiver): no subscription billing,
no mock charges against real restaurants — `subscriptions` stays unused unless
you opt in. Renewals remain a launch gate. If you switch to paid, implement
the webhook-driven renewal path FIRST (BUILD_REPORT_4 launch gates).

## 7. Verification scripts (manual, real sandbox keys)

| Script | Proves | Status |
|---|---|---|
| `scripts/paystack-verify-fingerprint.mjs` | stable card authorization → stable HMAC fingerprint | ⚠️ UNVERIFIED |
| `scripts/paystack-verify-split.mjs` | R297 all-proportional split + actual fee | ⚠️ UNVERIFIED |
| `scripts/paystack-verify-webhook.mjs` | tampered amount → payment failed, order unpaid | ⚠️ UNVERIFIED |
| `scripts/uber-verify-quote.mjs` | live quote round-trip | ⚠️ UNVERIFIED |

Paste outputs into BUILD_REPORT_5 §sandbox when run. None of these may be
claimed as passed without real keys and pasted output.

## 8. Delivery in the pilot

Collection-only by default (bootstrap sets `collection_enabled`, no Uber).
Enable delivery ONLY after `scripts/uber-verify-quote.mjs` passes with sandbox
credentials AND the user approves.

## 9. Incidents & rollback

- **App/worker broken**: `docker compose -f docker-compose.pilot.yml restart app-customer worker` (or restart the process). PocketBase data is untouched.
- **PocketBase data problem**: take backups daily (`node scripts/backup-db.mjs` — writes `backups/pb_data-<stamp>.tar.gz`). Restore: stop PB → `BACKUP_FILE=backups/<file> node scripts/restore-db.mjs` → start PB → `node scripts/smoke-pilot.mjs`.
- **Env check before start**: `node scripts/validate-env.mjs` (exits nonzero with a clear message when required vars are missing; `PILOT_PROFILE=paid` also requires `PAYSTACK_SECRET_KEY`).
- **Logs**: all services log to stdout (JSON-friendly lines) — aggregate via the hosting provider (docker `json-file` driver / Coolify / Fly logs). No file logging.
- **Bad order/payment state**: never edit financial rows (PB hook blocks it);
  write `order_adjustments`/`refunds` via the admin app.
- **Contacts**: fill in the pilot's on-call contact here before day one: `[TODO]`.

## 10. Backups

PocketBase admin → Settings → Backups (or copy `pb_data/` while stopped).
Take a backup BEFORE bootstrap and daily during the pilot.

## 11. Known limitations during the pilot

- Reviews are aggregate-only until the first completed order; one review per order.
- Voucher redemption is whole-order (item-level eligibility deferred).
- Promotion types: percentage / fixed whole-order only (BOGO/free-item disabled).
- Hours: unconfigured = always open (editor warns loudly).
- No push notifications, no SMS, no EFT, no Apple/Google Pay.
