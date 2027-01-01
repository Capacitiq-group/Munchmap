> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

> Historical build report — pre-rename (MunchMap). Current brand: NUMO.

# MunchMap Build Report — Iteration 6 (full screens, routing, 4 templates)

**Date:** 2026-12-31 · **Base:** `v0.5.0-iteration5` · **Tag:** `v0.6.0-iteration6`

---

## Pre-start answers

1. **PAT** — ✅ zero occurrences in history/tree/config (scanned at start and
   before push).
2. **Preset renderers (honest)** — the public restaurant page rendered **ONE
   shared layout**: zero code paths read `layout_preset` (verified by grep),
   and the editor preview was also a single-layout section renderer. The
   preset id was stored and displayed as a label only. **This iteration
   delivers all four rendered layouts** (§2) on the public SSR page, with the
   editor preview brought to the same contract by the restaurant-agent.
3. **Screens status at start** — complete: special-hours management (restaurant
   editor), allergen display (chips), reviews list/report. Scaffold-only:
   reviews edit UI, allergen discovery filter, table-session creation,
   admin manual KYC override, admin manual subscription management, in-app
   support form. All addressed this iteration (status below).

---

## The four templates (§2) — all four render distinct layouts end-to-end

The public SSR page now fetches the `restaurant_profiles` design slice
(`layout_preset`, canonical `section_order`, `brand_tokens`, `typography_preset`,
`ai_disclosure`) and renders the SELECTED preset (default editorial when absent).
All four are in `apps/customer/src/components/presets.tsx` (~1,400 lines) with a
shared `PresetContext`; the contract lives in `src/lib/preset-contract.ts`
(canonical section order per preset from `SECTION_ORDER_BY_PRESET`, hex-only
tokens, HTML-stripped story). What actually differs:

| Preset | Visual signature | Notes |
|---|---|---|
| **Editorial** | asymmetric photo-collage hero (cover + gallery), lime `#FF4000` chips/underlines, serif display, cuisine filter chips at top, hearts on menu rows, "Local Favourites" tagline strip | destination-restaurant feel |
| **Menu-first** | cream `#F5F5F0` page, hero photo with an OVERLAPPING review-quote card (real top review or rating summary — never fabricated), CTAs prominent up top, collapsible categories, thumbnail dish rows | takeaway/delivery feel |
| **Gallery** | dense ≤10-photo grid (5×2 desktop / 2-col mobile) filling the top; name + quick actions BELOW; then menu | café/bakery feel |
| **Contemporary** | full-bleed dark `#0A1045` hero with big serif brand-statement overlay, one-large-two-stacked images, high-contrast buttons, bold card menu | fast-casual feel |

Shared across all four (same semantics, SEO unchanged): `data-section` hooks for
hero/story/featured_dishes/menu_categories/gallery/promotions/reviews/
hours_location/contact_socials + the four CTAs; report buttons on profile
header, image lightbox and menu item detail; per-review report; AI badge;
adaptive CTAs from the live toggles; grey "Closed" state with disabled CTAs;
live hours incl. today's special-hours message; allergen chips; promotions
strip; hidden/removed media excluded; JSON-LD/canonical/noindex unchanged.

**Editor preview parity**: the restaurant app's `WebsitePreview` now renders
per-preset layouts matching the same contract (its own implementation, visually
aligned; the contract is documented in the customer app's
`preset-contract.ts`). Render-tested per preset (root class, semantic sections,
quote card, collage, dark hero, grid, closed state).

## Per-app per-screen status

### Customer (137 tests)
- **Implemented**: 4 preset templates (above); reviews edit UI (24h boundary,
  disabled state after); allergen exclusion filter (discover + search,
  server-side, perf note in code); special-hours banner (all presets +
  checkout); support form + my-requests (support_tickets); notification
  preferences (defaults at registration: order updates ON, promotions OFF);
  address CRUD with default invariant + checkout prefill; card-vaulting
  honesty message; cart restore toast; empty states on favourites/orders/
  credits/discover/search/support; 404; returnTo redirect (sanitized);
  session-expired notice; skeletons; RouteError boundaries.
- **Scaffold/notes**: allergen filter is in-memory server-side (move to a PB
  filter when the catalogue grows); group-order start uses the generic
  returnTo helper; preset section SEQUENCE is canonical per preset (editor
  omissions honoured, order fixed).

### Restaurant (105 tests)
- **Implemented**: table-session flow end-to-end (create/edit tables, open/
  close sessions, QR target URLs, participants + orders-with-items view);
  special-hours "today" dashboard strip; billing pilot-waiver banner +
  owner-visible manual-renewal button returning `admin_only`; reviews
  read-only + report; staff management (invite/role/revoke with
  last-active-owner guard); order search/filter; printable receipt
  (@media print); promotions editor (thin, honest: percent/fixed only,
  per_customer_limit recorded-not-enforced, BOGO "coming later"); per-preset
  editor preview; 404/returnTo/session-expiry/skeletons.
- **Scaffold/notes**: QR IMAGE deferred (URL text + link shown; `MUNCHMAP_CUSTOMER_URL`
  env for absolute URLs); invite emails deferred (Resend-ready; invitees get
  an unknown password and claim via reset); manual renewal is surface-only.

### Admin (48 tests)
- **Implemented**: manual KYC override (audited + "temporary until Didit" banner);
  manual subscription management (pilot waiver/ mark paid/ extend trial/
  force renew — all audited; waiver is audit-derived, no rows); special-hours
  admin override; user management (search, activity summary, suspend/reinstate
  **audit-only** — the users schema has no suspended field, so enforcement is
  deferred and the UI says so); tabbed restaurant detail (profile/KYC/hours
  with edit/menu/subscription/orders/chargebacks/reports/audit); disputes
  workflow; support ticket queue (respond via Resend when configured, honest
  skip otherwise; close); returnTo/session-expiry/404/skeletons/empty states.
- **Scaffold/notes**: chargeback decisions are recorded on the chargebacks row
  (the audit-log action enum covers the 7 override actions only); KYC override
  creates the KYC row with trader_type=sole_trader when absent.

## Routing audit results

- 404 pages: all three apps (friendly, back-to-home/dashboard).
- returnTo: login redirects back to the original gated route in all three apps
  (same-app paths only — open-redirect guard in the restaurant + customer apps).
- Session expiry: 401/authRefresh failures map to a typed error → login with an
  "expired" notice (customer: `SessionExpiredError`; admin: notice banner;
  restaurant: mapped message).
- Deep links: /restaurants/{slug} + /restaurant/{slug} + /discover/{collection}
  + /food/{cuisine}/{area} resolve or 404 gracefully; /app/* gated.
- Password reset / email verification / MFA enroll-verify / unfamiliar-login:
  carried from iterations 1–5 (portal auth service live-tested); the customer
  password-reset link was verified in the iteration-4 smoke run. MFA recovery:
  admin-side reset is possible (superuser MFA row delete) — a dedicated UI is
  deferred and listed as a gap.

*(filled after agents report)*

## Exact test counts

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** |
| API live flows | **35 passed** |
| Worker | **33 passed** |
| Customer app | **137 passed** (58 new incl. per-preset render tests) |
| Restaurant app | **105 passed** (49 new) |
| Admin app | **48 passed** (22 new) |
| Type-check | **7/7 packages green** |
| Builds | **3/3 apps pass** (client + SSR) |
| Schema | **57 collections validated** |

**Total: 554 tests passing** (was 369; +185).

## Remaining gaps

1. User suspension is audit-only (no users field) — enforcement deferred.
2. MFA recovery UI deferred (admin can clear the enrolment via superuser).
3. QR table codes render URLs as text/links — QR image generation deferred.
4. Staff invite emails deferred (Resend-ready).
5. Voucher item-level eligibility + promotion per-customer enforcement deferred
   (UI discloses).
6. Allergen discovery filter is in-memory (index/denormalization when scale demands).
7. Preset section sequence is canonical per preset (editor reorder honours the
   set, not the exact saved order — bounded-reorder semantics).
8. Live end-to-end browser run of the four presets against seeded data is
   recommended before pilot (render tests cover structure, not pixels).
9. Sandbox scripts remain ⚠️ UNVERIFIED (iteration-5 table still applies).
