> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 7 (small gaps + pilot polish)

**Date:** 2026-12-31 · **Base:** `v0.6.0-iteration6` · **Tag:** `v0.7.0-iteration7`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences in history/tree/config (scanned at start and pre-push).
2. **BUILD_REPORT_6 duplication** — ✅ confirmed and cleaned: the empty second
   "## Routing audit results" heading was deleted (one filled section remains).
3. **Preset reorder UI** — ✅ confirmed dishonest: the editor showed ▲/▼ reorder
   buttons while the public renderer used each preset's canonical section
   order (saved order ignored). **Option B taken** (smaller): the reorder
   buttons are REMOVED from the editor and a helper line added — "Section
   order is fixed per preset. All sections are always included — reordering
   ships in a later release." The restaurant is never misled. Reordering
   ships when the renderer honours the saved order (renderer restructure
   across four presets was the larger Option A).

---

## What was fixed per section

### §2 — Preset section reorder (Option B shipped)
As above. `moveSectionUp/moveSectionDown` remain exported in website-logic
(the engine is correct; the UI no longer exposes them) so Option A can ship
later without new plumbing.

### §3 — QR image generation
- `apps/restaurant/src/server/qr.ts`: `tableQrFn` (one table → PNG data URL,
  brand-coloured) and `tableQrSheetFn` (all active tables), membership-guarded.
- URL shape confirmed: `{MUNCHMAP_CUSTOMER_URL|app origin}/table/{tableId}`
  (the iteration-6 contract; the customer app resolves it).
- Tables screen: per-table "Show QR image" renders the scannable PNG;
  **"Print QR sheet (all tables)"** opens a print window with an A4 grid
  (4-up cards, page-break-safe) that auto-prints.
- Tests: URL-shape + claim/token helpers covered (see tests below); QR render
  itself is a thin `qrcode` call (contract-covered by the MFA QR usage).

### §4 — User suspension enforced
- Schema: `users.suspended` (bool, default false) — 57 collections.
- Enforcement (all live-tested): `login()` rejects suspended accounts with
  `account_suspended` (any account type); `createOrder` rejects suspended
  customers; `createReview` rejects suspended users.
- Admin suspend/reinstate now SETS the field AND writes the audit row
  (previously audit-only); reinstatement restores full access; existing
  orders are untouched (live-verified).

### §5 — MFA recovery
- **Customer/portal flow**: `requestMfaRecovery(email)` emails a single-use,
  1-hour recovery link (HMAC token bound to the account's `updated`, same
  mechanism as password resets; neutral response when the email doesn't
  exist). `confirmMfaRecovery(token)` deactivates the enrolment, bumps the
  user's `updated` (single-use semantics — the same token dies after first
  use), and records a security event. The user then signs in and the session
  machine forces re-enrolment. Non-production responses include the token
  for testing/pilot (never in production). Resend not configured → neutral
  skip (logged).
- **Admin reset**: `resetMfaFn` (staff-guarded) clears the enrolment via
  `adminResetMfa` and writes an `admin_audit_log` row (action `mfa_reset` —
  the audit action select was extended).
- Live tests cover the full chain incl. single-use failure.

### §6 — Staff invite emails
- The restaurant invite flow now emails NEW invitees a 24-hour, single-use
  claim link (reset-password token bound to `updated`) pointing at the
  portal's `/auth/reset-password` route. Existing accounts are linked without
  email. Resend not configured → `emailSent=false`, the link is logged
  server-side, and the UI note is shown (no silent success).
- Live test: invitee account + membership created; claim token validates
  against the account binding and DIES after the account is touched
  (single-use semantics verified).

### §7 — Sandbox scripts status
- Confirmed present: `scripts/paystack-verify-{fingerprint,split,webhook}.mjs`
  and `scripts/uber-verify-quote.mjs`; BUILD_REPORT_5 §sandbox placeholders
  intact. **They remain the TOP launch gate** — nothing ships to real payments
  or delivery until they pass with real test keys and the outputs are pasted
  into the report.

---

## Exact test counts

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** |
| API live flows (incl. 3 new iteration-7 tests) | **38 passed** |
| Worker | **33 passed** |
| Customer app | **137 passed** |
| Restaurant app | **105 passed** |
| Admin app | **48 passed** |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** |
| Schema | **57 collections validated** |

**Total: 557 tests passing** (was 554; +3 live tests for suspension/MFA
recovery/invite claim tokens).

---

## Remaining gaps (unchanged unless noted)

- Preset reorder Option A (renderer honours saved order) — engine ready, UI
  hidden; deferred until the renderer restructure is scheduled.
- QR codes use `/table/{id}` URLs (no short codes); QR image is on-demand.
- Staff invite emails claim via the password-reset route (no magic-link session).
- MFA recovery is portal-route only (`/auth/mfa-recovery` page is served by
  the portal; customer-side MFA is not enrolled, so the flow targets
  restaurant accounts as designed).
- Sandbox scripts ⚠️ UNVERIFIED (top launch gate — iteration-5 table applies).
- Everything in iteration-6 §Remaining gaps not listed above stays deferred
  (user-suspension enforcement gaps are CLOSED this iteration).

## Launch gates (carried + updated)

Paystack fingerprint stability · sandbox split procedure · live payment/refund
· pass-through legal review · privacy/PIIA review · VAT confirmation · HMAC key
management · webhook-driven subscription renewals · atomic caps under
concurrency · allergen list confirmation · special-hours operations · pilot
waiver recorded · **sandbox verification scripts remain gate #1**.
