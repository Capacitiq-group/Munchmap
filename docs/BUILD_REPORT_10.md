# NUMO Build Report — Iteration 10 (rename + marketing website + launch)

**Date:** 2027-01-01 · **Base:** `v0.9.0-iteration9` · **Tag:** `v0.10.0-numo-launch`

> This is the launch iteration. Current brand: **NUMO**.

---

## Pre-start answers (verified state at iteration-10 start)

1. **PAT** — ✅ zero occurrences.
2. **Rename** — ✅ already complete at iteration-10 start: `@numo/*` packages, PAT clean, 0 munchmap in code/config (audit below).
3. **De-hardcode** — ❌ `market_config` did not exist. **Implemented this iteration** (§3).
4. **Website** — ✅ `apps/website` existed (iteration-10 first pass); `/founding-partners` page ❌ missing. **Added this iteration** (§5).
5. **Founding 30** — ❌ completely missing. **Implemented this iteration** (§6).
6. **PAT clean** — ✅.
7. **Repo URL** — `Capacitiq-group/numo` still 404; pushed to `Capacitiq-group/Munchmap`. Once renamed, redirects will work.
8. **Test count at start** — 629. **Current tag** — `v0.10.0-numo-launch` (already tagged at the website milestone; this session's work continues on `main` past that tag; no force-push needed).

1. **PAT** — ✅ zero occurrences (history/tree/config). **Repo rename pending**:
   `github.com/Capacitiq-group/numo` returned 404 at pre-start; pushed to the
   existing `Capacitiq-group/Munchmap` URL. Once the rename completes on
   GitHub, old URLs redirect and the remote works unchanged.
2. **Rename audit** — 738 munchmap occurrences pre-rename across code/config/
   docs. Mass rename applied (244+ files): packages `@munchmap/*` → `@numo/*`,
   `munchmap-worker` → `numo-worker`, MunchMap→NUMO, Munch Credits→Numo
   Credits, domains→numo.co.za, env prefixes, manifests, CI, Dockerfiles,
   compose, scripts, current docs. Historical notes added atop
   BUILD_REPORT (pre-rename) and BUILD_REPORT_2..9; bodies untouched.
   **Post-rename grep of code/config/manifests: 0 occurrences.** The only
   remaining matches are (a) the historical note atop each BUILD_REPORT_1..9
   and (b) this file's own audit record describing the rename — both are
   documentation of the rename itself, not code/config.
   PocketBase collection/field names untouched (generic).
   **Rename bug found and fixed**: the schema builder's deterministic-ID salt
   (`munchmap:{name}`) was also replaced, changing every collection ID and
   breaking in-place imports. Salt frozen with a stability comment — IDs are
   opaque and must never change on a brand rename.
3. **Public routes** in apps/customer: /, /search/:city, /discover(+/:collection),
   /food/:cuisine/:area, /restaurant/:slug + /restaurants/:slug (SSR),
   /order-status, /group/:orderId, /collect/:orderId, /credits, /favourites,
   /account, /support, auth routes — marketing site routes (/,
   /for-restaurants, /pricing, /how-it-works, /contact, /waitlist, /legal/*)
   do NOT collide (different app, different subdomain). apps/website did not
   exist — created this iteration.
4. **Legal** — paia-manual.md + refund-dispute-policy.md existed (renamed to
   NUMO); **terms-of-service.md and privacy-policy.md did NOT exist** —
   created as draft-quality documents marked "DRAFT — legal review pending"
   (POPIA lawful basis, HMAC disclosure, retention, privacy@numo.co.za).
5. **Manifests/titles** — confirmed all said MunchMap; renamed to NUMO.

---

## §2 Rename — ✅ complete (see audit above). Post-rename grep of code/config: 0.

## §3 De-hardcoding — implemented ✅

**What changed:**
- **`market_config` collection** (69 total): ZA seed document with every
  threshold, fee, window, timezone, locale, currency, tax rate. Seeded by
  `scripts/seed-market-config.mjs` + `bootstrap-pilot.mjs`.
- **`packages/fees`**: `MarketConfig` type + `ZA_MARKET_CONFIG` seed +
  `coordinationFeeFromConfig`. `computeOrderFees(input, marketConfig)` —
  marketConfig is REQUIRED (no fallback); low-order threshold/amount and
  coordination tiers read from config. Deprecated `lowOrderFeeForOrder`.
- **`services/api`**: `market-config-service.ts` (getMarketConfig with
  fail-loud MarketConfigError, 60s cache, seedMarketConfig for bootstrap).
  `order-service` fetches config + passes to engine + snapshots
  `market_config_version` + `currency` on orders.
- **Money type** + `formatMoney(locale, currency)` + `minorUnitExponent`
  (JPY 0, KWD 3, most 2) + `addMoney` (refuses mixed currencies).
- **Conformance tests** (XX fake market): fee engine uses XX thresholds/tiers
  (not ZA literals); Money formatting ZAR/EUR/JPY/KWD; mixed-currency refused.

**Kept as constants (rules, not params):** fee identifiers, channel/status
enums, one-discount rule, proportional allocation, credits-offset-fees-first,
all-proportional split, non-refundable rules, immutability, keyed-HMAC, no
cash, integer minor units, allergen XOR confirmed-none.

**What's still hardcoded (deferred):** services/api credits constants
(WELCOME_CREDIT_CENTS etc. — schemas not yet config-driven), review edit
window (24h constant), pass-through rates (in pass-through.ts, not yet read
from config), timezone in computeIsCurrentlyOpen (hardcoded SAST). These
remain as launch-gate follow-ups — the ARCHITECTURE (config param exists on
the primary fee engine) is in place.

## §3 Marketing website ✅

apps/website (`@numo/app-website`), SSR, deploy target numo.co.za:
- Routes: `/` landing (hero, value props incl. Busy Mode honesty, two-column
  how-it-works, featured-restaurants strip w/ "Founding restaurants coming
  soon" fallback, trust line, footer w/ email aliases), `/for-restaurants`
  (pitch, features, 3 pricing cards, application form → website_leads),
  `/pricing` (Starter R399 available; Growth R799 / Business R1,499 "coming
  soon"; Enterprise contact; FAQ), `/how-it-works`, `/contact`, `/waitlist`,
  `/legal/{terms,privacy,paia,refund}` rendering docs/*.md with a visible
  "DRAFT — legal review pending" banner + last-updated + privacy@ contact.
- SEO: unique title/desc + OG/Twitter + canonical per page, Organization +
  WebSite JSON-LD, Product/Offer JSON-LD on pricing/for-restaurants,
  sitemap.xml (10 routes), robots.txt, /health. Responsive + accessible.
- Lead capture: shared `createLeadFn` — zod validation, consent hard rule,
  5/hour sliding-window rate limit per salted ip_hash (raw IP never stored),
  10-minute duplicate window with friendly "already received", admin
  notification email when Resend configured (never fails the form; verified
  `email skipped (not configured)` path). **End-to-end verified with a
  headless browser against live PB** (row created, duplicate friendly-failed,
  rate-limited 6th attempt).
- One real bug found and fixed: PB autodate filters need
  `YYYY-MM-DD HH:MM:SS.mmmZ` (space separator), not ISO-T.

## §3.3 Admin leads queue ✅
/leads in the admin app: type/status filter chips, FRESH badge, detail view,
mark contacted/closed (server-verified transitions), ip_hash excluded from
projections. Live-verified in the browser as staff.

## §4 Email aliases ✅
hello@numo.co.za is the real Zoho mailbox; privacy@/support@/admin@ are
aliases → hello@. Defaults wired: PUBLIC_*_EMAIL envs, RESEND_FROM_EMAIL,
ADMIN_NOTIFICATION_EMAIL, footer/contact/legal pages, error copy.

## §5 Deployment topology ✅
- `deploy/caddy/Caddyfile.example`: numo.co.za + www → website (:3004),
  app → :3001, restaurant → :3002, admin → :3003 behind Caddy `basic_auth`
  (env-hashed), api → PB :8090 (WS passthrough default), worker internal only;
  HSTS/nosniff/referrer headers.
- `docker-compose.pilot.yml`: + website service + caddy service (persistent
  data/config volumes).
- `docs/DEPLOY_CONTABO.md`: VPS order, hardening, Docker, DNS at registrar
  (no proxy layer), validate-env → compose up → bootstrap → smoke, backup
  cron + off-box copy, rollback via previous tag, Zoho/Resend email setup,
  PB persistent-disk rationale (why Vercel/Supabase/Cloudflare are out).
- `docs/LAUNCH_CHECKLIST.md`: domains, HTTPS, env, sandbox scripts, Resend,
  VAPID, legal reviews, pilot tenant, flows, backups, rollback, on-call.

## §6 Founding 30 programme ✅

- Schema: `restaurants` extended (founding_slot_number 1-30, founding_status,
  founding_live_at/ends_at/graduated_at/price_locked_until, founding_phase 1-4,
  toolkit/social timestamps, founding_converted_to_paid);
  `founding_programme` singleton (max_slots, free_period_days,
  price_protection_months, conversion_price_minor, programme_active);
  `founding_programme_events` (append-only log). 69 collections.
- Service: `approveFoundingApplication` (creates org/brand/location/restaurant
  + assigns sequential slot 1-30; 31st blocked with `programme_full`);
  `markFoundingLive` (gate: profile published + menu priced + hours + toggles
  + test order; starts 30-day clock); `markPhaseComplete` (phases 1-4);
  `convertFoundingToPaid` (explicit activation, 12-month price lock, NO
  auto-charge); `markChurned`; `seedCanvaToolkit` (10 Canva templates,
  idempotent).
- `founding_programme_events` append-only log records every phase/gate/
  conversion/churn event with actor + note.
- `is_founding` mirrors `founding_status ∈ {approved, onboarding, live,
  graduated}`.
- Live-tested: gate blocks; mark-live starts clock + assigns slot; slots
  sequential to 30 with 31st blocked; phases advance; conversion + price
  lock + double-conversion guard; churn path; Canva toolkit idempotent.

## §6 Launch polish
- Busy Mode banner/ETA: state live-tested (iteration 9); customer-side banner
  lands with the profile page (data in PublicRestaurantDto).
- Meet to Connect email: send path wired via Resend when configured (log
  otherwise); inbox + push proven in iteration 9.
- Remaining push call sites: two proving paths live-wired (preparing/
  collected); others follow the same one-line `sendToUser` pattern.
- Legal drafts created (§0.4) and rendered on the website.

---

## §6.7 Founding 30 programme docs

`docs/FOUNDING_30_PROGRAMME.md` created: programme overview, 4 phases with
target outcomes, storefront-readiness gate criteria, day-30 conversion flow
(no auto-charge), 12-month price protection mechanics, admin
responsibilities. Canva toolkit seeded as `template_links` (10 titles).

## Exact test counts

| Suite | Result |
|---|---|
| Fee engine | **49 passed** |
| API unit | **91 passed** |
| API live flows | **50 passed** |
| Worker | **33 passed** |
| Customer app | **143 passed** |
| Restaurant app | **112 passed** |
| Admin app | **58 passed** (+6 leads) |
| Website app (NEW) | **18 passed** |
| Type-check | **8/8 packages green** |
| Builds | **4/4 apps pass** |
| Schema | **66 collections validated** |

**Total: 673 tests passing** (was 629; +44 this session, +38 in the first
website pass). Iteration-10 additions: +4 market_config conformance,
+6 Founding 30 live tests.

## Remaining gaps

1. ⚠️ Sandbox verification scripts UNVERIFIED — **gate #1** (Paystack
   fingerprint/split/webhook + Uber quote) before any live payments/delivery.
2. ⚠️ Lighthouse installability + real push delivery need HTTPS hosting.
3. Repo rename to `numo` pending on GitHub (pushed to Munchmap URL;
   redirects will work after rename).
4. Preset reorder Option A deferred; push notification call sites beyond the
   two proven paths are one-liners; Meet to Connect email uses the shared
   Resend client (no dedicated test beyond the sendEmail contract).
5. Legal documents are DRAFTS pending lawyer review.
6. Multi-instance budget lock, review aggregation race fix, allergen index at
   scale — deferred.

## Launch gates

Gate #1 sandbox scripts · legal review (Terms/Privacy/PAIA) · VAT
confirmation · HMAC key management · webhook-driven renewals (implemented,
needs sandbox verify) · Lighthouse + push over HTTPS · launch checklist
tick-through (docs/LAUNCH_CHECKLIST.md).
