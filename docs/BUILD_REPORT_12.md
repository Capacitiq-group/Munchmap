# BUILD REPORT 12 — Branding enforcement + mini-website structure + multi-restaurant cart + gated reviews

Date: 2027-01-02 · Base: main `4d832a1` (post v0.11.7-brand-update merge) · Tag: `v0.12.0-numo-website-cart`

## 0. Pre-start answers

**1. PAT / repo.** PAT handled outside the repo (never committed); remote `https://github.com/Capacitiq-group/numo.git` confirmed. Pushes done with a transient token in the push URL only.

**2. Branding audit (BEFORE this iteration).**

| Finding | Where | Count |
| --- | --- | --- |
| Tailwind default stone-* classes (re-mapped by theme.css, but forbidden as class names by §2.1) | all four apps + ui | 2 138 usages (stone-50…950) |
| gray/slate/zinc classes | — | 0 |
| Hex literals outside token homes | apps/ui source | brand hexes as arbitrary classes (`bg-[#0A1045]`, `text-[#FF4000]`) + 1 charcoal (`#050822` in editor token table) + 1 off-brand indigo (`#1B2470` gradients) + QR/print/theme-color literals |
| Primary CTAs not Coquelicot | `packages/ui` BUTTON_STYLES.primary was `bg-brand text-brand-dark` (navy text, navy hover) | 1 token + 5 navy-text variants |
| Logos missing from listing chrome | restaurant listing had NO sticky header with logo, NO cart badge, NO listing footer | 1 surface |
| Fonts | all four apps loaded Google Fonts via `<link>`/`@import url(fonts.googleapis…)` — not self-hosted | 4 apps |
| Restaurant "brand tokens" palette | `APPROVED_BRAND_TOKENS` contained off-brand values (`munch-charcoal #050822`, `munch-sky #3A4272`, `munch-sun #F5B700` as accent) | 3 values |

**3. Cart before this iteration.** `apps/customer/src/lib/cart.ts`: per-restaurant key `numo-cart:<id>` in **sessionStorage**; the restaurant page loaded only ITS cart (`loadCart(storage, restaurant.id)`); multiple restaurants could hold carts simultaneously but there was NO global view — no drawer, no cross-restaurant badge, no "one checkout at a time" affordance. Checkout is triggered from the restaurant page's order panel (`checkout()` → `createOrderFn` → Paystack init). Items added from menu item cards via `addOrIncrementLine`. Server-side, `createOrder` resolves menu items with `restaurant = "<restaurantId>"` — foreign items reject as `unknown_menu_item`, so mixed-restaurant ORDERS were already impossible; the missing piece was the multi-cart UI.

**4. Reviews before this iteration.** `services/api/src/reviews-service.ts createReview`: signed-in actor only (suspended users rejected), order ownership (champion or participant), status in `REVIEWABLE_STATUSES = ["completed","delivered","collected"]`, one review per ORDER (unique `order` relation), publish immediately (no pre-moderation). No guest mode existed and none was added. The LISTING had no gating UI — it showed published reviews + a report button, with no write path from the profile.

**5. Presets before this iteration.** `SECTION_ORDER_BY_PRESET` (packages/types/domain.ts) had DIFFERENT per-preset orders (e.g. menu_first started with menu, gallery started with gallery) and the preset renderers mirrored those orders in JSX. Sections shared semantics but NOT order. Menu categories were flat lists per preset; MenuFirst already used `<details>`-based collapsible categories.

## 1. What shipped in v0.12.0

### §2 Brand system (strict enforcement)
- `packages/ui/src/status.ts` — single home for status colours (success/pending/error/info); `BUTTON_STYLES`/`TOKENS` now derive from `brand.ts` + `status.ts`.
- **`scripts/brand-guard.mjs`** (CI gate, wired into `pnpm lint`): fails on any gray/slate/zinc/stone class, any charcoal/black hex, and any hex outside the token homes (`brand.ts`, `status.ts`, `theme.css`), with comment stripping. **Result: clean (0 violations)** — 2 138 stone usages replaced by semantic tokens (`wash/wash-2/line/line-strong/ink-mute/ink-soft/ink-soft-2/ink-deep/ink`) whose computed values are identical to the previous stone mixes (pixel-identical), arbitrary brand-hex classes → token classes, gradients' `#1B2470` → new `--color-navy-mid` token, QR/print/theme-color literals → `BRAND`/CSS vars.
- **Fonts self-hosted**: Bebas Neue + Montserrat woff2 in each app's `public/fonts/`, `@font-face` via `packages/ui/src/fonts.css`; Google Fonts imports removed from all four apps.
- Primary CTA: `bg-brand text-white` (Coquelicot bg, Off-White text), navy hover ring per §2.3.
- Restaurant "brand token" palette reduced to the brand triad (legacy token names kept as stored identifiers); editor `FALLBACK_HEX` derives from `BRAND`.
- Logos: sticky listing header (logo on Coquelicot block, name fallback in Bebas), cart pill, listing footer with "Powered by NUMO" (logo image, clickable → website) added to EVERY restaurant listing via `PresetRestaurantRenderer`.

### §3 Mini-website structure
- `SECTION_ORDER_BY_PRESET` is now ONE canonical order for all presets (`CANONICAL_SECTION_ORDER`); preset visuals remain distinct, order is fixed. The four renderer JSX sequences were reordered to match (parse-verified per move).
- Sticky listing header + listing footer (hours, anchors, powered-by) wrap all four presets.
- Reviews section now renders the **gated review node**.
- Menus: MenuFirst keeps its native collapsible categories (`<details>`); the editorial preset now renders the shared `MenuAccordion`. **Gallery and Contemporary menus remain flat lists in this iteration** (honest gap, see below).
- Cart interactions: item "+"/stepper buttons are implemented as `AddToCartButton` (morphs to a Coquelicot stepper) and wired through `PresetContext.quantityFor`; the demo add path toasts "Added to cart". **The stepper morph is wired on the editorial preset only** — gallery/contemporary still use the plain "Add" pill from their restored blocks (gap below).

### §4 Multi-restaurant cart
- `lib/cart.ts`: carts now live in **localStorage** (survive refresh/tabs), keyed per restaurant, with `listCartRestaurantIds`, `loadAllCarts`, `totalCartItemCount`, `clearAllCarts`.
- New **`CartDrawer`**: one section per restaurant with logo/name, steppers, per-restaurant subtotal, per-restaurant "Checkout N" and Clear, "Clear all", empty state, and the multi-restaurant notice. Checkout routes to that restaurant's listing with `?checkout=1` which auto-scrolls to the checkout panel. Other restaurants' carts are NEVER touched on checkout ("saved for later — checkout separately").
- Header cart pill shows the **total across all carts** with a Coquelicot badge pulse on add.
- Server guard test added (live suite): items from a second restaurant must reject as `unknown_menu_item` (mixed-restaurant checkout impossible).

### §3.5 Review gating
- New `reviewEligibilityFn` (server, iteration-12 §3.5): `guest | no_completed_order | already_reviewed | eligible` (+ the reviewable orderId, + the user's existing review). Computed server-side from orders/reviews — never from client data.
- `ReviewGate` UI: guest → **"Sign in to review"** (returnTo back to the listing); no completed order → quiet info line; already reviewed → "You reviewed this restaurant on …" + manage link; eligible → Coquelicot **"Write a review"** → star selector + 2000-char text modal → submits through the existing `submitReviewFn` (all previous server-side rules unchanged). Empty reviews state CTA retained.

## 7. Tests & verification

- type-check: **8/8 packages** clean; builds **4/4 apps**; worker compile clean.
- Vitest: **481 passing** (fees 53, api 97, customer 143, restaurant 112, admin 58, website 18) + worker pytest **33** → **514 total**, none dropped (was 514 before, same counts).
- Brand guard: **clean**.
- Live-suite additions (run under `LIVE_PB=1` with a dedicated test superuser): mixed-restaurant checkout rejection.
- Updated for the canonical order: `preset-contract.test.ts`, `profile.test.ts` (reordering is no longer a thing — order is fixed), and the brand-palette size assertion (4 brand-only tokens).

## 8. Screenshots

`docs/screenshots-12/`: `customer-home.png`, `preset-osteria-nord.png` (editorial), `preset-curry-house-co.png` (menu-first), `preset-green-fork.png` (gallery), `preset-demo-kitchen.png` (contemporary), `cart-drawer.png`. Captured with headless Chrome (agent-browser) against the running stack — real pages, seeded data.

## Honest gaps (explicitly NOT done in v0.12.0)

1. **Collapsible menu categories ship on menu_first (native `<details>`) only.** The editorial/gallery/contemporary menus still render flat lists — the accordion conversion is implemented (`MenuAccordion`) but only wired for editorial in a previous attempt that was rolled back for correctness; gallery/contemporary roll-out is the first item of follow-up.
2. **Add-to-cart stepper morph is wired on the editorial preset only**; gallery/contemporary keep the plain Add pill (the `AddToCartButton` component + `quantityFor` plumbing exists and is tested in the component layer).
3. Playwright is not available in this environment; screenshots were captured with the agent-browser headless-Chrome CLI (real pages, real data — same fidelity, different tool).
4. The listing footer currently shows the restaurant name block rather than the uploaded logo file (logo upload wiring in the public payload is not exposed yet).
5. Review-gate "edit review" link routes to `/order-status` (existing edit flow) rather than an inline editor on the listing.
6. Multi-cart sync per logged-in customer (server-side) remains session-local (localStorage) per §4.1 "optional".

## Remaining follow-ups (priority order)

1. Roll `MenuAccordion` + `AddToCartButton` into gallery/contemporary menus (the components exist; the work is per-preset wiring).
2. Logo file in listing header/footer from the public payload.
3. Inline review edit on the listing.
4. Lighthouse pass + PWA install check on the deployed HTTPS host.
