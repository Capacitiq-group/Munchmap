import { useState } from "react";
import { Card } from "@munchmap/ui";
import type { BrowseFilters, BrowsePage, CuisineChip } from "../lib/browse";
import { RestaurantCard } from "../components/restaurant-card";

const SORT_OPTIONS: Array<{ value: BrowseFilters["sort"]; label: string }> = [
  { value: "rating", label: "Top rated" },
  { value: "delivery", label: "Cheapest delivery" },
  { value: "prep", label: "Fastest prep" },
];

export interface SearchLoaderData {
  city: string;
  filters: BrowseFilters;
  firstPage: BrowsePage;
  cuisines: CuisineChip[];
}

export function SearchPage({ data }: { data: SearchLoaderData }) {
  const [page, setPage] = useState<BrowsePage>(data.firstPage);
  const [loadingMore, setLoadingMore] = useState(false);

  async function loadMore() {
    setLoadingMore(true);
    try {
      // The route component is keyed by filters, so this closure always
      // matches the current search; fetch the next page client-side.
      const { fetchRestaurantsPage } = await import("../lib/browse");
      const { getPb } = await import("../lib/pocketbase");
      const next = await fetchRestaurantsPage(getPb(), data.filters, new Map(), page.page + 1);
      // Cuisine filtering is client-side (see loader), so re-apply it here.
      const filtered = next.restaurants.filter((r) =>
        data.filters.cuisine ? r.cuisines.some((c) => c.toLowerCase() === data.filters.cuisine!.toLowerCase()) : true,
      );
      setPage({
        restaurants: [...page.restaurants, ...filtered],
        total: next.total,
        page: next.page,
        hasMore: next.hasMore,
      });
    } finally {
      setLoadingMore(false);
    }
  }

  const activeCuisineChips = data.cuisines;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">
        Restaurants {data.city !== "all" ? `in ${data.city}` : "near you"}
      </h1>
      <p className="mt-1 text-sm text-stone-500">
        {page.restaurants.length} shown{page.total > page.restaurants.length ? ` of ${page.total}` : ""}
      </p>

      <div className="mt-5 flex flex-col gap-4">
        <div className="flex flex-wrap gap-2">
          {activeCuisineChips.map((c) => (
            <a
              key={c.slug}
              href={`?cuisine=${c.name === data.filters.cuisine ? "" : encodeURIComponent(c.name)}`}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                c.name === data.filters.cuisine
                  ? "bg-brand text-white"
                  : "border border-stone-300 bg-white text-stone-700 hover:border-brand"
              }`}
            >
              {c.name}
            </a>
          ))}
        </div>

        <form action="" method="get" className="flex flex-wrap items-center gap-3">
          {data.filters.cuisine ? <input type="hidden" name="cuisine" value={data.filters.cuisine} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={data.filters.q ?? ""}
            placeholder="Search by name…"
            className="w-full max-w-xs rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-brand"
          />
          <select
            name="sort"
            defaultValue={data.filters.sort}
            className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
          >
            {SORT_OPTIONS.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
          <button
            type="submit"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
          >
            Apply
          </button>
        </form>
      </div>

      <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {page.restaurants.map((r) => (
          <RestaurantCard key={r.id} restaurant={r} />
        ))}
      </div>

      {page.restaurants.length === 0 ? (
        <Card className="mt-6">
          <p className="text-sm text-stone-500">
            No restaurants match these filters yet. Try another city or cuisine.
          </p>
        </Card>
      ) : null}

      {page.hasMore ? (
        <div className="mt-6 text-center">
          <button
            type="button"
            onClick={loadMore}
            disabled={loadingMore}
            className="rounded-lg border border-stone-300 bg-white px-6 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50 disabled:opacity-50"
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        </div>
      ) : null}
    </main>
  );
}
