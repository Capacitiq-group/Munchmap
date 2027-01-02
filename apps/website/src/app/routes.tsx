import { BRAND } from "@numo/ui";
/**
 * CODE-BASED route tree for the marketing site — routes are declared here
 * with createRoute/createRootRoute and composed with addChildren; there is
 * no file-routing codegen in the data path.
 *
 * SSR rule: every route ships a unique title + meta description + OG/Twitter
 * + canonical through its head() (rendered via <HeadContent> in the root
 * document). JSON-LD: Organization + WebSite on /, Product/Offer per plan on
 * /pricing and /for-restaurants. All forms post to server functions — the
 * website_leads collection accepts no public writes.
 */
import { createRootRoute, createRoute, HeadContent, Link, Outlet, Scripts } from "@tanstack/react-router";
import { SiteHeader } from "../components/site-header";
import { SiteFooter } from "../components/site-footer";
import { LandingPage } from "../pages/landing";
import { ForRestaurantsPage } from "../pages/for-restaurants";
import { PricingPage } from "../pages/pricing";
import { HowItWorksPage } from "../pages/how-it-works";
import { ContactPage } from "../pages/contact";
import { WaitlistPage } from "../pages/waitlist";
import { LegalPage } from "../pages/legal";
import { featuredRestaurantsFn, type FeaturedData } from "../server/restaurants";
import { legalDocFn } from "../server/legal";
import type { LegalDoc } from "../lib/legal-docs";
import { organizationJsonLd, pageHead, pricingJsonLd } from "../lib/seo";
import { planOfferJsonLd, PLANS } from "../lib/plans";
import { siteOrigin } from "../lib/site";

function RouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <div className="rounded-xl border border-red-200 bg-white p-5">
        <h1 className="font-semibold text-red-700">Something went wrong</h1>
        <p className="mt-2 text-sm text-ink-soft-2">{message}</p>
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
          Back home
        </Link>
      </div>
    </main>
  );
}

function NotFound() {
  return (
    <main className="mx-auto max-w-2xl px-4 py-16 text-center">
      <h1 className="font-display text-5xl font-bold text-brand">404</h1>
      <p className="mt-3 text-sm text-ink-soft-2">That page doesn't exist — the kitchen may have moved.</p>
      <Link to="/" className="mt-4 inline-block rounded-lg bg-brand px-5 py-2.5 text-sm font-medium text-white hover:bg-brand-dark">
        Back home
      </Link>
    </main>
  );
}

function RootDocument() {
  return (
    <html lang="en-ZA">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <meta name="theme_color" content={BRAND.colors.pennBlue} />
        <HeadContent />
      </head>
      <body className="min-h-screen bg-cream text-ink">
        <SiteHeader />
        <Outlet />
        <SiteFooter />
        <Scripts />
      </body>
    </html>
  );
}

export const rootRoute = createRootRoute({
  component: RootDocument,
  errorComponent: RouteError,
  notFoundComponent: NotFound,
  head: () => ({
    meta: [
      { title: "NUMO — Local food, fair to restaurants." },
      {
        name: "description",
        content:
          "Order from South Africa's independent kitchens at in-store prices. Restaurants keep 100% of food revenue — NUMO charges a subscription, not commission.",
      },
    ],
  }),
});

// ------------------------------------------------------------------ home

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: async (): Promise<FeaturedData> => {
    try {
      return await featuredRestaurantsFn();
    } catch {
      return { found: false, restaurants: [] };
    }
  },
  head: () =>
    pageHead({
      title: "NUMO — Local food, fair to restaurants.",
      description:
        "Order collection and delivery from independent South African kitchens at in-store prices. No commission on food, no service fees on individual orders.",
      path: "/",
    }),
  component: function Home() {
    const featured = indexRoute.useLoaderData();
    return (
      <>
        <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(organizationJsonLd(siteOrigin())) }} />
        <LandingPage featured={featured} />
      </>
    );
  },
  errorComponent: RouteError,
});

// ------------------------------------------------------- for restaurants

const forRestaurantsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/for-restaurants",
  head: () =>
    pageHead({
      title: "List your restaurant on NUMO — 0% commission, R399/month",
      description:
        "Menu management, live order queue, KDS, QR table service, counter orders, mini-website templates and Busy Mode. Starter R399/mo available now — 0% food commission, no setup fee.",
      path: "/for-restaurants",
    }),
  component: function ForRestaurants() {
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingJsonLd(PLANS.map((p) => planOfferJsonLd(p, siteOrigin())), siteOrigin())) }}
        />
        <ForRestaurantsPage />
      </>
    );
  },
  errorComponent: RouteError,
});

// --------------------------------------------------------------- pricing

const pricingRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/pricing",
  head: () =>
    pageHead({
      title: "NUMO pricing — Starter R399/mo, zero commission",
      description:
        "Simple monthly restaurant subscriptions: Starter R399 (available), Growth R799 and Business R1,499 (coming soon). 0% food commission, no individual service fee, no setup fee.",
      path: "/pricing",
    }),
  component: function Pricing() {
    return (
      <>
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{ __html: JSON.stringify(pricingJsonLd(PLANS.map((p) => planOfferJsonLd(p, siteOrigin())), siteOrigin())) }}
        />
        <PricingPage />
      </>
    );
  },
  errorComponent: RouteError,
});

// --------------------------------------------------------- how it works

const howItWorksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/how-it-works",
  head: () =>
    pageHead({
      title: "How NUMO works — for customers and restaurants",
      description:
        "The customer and restaurant journeys, the collection lifecycle, Busy Mode honesty, Meet to Connect and group orders — explained end to end.",
      path: "/how-it-works",
    }),
  component: HowItWorksPage,
  errorComponent: RouteError,
});

// -------------------------------------------------------------- contact

const contactRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/contact",
  head: () =>
    pageHead({
      title: "Contact NUMO",
      description:
        "Questions about orders, listings or our policies — reach NUMO support and privacy contacts, or send a message through the form.",
      path: "/contact",
    }),
  component: ContactPage,
  errorComponent: RouteError,
});

// -------------------------------------------------------------- waitlist

const waitlistRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/waitlist",
  head: () =>
    pageHead({
      title: "NUMO customer waitlist — early access",
      description:
        "NUMO is opening city by city. Join the waitlist for early access and welcome credits when your area launches.",
      path: "/waitlist",
    }),
  component: WaitlistPage,
  errorComponent: RouteError,
});

// ---------------------------------------------------------------- legal

function legalRouteFor(slug: LegalDoc["slug"], title: string, description: string) {
  const route = createRoute({
    getParentRoute: () => rootRoute,
    path: `/legal/${slug}`,
    loader: async (): Promise<LegalDoc> => legalDocFn({ data: { slug } }),
    head: ({ loaderData }: { loaderData?: LegalDoc }) =>
      pageHead({
        title: loaderData?.lastUpdated ? `${title} — NUMO (draft)` : `${title} — NUMO`,
        description,
        path: `/legal/${slug}`,
      }),
    component: function Legal() {
      const doc = route.useLoaderData();
      return <LegalPage doc={doc} />;
    },
    errorComponent: RouteError,
  });
  return route;
}

const legalTermsRoute = legalRouteFor(
  "terms",
  "Terms of Service",
  "The NUMO marketplace and restaurant portal terms of service — draft for legal review.",
);
const legalPrivacyRoute = legalRouteFor(
  "privacy",
  "Privacy Policy",
  "How NUMO collects, uses and protects personal information (POPIA) — draft for legal review.",
);
const legalPaiaRoute = legalRouteFor(
  "paia",
  "PAIA Manual",
  "NUMO's Promotion of Access to Information Act section 51 manual — draft for legal review.",
);
const legalRefundRoute = legalRouteFor(
  "refund",
  "Refund & Dispute Policy",
  "How NUMO handles refunds, disputes and chargebacks — draft for legal review.",
);

// ------------------------------------------------------------------ tree

export const routeTree = rootRoute.addChildren([
  indexRoute,
  forRestaurantsRoute,
  pricingRoute,
  howItWorksRoute,
  contactRoute,
  waitlistRoute,
  legalTermsRoute,
  legalPrivacyRoute,
  legalPaiaRoute,
  legalRefundRoute,
]);
