import { BrandFooter } from "@numo/ui";
/**
 * CODE-BASED route tree for the staff console (no file-routing codegen in
 * the data path). All privileged data flows through server functions that
 * re-verify the staff role; loaders are not used for authed data — pages
 * fetch client-side with the staff token.
 */
import { createRootRoute, createRoute, Link, Outlet, Scripts } from "@tanstack/react-router";
import { Card } from "@numo/ui";
import { SiteHeader } from "../components/site-header";
import { PwaBoot } from "../components/pwa-boot";
import { LoginPage } from "../pages/login";
import { DashboardPage } from "../pages/dashboard";
import { RestaurantDetailPage } from "../pages/restaurant-detail";
import { RefundsPage } from "../pages/refunds";
import { ReportsPage } from "../pages/reports";
import { AbuseAppealsPage } from "../pages/abuse-appeals";
import { FeeReportPage } from "../pages/fee-report";
import { ChampionCreditsPage } from "../pages/champion-credits";
import { CreditsDashboardPage } from "../pages/credits-dashboard";
import { SubscriptionsPage } from "../pages/subscriptions";
import { VouchersPromotionsPage } from "../pages/vouchers-promotions";
import { UsersPage } from "../pages/users";
import { DisputesPage } from "../pages/disputes";
import { SupportPage } from "../pages/support";
import { LeadsPage } from "../pages/leads";
import { TemplatesPage } from "../pages/templates";

function RouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  return (
    <main className="page page-narrow">
      <Card className="border-red-200">
        <h1 className="font-semibold text-red-700">Something went wrong</h1>
        <p className="mt-2 text-sm text-stone-600">{message}</p>
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-ink hover:underline">
          Back to queue
        </Link>
      </Card>
    </main>
  );
}

function RootDocument() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>NUMO Staff Console</title>
        {/* PWA (iteration-9): manifest + iOS home-screen meta. The service
            worker and push require HTTPS in production (localhost is exempt). */}
        <meta name="theme_color" content="#0A1045" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="NUMO Admin" />
      </head>
      <body className="min-h-screen bg-stone-50 text-stone-900">
        <SiteHeader />
        <Outlet />
        <BrandFooter note="NUMO staff console — every operation is re-authorised server-side." />
        <PwaBoot />
        <Scripts />
      </body>
    </html>
  );
}

export const rootRoute = createRootRoute({
  component: RootDocument,
  errorComponent: RouteError,
  notFoundComponent: () => (
    <main className="page page-narrow">
      <Card>
        <h1 className="font-semibold text-stone-800">Page not found</h1>
        <Link to="/" className="mt-2 inline-block text-sm font-medium text-ink hover:underline">
          Back to queue
        </Link>
      </Card>
    </main>
  ),
});

const loginRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/login",
  validateSearch: (search: Record<string, unknown>): { returnTo?: string; notice?: string } => ({
    returnTo: typeof search.returnTo === "string" ? search.returnTo : undefined,
    notice: typeof search.notice === "string" ? search.notice : undefined,
  }),
  component: LoginPage,
});

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  component: DashboardPage,
});

const restaurantReviewRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/restaurants/$id",
  component: function RestaurantDetail() {
    const { id } = restaurantReviewRoute.useParams();
    return <RestaurantDetailPage restaurantId={id} />;
  },
  errorComponent: RouteError,
});

const usersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/users",
  component: UsersPage,
});

const disputesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/disputes",
  component: DisputesPage,
});

const supportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/support",
  component: SupportPage,
});

const leadsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/leads",
  component: LeadsPage,
});

const templatesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/templates",
  component: TemplatesPage,
});

const refundsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/refunds",
  component: RefundsPage,
});

const reportsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reports",
  component: ReportsPage,
});

const abuseAppealsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/abuse-appeals",
  component: AbuseAppealsPage,
});

const feeReportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/fee-report",
  component: FeeReportPage,
});

const championCreditsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/champion-credits",
  component: ChampionCreditsPage,
});

const creditsDashboardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/credits-dashboard",
  component: CreditsDashboardPage,
});

const subscriptionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/subscriptions",
  component: SubscriptionsPage,
});

const vouchersPromotionsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vouchers-promotions",
  component: VouchersPromotionsPage,
});

export const routeTree = rootRoute.addChildren([
  loginRoute,
  indexRoute,
  restaurantReviewRoute,
  refundsRoute,
  reportsRoute,
  abuseAppealsRoute,
  feeReportRoute,
  championCreditsRoute,
  creditsDashboardRoute,
  subscriptionsRoute,
  vouchersPromotionsRoute,
  usersRoute,
  disputesRoute,
  supportRoute,
  leadsRoute,
  templatesRoute,
]);
