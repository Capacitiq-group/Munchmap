/**
 * CODE-BASED route tree — routes are declared here with createRoute/
 * createRootRoute and composed with addChildren; there is no file-routing
 * codegen in the data path (see README "Routing" for the one generated
 * appeasement file the Start toolchain requires).
 *
 * SSR rule: type-check must always pass, so loaders are plain loaders (no
 * server-function serialization constraints) reading PocketBase directly.
 */
import { z } from "zod";
import { createRootRoute, createRoute, Link, Outlet, Scripts } from "@tanstack/react-router";
import { Card } from "@munchmap/ui";
import { PB_COLLECTIONS } from "@munchmap/types";
import { SiteHeader } from "../components/site-header";
import { HomePage, type HomeLoaderData } from "../pages/home";
import { SearchPage, type SearchLoaderData } from "../pages/search";
import { RestaurantPage, type RestaurantLoaderData } from "../pages/restaurant";
import { OrderStatusPage } from "../pages/order-status";
import { CollectPage } from "../pages/collect";
import { SignInPage } from "../pages/sign-in";
import { RegisterPage } from "../pages/register";
import { getPb } from "../lib/pocketbase";
import { fetchCuisineMap, fetchRestaurantsPage, mapCuisineChips, type BrowseFilters } from "../lib/browse";
import { mapPublicRestaurant, type RawRestaurantRecord } from "../lib/restaurant-mapper";

function RouteError({ error }: { error: unknown }) {
  const message = error instanceof Error ? error.message : String(error ?? "Unknown error");
  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card className="border-red-200">
        <h1 className="font-semibold text-red-700">Something went wrong</h1>
        <p className="mt-2 text-sm text-stone-600">{message}</p>
        <p className="mt-2 text-xs text-stone-400">
          Is PocketBase running at VITE_POCKETBASE_URL? Public screens read it directly.
        </p>
        <Link to="/" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
          Back home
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
        <title>MunchMap — order local</title>
      </head>
      <body className="min-h-screen bg-stone-50 text-stone-900">
        <SiteHeader />
        <Outlet />
        <footer className="border-t border-stone-200 py-6 text-center text-xs text-stone-400">
          MunchMap customer portal — fees and totals are computed server-side.
        </footer>
        <Scripts />
      </body>
    </html>
  );
}

export const rootRoute = createRootRoute({
  component: RootDocument,
  errorComponent: RouteError,
  notFoundComponent: () => (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <Card>
        <h1 className="font-semibold text-stone-800">Page not found</h1>
        <Link to="/" className="mt-2 inline-block text-sm font-medium text-brand hover:underline">
          Back home
        </Link>
      </Card>
    </main>
  ),
});

// ------------------------------------------------------------------ home

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/",
  loader: async (): Promise<HomeLoaderData> => {
    const pb = getPb();
    const cuisines = await pb.collection(PB_COLLECTIONS.cuisines).getFullList({
      filter: "is_active = true",
      sort: "name",
      requestKey: null,
    });
    const cuisineMap = await fetchCuisineMap(pb);
    const featured = await pb.collection(PB_COLLECTIONS.restaurants).getList(1, 6, {
      filter: 'status = "active"',
      sort: "-average_rating",
      expand: "location",
      requestKey: null,
    });
    return {
      cuisines: mapCuisineChips(cuisines),
      featured: featured.items.map((r) =>
        mapPublicRestaurant(r as unknown as RawRestaurantRecord, {
          cuisineNames: cuisineMap.get(String(r.id)) ?? [],
        }),
      ),
    };
  },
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
    const cuisines = await pb.collection(PB_COLLECTIONS.cuisines).getFullList({
      filter: "is_active = true",
      sort: "name",
      requestKey: null,
    });
    const cuisineMap = await fetchCuisineMap(pb);
    const firstPage = await fetchRestaurantsPage(pb, filters, cuisineMap, 1);
    return {
      city,
      filters,
      firstPage,
      cuisines: mapCuisineChips(cuisines),
    };
  },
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

// ------------------------------------------------------------ restaurant

const restaurantRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/restaurant/$slug",
  loader: async ({ params }): Promise<RestaurantLoaderData> => {
    const pb = getPb();
    const record = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getFirstListItem(`slug = "${decodeURIComponent(params.slug).replace(/"/g, "")}"`, {
        expand: "location",
        requestKey: null,
      });
    const cuisineJoins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
      filter: `restaurant = "${record.id}"`,
      expand: "cuisine",
      requestKey: null,
    });
    const cuisineNames = cuisineJoins
      .map((j) => j.expand?.cuisine)
      .filter((c) => c && c.is_active !== false)
      .map((c) => String(c!.name));
    const restaurant = mapPublicRestaurant(record as unknown as RawRestaurantRecord, { cuisineNames });
    const categories = await pb.collection(PB_COLLECTIONS.menuCategories).getFullList({
      filter: `restaurant = "${record.id}" && is_active = true`,
      sort: "display_order",
      requestKey: null,
    });
    const items = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({
      filter: `restaurant = "${record.id}" && is_available = true`,
      requestKey: null,
    });
    return {
      restaurant,
      categories: categories.map((c) => ({ id: String(c.id), name: String(c.name) })),
      items: items.map((item) => ({
        id: String(item.id),
        name: String(item.name ?? ""),
        description: String(item.description ?? ""),
        priceCents: Number(item.price_cents ?? 0),
        isAvailable: Boolean(item.is_available),
        isFeatured: Boolean(item.is_featured),
        dietaryTags: Array.isArray(item.dietary_tags) ? item.dietary_tags.map(String) : [],
        imageUrls: [],
        categoryId: String(item.category ?? ""),
        categoryName: "",
      })),
    };
  },
  component: function Restaurant() {
    const data = restaurantRoute.useLoaderData();
    return <RestaurantPage data={data} />;
  },
  errorComponent: RouteError,
});

// ---------------------------------------------------------- order status

const orderStatusRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/order-status",
  component: OrderStatusPage,
});

// -------------------------------------------------------------- collect

const collectRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/collect/$orderId",
  validateSearch: (search: Record<string, unknown>): { code?: string } => ({
    ...(typeof search.code === "string" ? { code: search.code } : {}),
  }),
  component: function Collect() {
    const { orderId } = collectRoute.useParams();
    const { code } = collectRoute.useSearch();
    return <CollectPage orderId={orderId} code={code ?? ""} />;
  },
});

// ----------------------------------------------------------------- auth

const signInRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/sign-in",
  component: SignInPage,
});

const registerRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: "/register",
  component: RegisterPage,
});

// ------------------------------------------------------------------ tree

export const routeTree = rootRoute.addChildren([
  indexRoute,
  searchRoute,
  restaurantRoute,
  orderStatusRoute,
  collectRoute,
  signInRoute,
  registerRoute,
]);
