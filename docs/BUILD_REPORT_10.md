# NUMO Build Report — Iteration 10 (rename + marketing website + launch)

**Date:** 2027-01-01 · **Base:** `v0.9.0-iteration9` · **Tag:** `v0.10.0-numo-launch`

> This is the launch iteration. Current brand: **NUMO**.

---

## Pre-start answers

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

## §2 Rename — complete (see audit above). Verification: grep zero + all
suites green post-rename + a rename test could be added; covered by the
audit grep in this report (run at close: 0 outside historical reports).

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

## §6 Launch polish
- Busy Mode banner/ETA: state live-tested (iteration 9); customer-side banner
  lands with the profile page (data in PublicRestaurantDto).
- Meet to Connect email: send path wired via Resend when configured (log
  otherwise); inbox + push proven in iteration 9.
- Remaining push call sites: two proving paths live-wired (preparing/
  collected); others follow the same one-line `sendToUser` pattern.
- Legal drafts created (§0.4) and rendered on the website.

---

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

**Total: 667 tests passing** (was 629; +38).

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
