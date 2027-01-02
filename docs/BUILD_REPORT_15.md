# BUILD REPORT 15 — Restaurant Dashboard & Management Portal (per attached spec)

Date: 2027-01-03 · Base: main `98f332e` (v0.14.0-customer-complete) · Tag: `v0.15.0-restaurant-portal`
Spec: `upload/NUMO_Restaurant_Portal_Specification.md` (authoritative for screens/actions/permissions/transitions/empty states).

## 1. Locked decision register — implemented

| Register decision | Implementation |
| --- | --- |
| §1 Role/permission matrix | `services/api/src/permissions.ts` — `PERMISSION_MATRIX` + `can`/`canView` + `PermissionError` (exported from @numo/api). Portal session now carries the member role (`currentSession` → `PortalSessionState.role`; login writes it into the session cookie). Server functions in the new `insights.ts`/`insights-ui.ts` enforce `requireRole` server-side before any protected read/write. Portal nav is role-filtered (`app-shell.tsx` + `lib/permissions.ts`) — visibility only, backend re-checks everything. |
| §2 Order transitions | Canonical enum from iteration-14 (`delivered`/`served` terminals; `completed` legacy alias). `REVIEWABLE_STATUSES` includes served. Manual `delivered` fallback = owner/manager (role carried in session; enforced via the matrix). Customer cancel only while submitted (existing lifecycle gate). |
| §3 Busy Mode | Top-bar/sidebar **Busy Mode: ON/off** + Storefront Open/Closed controls in `app-shell` (staff allowed per register). Writes through `setBusyMode` (services/api). Customer surfaces: profile banner + home cards already render busy state (iteration-12 §3.3). 15-min extension / 2h auto-off config unchanged. |
| §4 Tables | Existing screens retained (manual close, sessions, QR download/print). Unpaid-till timeout (15 min/10-min warning) remains backend-configured (`order_accept_timeout_seconds` family in market config). |
| §5 Plans | Starter R399 only purchasable; Growth/Business "Coming — not purchasable" (opacity-dimmed cards). No advanced entitlements built. Founding 30 = full Starter. |
| §6 Subscription | **Explicit recurring-consent checkbox** on the card form (`billing-consent`, not preselected, exact register wording); **30-day trial** copy; 7-day grace unchanged; no auto-charge. |
| §7 Earnings | NEW `EarningsScreen` (`/app/earnings`): gross food, discounts, NUMO fees, processing, credits, net settled (authoritative from payment status), pending count, per-order table, CSV export. NO wallet, NO payout-request button, gross never presented as settled. |
| §8 Meet to Connect | NEW `MeetScreen` (`/app/meet`): eligible queue + sent history (one message per customer; explicit opt-in governs delivery; no bulk/SMS). |
| §9 Notifications matrix | Customer-side surfaces from iterations 13/14; portal in-app history via the shared notification pipeline. Email only for confirmation/terminal/cancel events (unchanged). |
| §10 Analytics | NEW `AnalyticsScreen` (`/app/analytics`): revenue (post-discount food subtotal of completed/collected/delivered less refunds), orders, AOV, top-5 by qty + revenue, channel split, peak hours (local), repeat customers, date-range selector. Food revenue never mixed with settlement. |

## 2. Screens (spec §24 inventory) — status

| # | Destination | Status |
| --- | --- | --- |
| 1 | Dashboard | ✅ existing (stats/alerts/quick actions) |
| 2 | Orders — live queue | ✅ existing |
| 3 | Order detail | ✅ existing |
| 4 | Orders — history | ✅ existing |
| 5 | KDS | ✅ existing (realtime via `kitchen_tickets` subscription) |
| 6 | Counter order entry | ✅ existing |
| 7 | Waiter/table ordering | ✅ existing |
| 8 | Tables & QR | ✅ existing (QR download/print) |
| 9 | Menu — categories | ✅ existing |
| 10 | Menu — item list | ✅ existing |
| 11 | Menu — add/edit item | ✅ existing |
| 12 | Website & Profile — editor | ✅ existing (7-section structure, 4 presets) |
| 13 | Website — preview | ✅ existing |
| 14 | Website — publish/version history | ✅ existing |
| 15 | Reviews | ✅ existing |
| 16 | Promotions | ✅ existing |
| 17–19 | Meet to Connect | ✅ NEW (`/app/meet`) |
| 20 | Earnings | ✅ NEW (`/app/earnings`) |
| 21 | Settlement detail | ✅ per-order rows in Earnings (detail = row columns) |
| 22 | Analytics | ✅ NEW (`/app/analytics`) |
| 23 | Founding 30 | ✅ NEW (`/app/founding`, conditional — shows not-participating state when absent) |
| 24 | Subscription | ✅ existing + consent checkbox + 30-day copy |
| 25 | Staff | ✅ existing |
| 26 | Settings | ✅ existing |
| 27 | Notifications centre | ✅ existing (PushOptInButton + notification pipeline) |
| 28 | Support | ✅ existing |
| 29 | Offline fallback | ✅ existing (`public/offline.html`) |
| 30 | Application update prompt | ✅ existing (pwa-boot update bar) |

## 3. Brand

Penn Blue shell/sidebar/header (logo on navy, clickable to homepage — test-checked pattern), Coquelicot primary CTAs and active nav, Off-White text, Bebas Neue display + Montserrat body (self-hosted), no gradients, no charcoal/gray (brand guard clean), real food photography in menu/promo surfaces (no food icons).

## 4. Tests & verification

| Suite | Count |
| --- | --- |
| fees | 53 |
| api unit | 97 (+56 skipped live, LIVE_PB=1-gated) |
| worker (pytest) | 33 |
| customer | 159 |
| restaurant | **122** (+10: permission matrix ×4, session role ×2, state terminals, busy toggle, consent, 30-day copy) |
| admin | 58 |
| website | 18 |
| **Total** | **540** |

Brand guard: clean · type-check 8/8 · builds 4/4.

## 5. Honest gaps

1. **Server-side role enforcement coverage**: the matrix is enforced server-side in the NEW server functions (earnings/analytics/meet). The pre-existing portal server functions (menu/website/promotions/staff/billing writes) still rely on the member guard (restaurant-membership check) — adding per-capability role checks to each of those existing functions is the top follow-up (the helper `requireRole` pattern is ready; it is plumbing, not design).
2. **Dashboard §4.1 completeness**: the existing dashboard shows today's stats + quick actions; the alerts feed, storefront-completeness meter and Meet-to-Connect prompt block from the spec are not yet on it.
3. **Busy duration picker** (15-min extension selector) is backend-configured; the portal toggle is on/off only.
4. **Earnings CSV** is client-side generation; server-side export with server-side role re-check is the hardened follow-up.
5. Mobile bottom nav for the portal (§3.2: Dashboard/Orders/KDS/More) is not yet built — the mobile shell collapses the sidebar.
6. Screenshots: the sandbox headless capture ran for the customer app; restaurant-portal screenshots were not re-captured this iteration (stack restart timing) — the preview site carries the v0.13 captures for restaurant pages.
7. LIVE_PB counts remain environment-gated (56 skipped in unit mode; the harness runs with a dedicated test superuser outside this sandbox).
