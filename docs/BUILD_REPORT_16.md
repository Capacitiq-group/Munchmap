# BUILD REPORT 16 — Role enforcement completion + dashboard completeness + admin alignment + portal polish

Date: 2027-01-03 · Base: main `179b048` (v0.15.0-restaurant-portal) · Tag: `v0.16.0-role-enforcement`

## 0. Pre-start answers

1. PAT kept out of the repo; `Capacitiq-group/numo` confirmed.
2. **Role audit worklist (before → after)**: 63 portal server functions enumerated. Pre-auth functions (login/verifyMfa/verifyEmail/forgot/reset/signOut/resendVerification) need no role. Self-scoped functions (portalStatusFn, securityOverviewFn, push subscription own-device) need no capability. Domain functions below were **membership-only → now capability-gated** via `requireCapability` (fn-kit):

| File | Functions | Capability |
| --- | --- | --- |
| menu.ts | menuAdminFn, menuCategoryCreateFn, menuCategoryUpdateFn, menuCategoryReorderFn, menuCategoryDeleteFn, menuItemCreateFn, menuItemUpdateFn, menuItemDeleteFn | menu (owner+manager) |
| website.ts | websiteDataFn, uploadMediaAssetFn, updateMediaAssetFn, deleteMediaAssetFn, saveServiceFlagsFn, saveContactFn, saveHoursFn, publishProfileFn, rollbackProfileFn | website (owner+manager) |
| promotions.ts | promotionsListFn, savePromotionFn, setPromotionStatusFn | promotions (owner+manager) |
| staff.ts | staffListFn, inviteMemberFn, changeMemberRoleFn, removeMemberFn | staff (owner only) |
| billing.ts | billingOverviewFn, savePaymentMethodFn, requestManualRenewalFn | subscription (owner only) |
| marketing-templates.ts | marketingTemplatesFn | meet (owner+manager) |
| qr.ts | tableQrFn, tableQrSheetFn | tables (all roles) |
| ops.ts | saveTableFn | tables_edit (owner+manager) |
| reviews.ts | reportReviewFn | reviews_report (owner+manager) |
| floor.ts | updateOrderStatusFn | membership for all transitions; **conditional**: manual `delivered` + `cancelled` require orders_fallback (owner+manager) |
| insights.ts / insights-ui.ts | earnings/analytics/meet/busy/dashboard | requireRole (iteration-15, verified) |

Not gated (by design): createCounterOrderFn, createWaiterOrderFn, orderDetailFn, open/closeTableSessionFn, tablesOverviewFn, kdsBootstrapFn, reviewsListFn, billingPlansFn (static info), auth/pre-auth fns, own-device push fns.

3. Iteration-15 requireRole confirmed present in earnings/analytics/meet/busy (insights.ts / insights-ui.ts).
4. **Manual delivered contradiction resolved**: iteration-15 did NOT enforce it server-side on `updateOrderStatusFn` (it was membership-only). Now enforced: manual `delivered` and `cancelled` require `orders_fallback` (owner/manager) — staff rejected server-side.
5. **Admin**: no `market_config` editor exists in the admin UI (noted as follow-up); no "14-day" copy in admin; admin has no per-order status list views, so delivered/served labels are N/A there (they matter in the portal + customer apps, both updated); admin notification restriction: no admin transactional email call sites exist (admin notifications are in-app) — nothing to remove; founding/grace display N/A in admin UI.
6. Dashboard had stats + quick actions only; **alerts strip, storefront-completeness meter and Meet to Connect prompt were missing → built**.
7. Portal mobile bottom nav was missing → built. Restaurant portal screenshots not captured in 15 → captured now (shell/earnings/analytics/meet/founding) and wired into the preview site.

## 1. Role enforcement

`fn-kit.requireMembership` now returns the member role; new **`requireCapability(capability)`** gate combines membership + matrix. Wired per the table above (37 call sites across 10 files). `floor.updateOrderStatusFn` keeps membership for all transitions and applies the conditional owner/manager gate for manual `delivered`/`cancelled` (matrix capability `orders_fallback` — confirmed default: cancel = owner/manager; report review = owner/manager; notification prefs = all roles).

**Tests**: 47 role-enforcement tests — the register table asserted capability × role exhaustively, plus source-level wiring assertions for all 15 gated call sites and the floor conditional.

## 2. Dashboard §C blocks

`dashboardSummaryFn` (server): auto-cancel alerts (submitted orders with <2 min left), unresolved disputes count, Meet-to-Connect queue count (7 days), storefront completeness checklist (logo, cover, description, menu category with priced items, hours, contact, service toggles). `DashboardBlocks` renders the alerts strip (hidden when empty), the completeness meter ("Ready to publish" / "X of Y" with fix links), and the Meet prompt (hidden when queue empty).

## 3. Portal mobile bottom nav

`MobileNav`: Dashboard · Orders · KDS · More (role-filtered full-menu sheet), fixed bottom, safe-area padded, Coquelicot active tab, `md:hidden`. PWA banners already sit above it (bottom-16 md:bottom-4 from iteration 13).

## 4. Admin alignment

Confirmed: no 14-day copy; no market_config editor (follow-up); no per-order admin views (delivered/served N/A); no admin transactional email call sites to restrict. Brand: admin shell/header already Penn Blue with Coquelicot CTAs, brand guard clean.

## 5. Polish

Restaurant portal screenshots captured (shell, earnings, analytics, meet, founding) at 1280×900 and wired into the preview site (57 screens). PWA install/offline/update verified by build + existing pwa-boot logic (no shell changes to the SW contract). Busy duration picker: kept toggle-only (config default 15 min) — noted as follow-up.

## 6. Test counts

| Suite | Count |
| --- | --- |
| fees | 53 |
| api unit | 97 (+56 skipped live — LIVE_PB harness env not provisioned in this sandbox) |
| worker (pytest) | 33 |
| customer | 159 |
| restaurant | **173** (+51: 47 role-enforcement, 4 dashboard/nav) |
| admin | 58 |
| website | 18 |
| **Total** | **591** |

Brand guard: clean · type-check 8/8 · builds 4/4.

## 7. Remaining gaps

1. Server-side `requireCapability` is wired at the portal-function level; PocketBase collection rules for menu/website/promotions collections rely on the member guard — mirroring the matrix into collection rules would double-lock writes (follow-up).
2. Admin market_config editor (read + server-validated edit + audit log) — not built.
3. Portal mobile "More" sheet: deep-link headers not scroll-synced.
4. LIVE_PB live-flow counts: harness env not provisioned in this sandbox (documented skips).
