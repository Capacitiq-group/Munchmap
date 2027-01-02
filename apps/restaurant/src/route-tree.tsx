import { BRAND } from "@numo/ui";
/**
 * Code-based route tree (TanStack Router, no file-based codegen).
 *
 * Guards are loader/beforeLoad functions that call portalStatusFn and throw
 * router redirects according to the portal status machine:
 *   unauthenticated → /auth/login
 *   unverified      → /auth/verify-email
 *   mfa_setup_required → /auth/mfa-setup
 *   no_restaurant_access → only /app/onboarding
 *   suspended → /app (shell shows the suspended screen)
 *   active → anywhere under /app
 */

import { createRootRoute, createRoute, HeadContent, Outlet, redirect, Scripts } from "@tanstack/react-router";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useState } from "react";
import appCss from "./styles.css?url";
import {
  ordersFn,
  portalStatusFn,
  securityOverviewFn,
  signOutFn,
  verifyEmailFn,
} from "./server/api.js";
import { kdsBootstrapFn, orderingMenuFn, tablesOverviewFn } from "./server/ops.js";
import { menuAdminFn } from "./server/menu.js";
import { billingOverviewFn } from "./server/billing.js";
import { reviewsListFn } from "./server/reviews.js";
import { websiteDataFn } from "./server/website.js";
import { promotionsListFn } from "./server/promotions.js";
import { staffListFn } from "./server/staff.js";
import type {
  ApiResult,
  BillingOverviewDto,
  KdsBootstrapDto,
  MenuAdminDto,
  OrderingMenuDto,
  OrdersListDto,
  PortalStatus,
  PromotionsListDto,
  ReviewsListDto,
  SecurityOverviewDto,
  StaffListDto,
  TablesOverviewDto,
  WebsiteDataDto,
} from "./lib/api-types.js";
import type { PortalSessionState } from "@numo/api";
import { LoginScreen } from "./screens/auth/login.js";
import { RegisterScreen } from "./screens/auth/register.js";
import { VerifyEmailScreen } from "./screens/auth/verify-email.js";
import { MfaSetupScreen } from "./screens/auth/mfa-setup.js";
import { ForgotPasswordScreen } from "./screens/auth/forgot-password.js";
import { ResetPasswordScreen } from "./screens/auth/reset-password.js";
import { AppShell, SuspendedScreen } from "./screens/app/app-shell.js";
import { EarningsScreen } from "./screens/app/earnings.js";
import { AnalyticsScreen } from "./screens/app/analytics.js";
import { MeetScreen } from "./screens/app/meet.js";
import { FoundingScreen } from "./screens/app/founding.js";
import { busyToggleFn } from "./server/insights-ui.js";
import { DashboardScreen } from "./screens/app/dashboard.js";
import { OnboardingScreen } from "./screens/app/onboarding.js";
import { MenuScreen } from "./screens/app/menu.js";
import { OrdersScreen } from "./screens/app/orders.js";
import { CounterScreen } from "./screens/app/counter.js";
import { WaiterScreen } from "./screens/app/waiter.js";
import { TablesScreen } from "./screens/app/tables.js";
import { KdsScreen } from "./screens/app/kds.js";
import { WebsiteScreen } from "./screens/app/website.js";
import { ReviewsScreen } from "./screens/app/reviews.js";
import { BillingScreen } from "./screens/app/billing.js";
import { SettingsScreen } from "./screens/app/settings.js";
import { StaffScreen } from "./screens/app/staff.js";
import { MarketingTemplatesScreen } from "./screens/app/marketing-templates.js";
import { PromotionsScreen } from "./screens/app/promotions.js";
import { KdsSkeleton, MenuSkeleton, OrdersSkeleton } from "./screens/app/skeletons.js";
import { PwaBoot } from "./components/pwa-boot.js";
import { buildReturnTo, notFoundCopy, parseReturnTo } from "./lib/routing.js";

// ---------------------------------------------------------------------------
// guards
// ---------------------------------------------------------------------------

async function redirectForStatus(status: PortalStatus): Promise<never> {
  if (status === "active") throw redirect({ to: "/app/dashboard" });
  if (status === "suspended") throw redirect({ to: "/app/dashboard" });
  if (status === "no_restaurant_access") throw redirect({ to: "/app/onboarding" });
  if (status === "mfa_setup_required") throw redirect({ to: "/auth/mfa-setup" });
  if (status === "unverified") throw redirect({ to: "/auth/verify-email" });
  throw redirect({ to: "/auth/login" });
}

/** Redirects already-signed-in users away from the auth screens. */
async function guardAuthPage(): Promise<void> {
  const res = await portalStatusFn();
  if (!res.ok) return; // let the page render; submit-time errors surface there
  const { status } = res.data;
  // Authenticated statuses leave; unauthenticated / mfa_required stay on the
  // auth page. (redirectForStatus would send "unauthenticated" to /auth/login,
  // looping these routes onto themselves once auth env is configured.)
  if (status === "active" || status === "suspended") throw redirect({ to: "/app/dashboard" });
  if (status === "no_restaurant_access") throw redirect({ to: "/app/onboarding" });
  if (status === "mfa_setup_required") throw redirect({ to: "/auth/mfa-setup" });
  if (status === "unverified") throw redirect({ to: "/auth/verify-email" });
}

/** Layout gate: allows active, no_restaurant_access and suspended. */
async function guardAppLayout({ location }: { location: { pathname: string; href: string } }): Promise<PortalSessionState> {
  const res = await portalStatusFn();
  if (!res.ok) throw redirect({ to: "/auth/login", search: { returnTo: buildReturnTo(location.pathname) } });
  const { status } = res.data;
  if (status === "active" || status === "no_restaurant_access" || status === "suspended") {
    return res.data;
  }
  if (status === "mfa_setup_required") throw redirect({ to: "/auth/mfa-setup" });
  if (status === "unverified") throw redirect({ to: "/auth/verify-email" });
  throw redirect({ to: "/auth/login", search: { returnTo: buildReturnTo(location.pathname) } });
}

/** Per-page gate: onboarding tolerates no_restaurant_access; others need active. */
async function guardAppChild(
  kind: "onboarding" | "page",
  location?: { pathname: string },
): Promise<PortalSessionState> {
  const res = await portalStatusFn();
  if (!res.ok) {
    throw redirect({
      to: "/auth/login",
      search: { returnTo: buildReturnTo(location?.pathname ?? "/app/dashboard") },
    });
  }
  const { status } = res.data;
  if (status === "active") return res.data;
  if (status === "suspended") return res.data; // layout renders the suspended screen
  if (status === "no_restaurant_access" && kind === "onboarding") return res.data;
  if (status === "no_restaurant_access" && kind === "page") throw redirect({ to: "/app/onboarding" });
  if (status === "mfa_setup_required") throw redirect({ to: "/auth/mfa-setup" });
  if (status === "unverified") throw redirect({ to: "/auth/verify-email" });
  throw redirect({
    to: "/auth/login",
    search: { returnTo: buildReturnTo(location?.pathname ?? "/app/dashboard") },
  });
}

// ---------------------------------------------------------------------------
// root + document shell
// ---------------------------------------------------------------------------

function NotFoundScreen() {
  // Friendly 404 (iteration 6): one shared copy helper, back to the dashboard
  // (which itself redirects to the right place for signed-out visitors).
  const copy = notFoundCopy();
  return (
    <main className="flex min-h-screen items-center justify-center bg-wash-2 p-4 dark:bg-ink">
      <div className="w-full max-w-md rounded-xl border border-line bg-white p-8 text-center shadow-sm dark:border-ink dark:bg-ink">
        <p className="text-sm font-bold uppercase tracking-widest text-ink-mute">{copy.code}</p>
        <h1 className="mt-2 text-xl font-semibold text-ink dark:text-wash-2">{copy.title}</h1>
        <p className="mt-2 text-sm text-ink-soft dark:text-ink-mute">{copy.message}</p>
        <a
          href="/app/dashboard"
          className="mt-5 inline-block rounded-lg bg-ink px-4 py-2 text-sm font-medium text-ink-contrast hover:opacity-90 dark:bg-emerald-600 dark:hover:bg-emerald-500"
        >
          Back to dashboard
        </a>
      </div>
    </main>
  );
}

function RootDocument() {
  const [queryClient] = useState(() => new QueryClient());
  return (
    <QueryClientProvider client={queryClient}>
      <html lang="en">
        <head>
          <HeadContent />
        </head>
        <body className="min-h-screen bg-wash-2 text-ink antialiased dark:bg-ink dark:text-wash-2">
          <Outlet />
          <PwaBoot />
          <Scripts />
        </body>
      </html>
    </QueryClientProvider>
  );
}

export const rootRoute = createRootRoute({
  head: () => ({
    meta: [
      { charSet: "utf-8" },
      { name: "viewport", content: "width=device-width, initial-scale=1" },
      { title: "NUMO — Restaurant Portal" },
      {
        name: "description",
        content: "NUMO restaurant portal: manage your menu, orders and account.",
      },
      // PWA (iteration-9): manifest + iOS home-screen meta. The service
      // worker and push require HTTPS in production (localhost is exempt).
      { name: "theme_color", content: BRAND.colors.pennBlue },
      { name: "apple-mobile-web-app-capable", content: "yes" },
      { name: "mobile-web-app-capable", content: "yes" },
      { name: "apple-mobile-web-app-status-bar-style", content: "black-translucent" },
      { name: "apple-mobile-web-app-title", content: "NUMO Restaurants" },
    ],
    links: [
      { rel: "stylesheet", href: appCss },
      { rel: "manifest", href: "/manifest.webmanifest" },
      { rel: "apple-touch-icon", href: "/icons/icon-192.png" },
    ],
  }),
  component: RootDocument,
  notFoundComponent: NotFoundScreen,
});

export const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  beforeLoad: async () => {
    const res = await portalStatusFn();
    const status = res.ok ? res.data.status : "unauthenticated";
    await redirectForStatus(status);
  },
});

// ---------------------------------------------------------------------------
// /auth
// ---------------------------------------------------------------------------

function AuthLayout() {
  return <Outlet />;
}

export const authLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/auth",
  component: AuthLayout,
});

export const loginRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "login",
  validateSearch: (search: Record<string, unknown>): { returnTo?: string } => ({
    returnTo: typeof search.returnTo === "string" && search.returnTo.length > 0 ? search.returnTo : undefined,
  }),
  beforeLoad: guardAuthPage,
  component: function LoginRoute() {
    const { returnTo } = loginRoute.useSearch();
    return <LoginScreen returnTo={parseReturnTo(returnTo)} />;
  },
});

export const registerRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "register",
  component: RegisterScreen,
});

export const verifyEmailRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "verify-email",
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === "string" && search.token.length > 0 ? search.token : undefined,
  }),
  loader: async ({ location }): Promise<{ token: string | null; result: ApiResult<{ verified: true }> | null }> => {
    // Loader context exposes `location` (not `search`) in this router version;
    // narrow the parsed search ourselves.
    const search = (location.search ?? {}) as Record<string, unknown>;
    const token = typeof search.token === "string" && search.token.length > 0 ? search.token : null;
    if (!token) return { token: null, result: null };
    const result = await verifyEmailFn({ data: { token } });
    return { token, result };
  },
  component: function VerifyEmailRoute() {
    const data = verifyEmailRoute.useLoaderData();
    return <VerifyEmailScreen token={data.token} result={data.result} />;
  },
});

export const mfaSetupRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "mfa-setup",
  beforeLoad: async () => {
    const res = await portalStatusFn();
    if (!res.ok) throw redirect({ to: "/auth/login" });
    const { status } = res.data;
    if (status === "active" || status === "mfa_setup_required") return;
    if (status === "unverified") throw redirect({ to: "/auth/verify-email" });
    throw redirect({ to: "/auth/login" });
  },
  component: MfaSetupScreen,
});

export const forgotPasswordRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "forgot-password",
  component: ForgotPasswordScreen,
});

export const resetPasswordRoute = createRoute({
  getParentRoute: () => authLayoutRoute,
  path: "reset-password",
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    token: typeof search.token === "string" && search.token.length > 0 ? search.token : undefined,
  }),
  beforeLoad: async ({ search }) => {
    if (!search.token) throw redirect({ to: "/auth/forgot-password" });
  },
  component: function ResetPasswordRoute() {
    const { token } = resetPasswordRoute.useSearch();
    return <ResetPasswordScreen token={token as string} />;
  },
});

// ---------------------------------------------------------------------------
// /app (protected)
// ---------------------------------------------------------------------------

function AppLayoutRouteComponent() {
  const portal = appLayoutRoute.useLoaderData();
  if (portal.status === "suspended") {
    return <SuspendedScreen onSignOut={() => signOutFn().then(() => undefined)} />;
  }
  return (
    <AppShell
      user={portal.user}
      restaurant={portal.restaurant ?? null}
      role={portal.role ?? "owner"}
      onToggleBusy={() => {
        void busyToggleFn({ data: { on: true } }).then(() => window.location.reload());
      }}
      onToggleOpen={() => undefined}
    >
      <Outlet />
    </AppShell>
  );
}

export const appLayoutRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/app",
  loader: guardAppLayout,
  component: AppLayoutRouteComponent,
});

function OnboardingRouteComponent() {
  const portal = onboardingRoute.useLoaderData();
  return <OnboardingScreen restaurant={portal.restaurant ?? null} />;
}

export const onboardingRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "onboarding",
  loader: ({ location }: { location: { pathname: string } }) => guardAppChild("onboarding", location),
  component: OnboardingRouteComponent,
});

export const dashboardRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "dashboard",
  loader: ({ location }: { location: { pathname: string } }) => guardAppChild("page", location),
  component: function DashboardRoute() {
    const portal = dashboardRoute.useLoaderData();
    return <DashboardScreen user={portal.user} restaurant={portal.restaurant ?? null} />;
  },
});

export const menuRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "menu",
  pendingComponent: MenuSkeleton,
  loader: async ({ location }): Promise<{ menu: MenuAdminDto | null }> => {
    await guardAppChild("page", location);
    const res = await menuAdminFn();
    return { menu: res.ok ? res.data : null };
  },
  component: function MenuRoute() {
    const data = menuRoute.useLoaderData();
    return <MenuScreen menu={data.menu} />;
  },
});

export const ordersRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "orders",
  pendingComponent: OrdersSkeleton,
  loader: async ({ location }): Promise<{ portal: PortalSessionState; orders: OrdersListDto }> => {
    const portal = await guardAppChild("page", location);
    const res = await ordersFn();
    return { portal, orders: res.ok ? res.data : { orders: [], restaurantName: null } };
  },
  component: function OrdersRoute() {
    const data = ordersRoute.useLoaderData();
    return <OrdersScreen data={data.orders} />;
  },
});

export const counterRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "counter",
  loader: async ({ location }): Promise<{ menu: OrderingMenuDto | null }> => {
    await guardAppChild("page", location);
    const res = await orderingMenuFn();
    return { menu: res.ok ? res.data : null };
  },
  component: function CounterRoute() {
    const data = counterRoute.useLoaderData();
    return <CounterScreen menu={data.menu} />;
  },
});

export const waiterRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "waiter",
  loader: async ({ location }): Promise<{ menu: OrderingMenuDto | null; tables: TablesOverviewDto | null }> => {
    await guardAppChild("page", location);
    const [menuRes, tablesRes] = await Promise.all([orderingMenuFn(), tablesOverviewFn()]);
    return {
      menu: menuRes.ok ? menuRes.data : null,
      tables: tablesRes.ok ? tablesRes.data : null,
    };
  },
  component: function WaiterRoute() {
    const data = waiterRoute.useLoaderData();
    return <WaiterScreen menu={data.menu} tables={data.tables?.tables ?? null} />;
  },
});

export const tablesRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "tables",
  loader: async ({ location }): Promise<{ tables: TablesOverviewDto | null }> => {
    await guardAppChild("page", location);
    const res = await tablesOverviewFn();
    return { tables: res.ok ? res.data : null };
  },
  component: function TablesRoute() {
    const data = tablesRoute.useLoaderData();
    return <TablesScreen data={data.tables} />;
  },
});

export const kdsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "kds",
  pendingComponent: KdsSkeleton,
  loader: async ({ location }): Promise<{ bootstrap: KdsBootstrapDto | null }> => {
    await guardAppChild("page", location);
    const res = await kdsBootstrapFn();
    return { bootstrap: res.ok ? res.data : null };
  },
  component: function KdsRoute() {
    const data = kdsRoute.useLoaderData();
    return <KdsScreen bootstrap={data.bootstrap} />;
  },
});

export const websiteRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "website",
  loader: async ({ location }): Promise<{ website: WebsiteDataDto | null }> => {
    await guardAppChild("page", location);
    const res = await websiteDataFn();
    return { website: res.ok ? res.data : null };
  },
  component: function WebsiteRoute() {
    const data = websiteRoute.useLoaderData();
    return <WebsiteScreen data={data.website} />;
  },
});

export const reviewsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "reviews",
  loader: async ({ location }): Promise<{ reviews: ReviewsListDto | null }> => {
    await guardAppChild("page", location);
    const res = await reviewsListFn();
    return { reviews: res.ok ? res.data : null };
  },
  component: function ReviewsRoute() {
    const data = reviewsRoute.useLoaderData();
    return <ReviewsScreen data={data.reviews} />;
  },
});

export const billingRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "billing",
  loader: async ({ location }): Promise<{ overview: BillingOverviewDto | null }> => {
    await guardAppChild("page", location);
    const res = await billingOverviewFn();
    return { overview: res.ok ? res.data : null };
  },
  component: function BillingRoute() {
    const data = billingRoute.useLoaderData();
    return <BillingScreen overview={data.overview} />;
  },
});

function SettingsRouteComponent() {
  const data = settingsRoute.useLoaderData();
  return <SettingsScreen initialSecurity={data.security} />;
}

// iteration 6: staff management + promotions
export const staffRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "staff",
  loader: async ({ location }): Promise<{ staff: StaffListDto | null }> => {
    await guardAppChild("page", location);
    const res = await staffListFn();
    return { staff: res.ok ? res.data : null };
  },
  component: function StaffRoute() {
    const data = staffRoute.useLoaderData();
    return <StaffScreen initial={data.staff} />;
  },
});

export const promotionsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "promotions",
  loader: async ({ location }): Promise<{ promotions: PromotionsListDto | null }> => {
    await guardAppChild("page", location);
    const res = await promotionsListFn();
    return { promotions: res.ok ? res.data : null };
  },
  component: function PromotionsRoute() {
    const data = promotionsRoute.useLoaderData();
    return <PromotionsScreen initial={data.promotions} />;
  },
});

export const settingsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "settings",
  loader: async ({ location }): Promise<{ portal: PortalSessionState; security: SecurityOverviewDto | null }> => {
    const portal = await guardAppChild("page", location);
    const res = await securityOverviewFn();
    return { portal, security: res.ok ? res.data : null };
  },
  component: SettingsRouteComponent,
});

// ---------------------------------------------------------------------------
// tree
// ---------------------------------------------------------------------------

export const marketingTemplatesRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "templates",
  component: MarketingTemplatesScreen,
});

const earningsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "earnings",
  head: () => ({ meta: [{ title: "Earnings — NUMO" }] }),
  component: function EarningsRoute() {
    return <EarningsScreen />;
  },
});

const analyticsRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "analytics",
  head: () => ({ meta: [{ title: "Analytics — NUMO" }] }),
  component: function AnalyticsRoute() {
    return <AnalyticsScreen />;
  },
});

const meetRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "meet",
  head: () => ({ meta: [{ title: "Meet to Connect — NUMO" }] }),
  component: function MeetRoute() {
    return <MeetScreen />;
  },
});

const foundingRoute = createRoute({
  getParentRoute: () => appLayoutRoute,
  path: "founding",
  head: () => ({ meta: [{ title: "Founding 30 — NUMO" }] }),
  component: function FoundingRoute() {
    const portal = appLayoutRoute.useLoaderData();
    const r = (portal.restaurant ?? null) as unknown as { founding_status?: string; founding_slot_number?: number; founding_phase?: number; founding_price_locked_until?: string } | null;
    return <FoundingScreen founding={{ slot: r?.founding_slot_number, status: r?.founding_status, phase: r?.founding_phase, priceLockedUntil: r?.founding_price_locked_until }} />;
  },
});

export const routeTree = rootRoute.addChildren([
  indexRoute,
  authLayoutRoute.addChildren([
    loginRoute,
    registerRoute,
    verifyEmailRoute,
    mfaSetupRoute,
    forgotPasswordRoute,
    resetPasswordRoute,
  ]),
  appLayoutRoute.addChildren([
    dashboardRoute,
    onboardingRoute,
    menuRoute,
    ordersRoute,
    counterRoute,
    waiterRoute,
    tablesRoute,
    kdsRoute,
    websiteRoute,
    reviewsRoute,
    earningsRoute,
    analyticsRoute,
    meetRoute,
    foundingRoute,
    billingRoute,
    settingsRoute,
    staffRoute,
    marketingTemplatesRoute,
    promotionsRoute,
  ]),
]);
