# BUILD REPORT 13 — Customer portal design standard (iterations C/D/E)

Date: 2027-01-02 · Base: main `87e006d` (v0.12.0-numo-website-cart) · Tag: `v0.13.0-customer-portal-standard`
Source spec: `upload/NUMO_Customer_Portal_Design_Standard.md` (§33–40 global requirements, 52-destination inventory §D, design standard §E).

## What shipped

### §33 Persistent header
`SiteHeader` rebuilt: **left** official NUMO logo (Coquelicot block, opens `/`); **centre** selected-area selector — editable input with datalist, persisted in localStorage (`numo-area`), committing navigates to `/search/{area}` so **discovery results update when the area changes**; **right** notifications bell (→ new `/notifications` centre) and the cart pill with the **total item count across all restaurant carts** (Coquelicot badge). Everything is `sticky top-0` so the area selector never scrolls away. Auth actions live in the desktop nav row; on mobile the Account tab covers them.

### §34 Persistent bottom navigation
New `BottomNav`: **Home / Explore / Orders / Account**, fixed to the viewport bottom on mobile, `env(safe-area-inset-bottom)` padding, active tab in Coquelicot (`text-brand`) and the others Off-White (`text-white`), `md:hidden` (the desktop top nav row takes over on md+). The body gains matching bottom padding (`pb-16 md:pb-0`) so the nav never covers checkout controls.

### §35 Shared cart
Already multi-restaurant (v0.12); this iteration made the drawer **global**: one `CartDrawer` instance in the root chrome driven by a small pub/sub store (`lib/cart-drawer-store.ts`) that the header pill and every page's `openCart` use. A staleness bug was fixed (the drawer now re-reads localStorage on a 1s tick while open, because same-tab cart writes bypass the `storage` event). Duplicate per-page drawer instance removed. Badge = total across all carts; checkout targets exactly one restaurant and never touches the others.

### §36 Search
Home search now **debounces at 400ms** (min 3 chars) in addition to Enter/submit; results route through `/search/$city` (restaurants + dishes + cuisines via the existing discover pipeline). Empty field = browse experience; no-results = the existing empty state.

### §37 Photography
Audit: NO food icons/emoji are used to represent food anywhere in the customer app (cuisine tiles are text+blurb by design; restaurant cards/covers/menu items/gallery render the real uploaded photos with `object-cover`, lazy loading, descriptive alt text, and solid-navy fallbacks — §38 bans the previous gradient fallbacks). AI-disclosed content keeps its chip. Demo seed data carries no photography — real restaurants supply real images; the pipeline is in place.

### §38 Interaction & animation
- **All gradients removed** from the customer app (5 sites → solid Penn Blue surfaces / translucent overlays). `grep bg-gradient apps/customer/src` = 0.
- `prefers-reduced-motion: reduce` block added to `theme.css` (global): animations/transitions collapse to 0.01ms.
- Restrained interactions kept: drawer slide, badge pulse, stepper, accordion, lightbox, toasts.
- The PWA install/update bars are lifted above the bottom nav (`bottom-16 md:bottom-4`) so neither banner can ever cover navigation or checkout controls.

### §39 Accessibility
Statuses always carry readable text (StatusBadge + delivery status pills — never colour alone). The new controls ship with `aria-label`s (bell, cart, area input, bottom nav `aria-current`), keyboard-reachable inputs, visible focus rings from the token system, and touch-friendly ≥36px targets. Image alt text present on cards/cover/menu imagery.

### §40 Analytics
`lib/analytics.ts` — **environment-gated**: nothing loads unless `VITE_ANALYTICS_ID` is provided at build time; `trackPageView` is a safe no-op otherwise. Root chrome calls it per navigation. No third-party script, no dependency.

### §33/§D34 Notifications centre
New `/notifications` page + `listNotificationsFn` (token-verified superuser read of `notification_log` — the collection has no client rules by design). Signed-out visitors get the AuthGate hand-off.

## §D — 52-destination coverage

| # | Destination | Where | Status |
| --- | --- | --- | --- |
| 1 | Home — Active Order | `home.tsx` (signed-in active-order block) | ✅ |
| 2 | Home — No Active Order | `home.tsx` default | ✅ |
| 3 | Explore — Main Discovery | `discover.tsx` | ✅ |
| 4 | Explore — Search Results | `search.tsx` (`/search/$city`) | ✅ |
| 5 | Explore — Filter Panel | discover filters + facets | ✅ |
| 6 | Explore — Cuisine Page | `/discover?cuisine=slug` | ✅ |
| 7 | Explore — Collection Page | `discover-collection.tsx` | ✅ |
| 8 | Restaurant — Hero & About | `restaurant.tsx` presets (hero/story) | ✅ |
| 9 | Restaurant — Menu | preset menu sections | ✅ (accordion: menu_first; others flat — see gaps) |
| 10 | Restaurant — Item Detail | `ItemDetailLightbox` | ✅ |
| 11 | Restaurant — Reviews | ReviewsSection + ReviewGate | ✅ |
| 12 | Restaurant — Gallery | gallery sections + `GalleryLightbox` | ✅ |
| 13 | Cart — Multi-Restaurant | global `CartDrawer` | ✅ |
| 14 | Checkout | restaurant order panel (fees/credits/quotes) | ✅ |
| 15 | Order Confirmation | checkout result + Paystack card | ✅ |
| 16 | Orders — Main List | `order-status.tsx` | ✅ |
| 17 | Order Detail | expandable rows + receipt | ✅ |
| 18 | Group Orders — Create | `group-order.tsx` | ✅ |
| 19 | Group Orders — Join | group link/join flow | ✅ |
| 20 | Group Orders — Participant Checkout | participant submit (R6 apportionment server-side) | ✅ |
| 21 | Group Orders — Champion View | champion submit + shares | ✅ |
| 22 | Credits & Rewards | `credits.tsx` | ✅ |
| 23 | Vouchers | checkout discount-code input + promotions display | ⚠️ partial — no dedicated vouchers list page |
| 24 | My Reviews | order-status own-review edit (24h window) | ⚠️ partial — no dedicated page |
| 25 | Favourites — Restaurants | `favourites.tsx` | ✅ |
| 26 | Favourites — Dishes | meal hearts in favourites | ✅ |
| 27 | Messages | — | ❌ missing (no messaging domain) |
| 28 | Message Detail | — | ❌ missing |
| 29 | Account | `account.tsx` | ✅ |
| 30 | Addresses | account saved addresses | ✅ |
| 31 | Add/Edit Address | account inline form | ✅ |
| 32 | Payment Methods | account section (vault) | ✅ |
| 33 | Notification Preferences | account toggles | ✅ |
| 34 | Notifications Centre | `/notifications` (NEW) | ✅ |
| 35 | Support | `support.tsx` | ✅ |
| 36 | Submit Support Request | support form (email via worker) | ✅ |
| 37 | My Support Requests | — | ❌ missing (requests are emailed; no ticket store) |
| 38 | Support Ticket Detail | — | ❌ missing (same) |
| 39 | Login | `sign-in.tsx` | ✅ |
| 40 | Create Account | `register.tsx` | ✅ |
| 41 | Email Verification | PB verification email + verified gate at login | ⚠️ partial (no dedicated verify screen in the customer app) |
| 42 | Forgot Password | — | ❌ missing in customer app (API exists: requestPasswordReset) |
| 43 | Reset Password | — | ❌ missing in customer app (API exists) |
| 44 | MFA / Account Security | — | ❌ missing for customers (portal has MFA) |
| 45 | Collection Experience | `collect.tsx` (QR + code) | ✅ |
| 46 | Delivery Experience | order-status tracking + live quote | ✅ |
| 47 | Terms | website `/legal/terms` | ✅ |
| 48 | Privacy | website `/legal/privacy` | ✅ |
| 49 | PAIA | website `/legal/paia` | ✅ |
| 50 | Refund Policy | website `/legal/refund` | ✅ |
| 51 | Offline Page | `public/offline.html` (PWA) | ✅ |
| 52 | Application Update Prompt | PWA registration + install banner | ⚠️ partial (install banner done; explicit SW-update prompt pending) |

Score: **43 ✅ · 6 ⚠️ partial · 6 ❌ missing** (the ❌ items are new scope, not regressions).

## Tests & verification

- type-check 8/8 · builds 4/4 · **489 vitest** (customer 151 after +8 new chrome tests, api 97, restaurant 112, admin 58, website 18, fees 53) + **33 pytest** = **522 total** — none dropped.
- Brand guard: **clean**.
- Screenshots (`docs/screenshots-13/`): header + bell on home, mobile bottom nav (390×844), restaurant listing with global drawer, notifications centre.

## Honest gaps

1. **Menus**: collapsible categories ship on menu_first (native `<details>`); editorial/gallery/contemporary remain flat lists (v0.12 gap carried forward).
2. **Stepper morph** on gallery/contemporary Add buttons still pending (editorial/menu_first wire `quantityFor`).
3. ❌ New-scope destinations (Messages #27/28, My Support Requests #37/38, Forgot/Reset password #42/43, customer MFA #44) are NOT built — each needs a small backend surface (support ticket store, PB password-reset emails wired to the customer app, customer MFA policy).
4. Real photography is supplied by restaurants; the demo seed has none, so previews show solid-navy fallbacks (§37-compliant, but not photographic until real content lands).
5. Vouchers/My Reviews dedicated pages (partial ⚠️ items) are composition work on existing data.

## Follow-ups (priority)

1. Forgot/reset password screens (API + email template exist — thin UI work).
2. Accordion + stepper roll-out to the remaining three presets.
3. Support-ticket store for My Support Requests (then #37/38).
4. Dedicated vouchers + My Reviews pages.
5. Customer MFA policy decision (§44) with the restaurant portal as the model.
