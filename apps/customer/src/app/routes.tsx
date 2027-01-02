import { BRAND, BrandFooter } from "@numo/ui";
/**
 * CODE-BASED route tree — routes are declared here with createRoute/
 * createRootRoute and composed with addChildren; there is no file-routing
 * codegen in the data path (see README "Routing" for the one generated
 * appeasement file the Start toolchain requires).
 *
 * SSR rule: type-check must always pass. Domain data flows through server
 * functions (createServerFn) that project to public DTOs server-side — raw
 * records NEVER reach the client. Per-page titles/meta/canonical/robots come
 * from each route's `head()` option, rendered through <HeadContent> in the
 * root document (iteration 3 §11 SEO).
 */
import { z } from "zod";
import { createRootRoute, createRoute, Link, Outlet, Scripts, redirect } from "@tanstack/react-router";
import { Card } from "@numo/ui";
import { SiteHeader } from "../components/site-header";
import { BottomNav } from "../components/bottom-nav";
import { CartDrawer } from "../components/cart-drawer";
import { RootChrome } from "../components/root-chrome";
import { NotFoundPage } from "../components/not-found";
import { PwaBoot, InstallBanner, UpdatePrompt } from "../components/pwa-boot";
import { SupportPage } from "../pages/support";
import { NotificationsPage } from "../pages/notifications";
import { MessagesPage } from "../pages/messages";
import { MessageDetailPage } from "../pages/message-detail";
import { SupportRequestsPage } from "../pages/support-requests";
import { SupportRequestDetailPage } from "../pages/support-request-detail";
import { ForgotPasswordPage } from "../pages/forgot-password";
import { ResetPasswordPage } from "../pages/reset-password";
import { AccountSecurityPage } from "../pages/account-security";
import { VouchersPage } from "../pages/vouchers";
import { MyReviewsPage } from "../pages/my-reviews";
import { VerifyEmailPage } from "../pages/verify-email";
import { HomePage } from "../pages/home";
import { SearchPage, type SearchLoaderData } from "../pages/search";
import { RestaurantPage, type RestaurantLoaderData } from "../pages/restaurant";
import { DiscoverPage, type DiscoverLoaderData } from "../pages/discover";
import { DiscoverCollectionPage } from "../pages/discover-collection";
import { FoodPage } from "../pages/food";
import { GroupOrderPage } from "../pages/group-order";
import { OrderStatusPage } from "../pages/order-status";
import { CreditsPage } from "../pages/credits";
import { FavouritesPage } from "../pages/favourites";
import { AccountPage } from "../pages/account";
import { CollectPage } from "../pages/collect";
import { SignInPage } from "../pages/sign-in";
import { RegisterPage } from "../pages/register";
import { getPb } from "../lib/pocketbase";
import { isSessionExpiredError, sessionExpiredRedirect } from "../lib/routing";
import { fetchCuisineMap, fetchRestaurantsPage, mapCuisineChips, type BrowseFilters } from "../lib/browse";
import { homeDataFn, type HomeData } from "../server/home-data";
import { discoverSearchFn, discoverFacetsFn, parseDiscoverSearch, type DiscoverFilters } from "../server/discover-fns";
import { collectionPageFn, type CollectionPageData } from "../server/collections-fn";
import { fetchPublicRestaurantFn, type PublicRestaurantPageData } from "../server/public-restaurant";
import { allergenExcludedRestaurantIdsFn } from "../server/discover-fns";
import { parseAllergenSelection } from "../lib/allergen-filter";
import { foodPageFn, type FoodPageData } from "../server/food-page";
import { currentCustomerToken } from "../lib/auth";
import { appOrigin } from "../lib/app-origin";
import { canonicalUrl, restaurantJsonLd, menuJsonLd } from "../lib/seo";

function RouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  // Session expiry (iteration 6 §C): server functions throw the typed error
  // when authRefresh 401s — offer the expired=1 sign-in handoff.
  const expiredHref = sessionExpiredRedirect(error);
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card className="border-red-200">
        <h1 className="font-semibold text-red-700">Something went wrong</h1>
        {expiredHref ? (
          <>
            <p className="mt-2 text-sm text-ink-soft-2">Your session expired — sign in again to continue.</p>
            <a
              href={expiredHref}
              className="mt-3 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
            >
              Sign in again
            </a>
          </>
        ) : (
          <>
            <p className="mt-2 text-sm text-ink-soft-2">{message}</p>
            <p className="mt-2 text-xs text-ink-mute">
              Is PocketBase running at VITE_POCKETBASE_URL? Public screens read it directly.
            </p>
          </>
        )}
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
          Back home
        </Link>
      </Card>
    </main>
  );
}

const BASE_ORIGIN = appOrigin();

function RootDocument() {
  return (
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        {/* PWA (iteration-9): manifest + iOS home-screen meta. Push and the
            service worker require HTTPS in production (localhost is exempt). */}
        <meta name="theme_color" content={BRAND.colors.pennBlue} />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="apple-touch-icon" href="/icons/icon-192.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-status-bar-style" content="black-translucent" />
        <meta name="apple-mobile-web-app-title" content="NUMO" />
        <HeadContentTags />
      </head>
      <body className="min-h-screen bg-wash pb-16 text-ink md:pb-0">
        <SiteHeader />
        <Outlet />
        <BrandFooter note="NUMO customer portal — fees and totals are computed server-side." />
        {/* Persistent mobile bottom nav (§34) + the ONE global cart drawer
            (§33/§35) + environment-gated analytics (§40). */}
        <BottomNav />
        <RootChrome />
        <PwaBoot />
        <InstallBanner />
        <UpdatePrompt />
        <Scripts />
      </body>
    </html>
  );
}

// Renders route-managed head tags (title/meta/links) from the code-based
// route tree.
import { HeadContent } from "@tanstack/react-router";

function HeadContentTags() {
  return <HeadContent />;
}

export const rootRoute = createRootRoute({
  component: RootDocument,
  errorComponent: RouteError,
  head: () => ({
    meta: [
      { title: "NUMO — order local" },
      { name: "description", content: "Order from South Africa's local kitchens — delivery, collection and group orders with server-computed fees." },
    ],
  }),
  notFoundComponent: NotFoundPage,
});

// ------------------------------------------------------------------ home

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: async (): Promise<HomeData> => {
    return homeDataFn({ data: { ...(currentCustomerToken() ? { token: currentCustomerToken()! } : {}) } });
  },
  head: ({ loaderData }: { loaderData?: HomeData }) => ({
    meta: [
      { title: "NUMO — order from local kitchens near you" },
      {
        name: "description",
        content: "Browse South African kitchens by cuisine and city, grab active deals, and check out with server-computed fees.",
      },
      ...(loaderData?.activeOrder
        ? [{ name: "robots", content: "noindex" }]
        : []),
    ],
  }),
  component: function Home() {
    const data = indexRoute.useLoaderData();
    return <HomePage data={data} />;
  },
  errorComponent: RouteError,
});

// ---------------------------------------------------------------- search

const searchParamsSchema = z.object({
  cuisine: z.string().optional(),
  q: z.string().optional(),
  sort: z.enum(["rating", "delivery", "prep"]).optional(),
  // Exclude-allergens (iteration 6 §B2): GET form repeats the param; the
  // loader resolves the exclusion server-side via the allergen helper fn.
  excludeAllergens: z.union([z.string(), z.array(z.string())]).optional(),
});

export type SearchParams = z.infer<typeof searchParamsSchema>;

const searchRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/search/$city",
  validateSearch: (search: Record<string, unknown>): SearchParams => {
    const parsed = searchParamsSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ params, location }): Promise<SearchLoaderData> => {
    const city = decodeURIComponent(params.city);
    const search: SearchParams = location.search;
    const filters: BrowseFilters = {
      city,
      sort: search.sort ?? "rating",
      ...(search.cuisine ? { cuisine: search.cuisine } : {}),
      ...(search.q ? { q: search.q } : {}),
    };
    const pb = getPb();
    const cuisines = await pb.collection("cuisines").getFullList({
      filter: "is_active = true",
      sort: "name",
      requestKey: null,
    });
    const cuisineMap = await fetchCuisineMap(pb);
    const firstPage = await fetchRestaurantsPage(pb, filters, cuisineMap, 1);
    // Allergen exclusion is resolved SERVER-SIDE (menu_items.allergens are
    // not customer-readable per-row at scale) and passed as id list.
    const allergenParam = Array.isArray(search.excludeAllergens)
      ? search.excludeAllergens.join(",")
      : search.excludeAllergens;
    const excludeAllergens = parseAllergenSelection(allergenParam).join(",");
    const excludedRestaurantIds = excludeAllergens
      ? await allergenExcludedRestaurantIdsFn({ data: { allergens: excludeAllergens } })
      : [];
    return {
      city,
      filters,
      firstPage,
      cuisines: mapCuisineChips(cuisines),
      excludedRestaurantIds,
      excludeAllergens,
    };
  },
  head: ({ params }: { params?: { city?: string } }) => ({
    meta: [
      { title: `Restaurants in ${params?.city ?? "South Africa"} — NUMO search` },
      { name: "robots", content: "noindex" },
    ],
  }),
  component: function Search() {
    const data = searchRoute.useLoaderData();
    // Re-key on filters so "Load more" state resets when filters change.
    return (
      <SearchPage
        key={`${data.city}|${data.filters.cuisine ?? ""}|${data.filters.q ?? ""}|${data.filters.sort}`}
        data={data}
      />
    );
  },
  errorComponent: RouteError,
});

// -------------------------------------------------------------- discover

const discoverRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/discover",
  validateSearch: (search: Record<string, unknown>): DiscoverFilters => parseDiscoverSearch(search),
  loaderDeps: ({ search }) => ({ search }),
  loader: async ({ location }): Promise<DiscoverLoaderData> => {
    const filters = location.search as DiscoverFilters;
    const [initial, facets] = await Promise.all([
      discoverSearchFn({ data: filters }),
      discoverFacetsFn(),
    ]);
    return { initial, filters, facets: { areas: facets.areas } };
  },
  head: () => ({
    meta: [
      { title: "Discover kitchens across South Africa — NUMO" },
      { name: "description", content: "Editorial picks: local favourites, hidden gems, deals and more — filter by area, cuisine, price and fulfilment." },
      { name: "robots", content: "noindex, follow" },
    ],
  }),
  component: function Discover() {
    const data = discoverRoute.useLoaderData();
    return <DiscoverPage key={JSON.stringify(discoverRoute.useSearch())} data={data} />;
  },
  errorComponent: RouteError,
});

// ----------------------------------------------- curated collection pages

const discoverCollectionRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/discover/$collection",
  loader: async ({ params }): Promise<CollectionPageData> => {
    return collectionPageFn({ data: { collectionId: decodeURIComponent(params.collection) } });
  },
  head: ({ loaderData }: { loaderData?: CollectionPageData }) => {
    const title = loaderData?.found
      ? `${loaderData.definition.title} — curated by NUMO`
      : "Collection not found — NUMO";
    const path = `/discover/${loaderData?.definition.id ?? ""}`;
    return {
      meta: [
        { title },
        {
          name: "description",
          content:
            loaderData?.found && loaderData.definition.description
              ? loaderData.definition.description
              : "Curated restaurant collections on NUMO.",
        },
        ...(loaderData?.found && loaderData.restaurants.length > 0
          ? []
          : [{ name: "robots", content: "noindex" }]),
      ],
      links: loaderData?.found ? [{ rel: "canonical", href: canonicalUrl(BASE_ORIGIN, path) }] : [],
    };
  },
  component: function DiscoverCollection() {
    const data = discoverCollectionRoute.useLoaderData();
    // Unknown collection -> friendly 404 (head already noindexes it).
    if (!data.found) return <NotFoundPage />;
    return <DiscoverCollectionPage data={data} />;
  },
  errorComponent: RouteError,
});

// ------------------------------------------- public restaurant (SSR, SEO)

const publicRestaurantRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/restaurants/$slug",
  loader: async ({ params }): Promise<PublicRestaurantPageData> => {
    const slug = decodeURIComponent(params.slug);
    const data = await fetchPublicRestaurantFn({ data: { slug } });
    // 301 redirect: stale slug (old slug / record id) -> current canonical.
    if (data.found && data.slugIsStale && data.canonicalSlug) {
      throw redirect({
        to: "/restaurants/$slug",
        params: { slug: data.canonicalSlug },
        statusCode: 301,
      });
    }
    return data;
  },
  head: ({ loaderData }: { loaderData?: PublicRestaurantPageData }) => {
    const r = loaderData?.restaurant;
    const indexable = loaderData?.indexation?.indexable === true && loaderData.found;
    return {
      meta: [
        {
          title: r ? `${r.name} — order online on NUMO` : "Restaurant not found — NUMO",
        },
        {
          name: "description",
          content: r
            ? r.description || `Order from ${r.name}${r.city ? ` in ${r.city}` : ""} on NUMO — delivery, collection and group orders.`
            : "Restaurant not found on NUMO.",
        },
        { name: "robots", content: indexable ? "index, follow" : "noindex, nofollow" },
      ],
      links: r ? [{ rel: "canonical", href: canonicalUrl(BASE_ORIGIN, `/restaurants/${r.slug}`) }] : [],
    };
  },
  component: function PublicRestaurant() {
    const data = publicRestaurantRoute.useLoaderData();
    const r = data.restaurant;
    const origin = BASE_ORIGIN;
    // Deep-link safety (iteration 6 §C): unknown slug -> friendly 404.
    if (!r) return <NotFoundPage />;
    return (
      <>
        {r ? (
          <script
            type="application/ld+json"
            // Restaurant + LocalBusiness graph (iteration 3 §11)
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(
                restaurantJsonLd({
                  restaurant: r,
                  origin,
                  imageUrl: r.coverImageUrl ?? r.logoUrl,
                  menuPriceRangeCents: (() => {
                    const prices = data.items.map((i) => i.priceCents).filter((p) => p > 0);
                    return prices.length > 0 ? { min: Math.min(...prices), max: Math.max(...prices) } : undefined;
                  })(),
                }),
              ),
            }}
          />
        ) : null}
        {r && data.categories.length > 0 ? (
          <script
            type="application/ld+json"
            // Menu structured data with Product per dish row
            dangerouslySetInnerHTML={{
              __html: JSON.stringify(menuJsonLd({ restaurant: r, origin, categories: data.categories, items: data.items })),
            }}
          />
        ) : null}
        <RestaurantPage data={data} />
      </>
    );
  },
  errorComponent: RouteError,
});

// --------------------------------------------------- food SEO pages (SSR)

const foodRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/food/$cuisine/$area",
  loader: async ({ params }): Promise<FoodPageData> => {
    return foodPageFn({
      data: { cuisine: params.cuisine, area: params.area },
    });
  },
  head: ({ loaderData }: { loaderData?: FoodPageData }) => {
    const path = `/food/${loaderData?.cuisineSlug ?? ""}/${loaderData?.area ?? ""}`;
    const supplyTitle = loaderData?.hasSupply
      ? `${loaderData.cuisineName} delivery in ${loaderData.area} — NUMO`
      : `${loaderData?.cuisineName ?? "Cuisine"} in ${loaderData?.area ?? "area"} — coming soon`;
    return {
      meta: [
        { title: supplyTitle },
        {
          name: "description",
          content: loaderData?.hasSupply
            ? `Order ${loaderData.cuisineName.toLowerCase()} from live kitchens in ${loaderData.area} on NUMO.`
            : `Find ${loaderData?.cuisineName?.toLowerCase() ?? "food"} in ${loaderData?.area ?? "your area"} on NUMO.`,
        },
        // Rendered only with real supply; empty pages are noindex.
        { name: "robots", content: loaderData?.hasSupply ? "index, follow" : "noindex, nofollow" },
      ],
      links: loaderData?.hasSupply ? [{ rel: "canonical", href: canonicalUrl(BASE_ORIGIN, path) }] : [],
    };
  },
  component: function Food() {
    const data = foodRoute.useLoaderData();
    return <FoodPage data={data} />;
  },
  errorComponent: RouteError,
});

// ------------------------------------------------------------ restaurant

const restaurantRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/restaurant/$slug",
  // ?checkout=1 (iteration-12 §4): the cart drawer routes here to open the
  // checkout panel for this restaurant directly.
  validateSearch: (search: Record<string, unknown>): { checkout?: string } => ({
    ...(search.checkout === "1" ? { checkout: "1" } : {}),
  }),
  loader: async ({ params }): Promise<RestaurantLoaderData> => {
    const slug = decodeURIComponent(params.slug);
    const data = await fetchPublicRestaurantFn({ data: { slug } });
    // Iteration 6 §C: unknown slugs render the friendly 404 (no redirect).
    // The canonical public URL is /restaurants/{slug} — 301 stale slugs.
    if (data.slugIsStale && data.canonicalSlug) {
      throw redirect({
        to: "/restaurants/$slug",
        params: { slug: data.canonicalSlug },
        statusCode: 301,
      });
    }
    return data as RestaurantLoaderData;
  },
  head: ({ loaderData }: { loaderData?: PublicRestaurantPageData }) => ({
    meta: [
      { title: loaderData?.restaurant ? `${loaderData.restaurant.name} — order on NUMO` : "Restaurant — NUMO" },
      { name: "robots", content: "noindex" },
    ],
    links: loaderData?.restaurant
      ? [{ rel: "canonical", href: canonicalUrl(BASE_ORIGIN, `/restaurants/${loaderData.restaurant.slug}`) }]
      : [],
  }),
  component: function Restaurant() {
    const data = restaurantRoute.useLoaderData();
    if (!data.found || !data.restaurant) return <NotFoundPage />;
    return <RestaurantPage data={data} />;
  },
  errorComponent: RouteError,
});

// ------------------------------------------------------------ group order

const groupOrderRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/group/$orderId",
  head: () => ({
    meta: [{ title: "Group order — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: function GroupOrder() {
    const { orderId } = groupOrderRoute.useParams();
    return <GroupOrderPage orderId={orderId} />;
  },
  errorComponent: RouteError,
});

// ---------------------------------------------------------- order status

const orderStatusRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order-status",
  head: () => ({
    meta: [{ title: "My orders — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: OrderStatusPage,
});

// --------------------------------------------------------------- credits

const creditsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/credits",
  head: () => ({
    meta: [{ title: "Numo Credits — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: CreditsPage,
});

// ------------------------------------------------------------ favourites

const favouritesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/favourites",
  head: () => ({
    meta: [{ title: "Favourites — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: FavouritesPage,
});

// --------------------------------------------------------------- account

const accountRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account",
  head: () => ({
    meta: [{ title: "Account — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: AccountPage,
});

// -------------------------------------------------------------- collect

const collectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/collect/$orderId",
  validateSearch: (search: Record<string, unknown>): { code?: string } => ({
    // Coerce explicitly: the router's search parsing hands numeric-looking
    // values through as numbers, and the serverFn validator requires a
    // string — numeric collection codes like "1041" failed validation.
    ...(search.code != null ? { code: String(search.code) } : {}),
  }),
  head: () => ({
    meta: [{ title: "Counter collection — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: function Collect() {
    const { orderId } = collectRoute.useParams();
    const { code } = collectRoute.useSearch();
    return <CollectPage orderId={orderId} code={code ?? ""} />;
  },
});

// ----------------------------------------------------------------- auth

const signInSearchSchema = z.object({
  returnTo: z.string().optional(),
  expired: z.string().optional(),
});

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  validateSearch: (search: Record<string, unknown>): { returnTo?: string; expired?: string } => {
    const parsed = signInSearchSchema.safeParse(search);
    return parsed.success ? parsed.data : {};
  },
  head: () => ({
    meta: [{ title: "Sign in — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: SignInPage,
});

const supportRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/support",
  head: () => ({
    meta: [{ title: "Support — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: SupportPage,
  errorComponent: RouteError,
});

const notificationsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/notifications",
  head: () => ({
    meta: [{ title: "Notifications — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: NotificationsPage,
  errorComponent: RouteError,
});

const messagesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/messages",
  head: () => ({ meta: [{ title: "Messages — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: MessagesPage,
  errorComponent: RouteError,
});

const messageDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/messages/$id",
  head: () => ({ meta: [{ title: "Message — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: MessageDetailPage,
  errorComponent: RouteError,
});

const supportRequestsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/support-requests",
  head: () => ({ meta: [{ title: "My support requests — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: SupportRequestsPage,
  errorComponent: RouteError,
});

const supportRequestDetailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/support-requests/$id",
  head: () => ({ meta: [{ title: "Support request — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: SupportRequestDetailPage,
  errorComponent: RouteError,
});

const forgotPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/forgot-password",
  head: () => ({ meta: [{ title: "Forgot password — NUMO" }] }),
  component: ForgotPasswordPage,
  errorComponent: RouteError,
});

const resetPasswordRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/reset-password",
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    ...(typeof search.token === "string" ? { token: String(search.token) } : {}),
  }),
  head: () => ({ meta: [{ title: "Reset password — NUMO" }] }),
  component: ResetPasswordPage,
  errorComponent: RouteError,
});

const accountSecurityRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/account/security",
  head: () => ({ meta: [{ title: "Account security — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: AccountSecurityPage,
  errorComponent: RouteError,
});

const vouchersRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/vouchers",
  head: () => ({ meta: [{ title: "Vouchers — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: VouchersPage,
  errorComponent: RouteError,
});

const myReviewsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/my-reviews",
  head: () => ({ meta: [{ title: "My reviews — NUMO" }, { name: "robots", content: "noindex" }] }),
  component: MyReviewsPage,
  errorComponent: RouteError,
});

const verifyEmailRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/verify-email",
  validateSearch: (search: Record<string, unknown>): { token?: string } => ({
    ...(typeof search.token === "string" ? { token: String(search.token) } : {}),
  }),
  head: () => ({ meta: [{ title: "Verify email — NUMO" }] }),
  component: VerifyEmailPage,
  errorComponent: RouteError,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  head: () => ({
    meta: [{ title: "Create an account — NUMO" }, { name: "robots", content: "noindex" }],
  }),
  component: RegisterPage,
});

// ------------------------------------------------------------------ tree

export const routeTree = rootRoute.addChildren([
  indexRoute,
  searchRoute,
  discoverRoute,
  discoverCollectionRoute,
  publicRestaurantRoute,
  foodRoute,
  restaurantRoute,
  groupOrderRoute,
  orderStatusRoute,
  creditsRoute,
  favouritesRoute,
  accountRoute,
  collectRoute,
  signInRoute,
  registerRoute,
  supportRoute,
      notificationsRoute,
      messagesRoute,
      messageDetailRoute,
      supportRequestsRoute,
      supportRequestDetailRoute,
      forgotPasswordRoute,
      resetPasswordRoute,
      accountSecurityRoute,
      vouchersRoute,
      myReviewsRoute,
      verifyEmailRoute,
]);
