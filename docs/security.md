# Security Notes

## Threat-model fixes inherited from the source repos

| Source bug | Fix in munchmap |
|---|---|
| Mass-assignment on restaurant creation (client could set `verification.isLive`) | Client-facing create rules are null; services/api maps explicit fields only. `restaurants.status` additionally locked via `@request.body.status:isset = false` — verified live (owner self-activation returns 4xx). |
| Public endpoints returned full restaurant records (bank/KYC) | Bank/KYC/paystack data moved to separate superuser-only collections (`restaurant_payout_accounts`, `kyc_verifications`) with hidden fields; public responses use an explicit projection (`PublicRestaurantDto`). |
| Unknown menu items priced at R0 | Server-side menu resolution rejects unknown items (`unknown_menu_item`). |
| Negative quantities | Quantities must be integers 1–99; schema `min:1`; no parseInt coercion. |
| 15% commission incl. delivery fee | Commission locked at 0 by the fee engine; delivery routed by mode. |
| Webhook trusted `data.amount` for order totals | Server totals are authoritative; webhooks record fees/status only. |
| Unauthenticated analytics/debug endpoints | Removed; all analytics scoped + auth-gated. |
| Sort-key injection | Sorting uses whitelisted keys only. |
| JWT in localStorage / no revocation | Portal auth uses encrypted http-only cookies (12h) + PB token never exposed to the browser; MFA mandatory for restaurant accounts. |
| Google OAuth state unvalidated; token in URL | No social login at launch. |
| Credentials committed in `.env.example` | Placeholder values only; `.gitignore` blocks `.env*` except examples. |
| Worker write endpoints unauthenticated | Bearer token validation against PB `auth-refresh` (60s cache) or shared secret; restaurant-link ownership check. |
| Portal stale `members.` rules | Rules rewritten against `restaurant_members` and validated by live import. |

## Current protections

- **Schema rules as code** (`database/pocketbase/schema`): public read only for
  catalog collections (`cuisines`, `restaurant_cuisines`, `menu_categories`,
  `menu_items`, `template_links`); everything else member-scoped or superuser-only.
  A validator fails CI on sensitive fields behind public rules and on money fields
  that are not integer-cents.
- **Financial-record immutability**: orders/fee_ledger/payments have no client
  write rules; adjustments are append-only (`order_adjustments`).
- **Fees server-side only**; deterministic engine output enables tamper detection
  (re-derive and diff).
- **Auth**: mandatory TOTP MFA (AES-256-GCM-encrypted secrets), HMAC-signed
  single-use email tokens bound to account state, sliding-window rate limits,
  salted device/IP hashes (raw values never stored), unfamiliar-login emails,
  login-event audit trail.
- **Anti-abuse without blocking ordering**: keyed HMAC-SHA256 instrument
  fingerprints with rotatable key versions; decisions affect credit eligibility
  only; appeals recorded.
- **Worker**: signed webhooks (HMAC-SHA512 Paystack), authenticated link/QR writes,
  public redirect that leaks nothing about near-miss codes.
- **Secrets**: `.env` git-ignored; `.env.example` placeholders; separate keys for
  session (`SESSION_SECRET`), MFA encryption (`MFA_ENCRYPTION_KEY`), fingerprint HMAC
  (`HMAC_FINGERPRINT_KEY` + version). No live Paystack/Didit/Resend/Uber credentials
  anywhere in the repo.

## Known gaps / next hardening steps

1. The worker's in-memory token cache and the api's in-memory rate limits are
   single-instance only — move to a shared store (Redis) before horizontal scaling.
2. Webhook replay protection: Paystack events are idempotent by reference, but a
   formal event-log dedupe table is recommended.
3. Add CSP headers + SRI for the public apps at the host/proxy layer.
4. Penetration test + POPIA/PAIA legal review are launch gates (see BUILD_REPORT).
5. Automated dependency auditing (pnpm audit in CI) — recommended follow-up.
