import { useState } from "react";
import { Card } from "@numo/ui";
import type { BrowseFilters, BrowsePage, CuisineChip } from "../lib/browse";
import { RestaurantCard } from "../components/restaurant-card";
import { EmptyResults } from "../components/empty-state";
import { ALLERGEN_VALUES, ALLERGEN_LABELS, type AllergenValue } from "../lib/allergens";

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
  /** Restaurant ids excluded by the allergen filter (server-resolved). */
  excludedRestaurantIds: string[];
  /** Comma-joined allergen selection, "" when none. */
  excludeAllergens: string;
}

export function SearchPage({ data }: { data: SearchLoaderData }) {
  const [page, setPage] = useState<BrowsePage>(() => ({
    ...data.firstPage,
    restaurants: data.firstPage.restaurants.filter((r) => !data.excludedRestaurantIds.includes(r.id)),
  }));
  const [loadingMore, setLoadingMore] = useState(false);
  const excluded = data.excludedRestaurantIds;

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
        restaurants: [...page.restaurants, ...filtered.filter((r) => !excluded.includes(r.id))],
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
                  : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
              }`}
            >
              {c.name}
            </a>
          ))}
        </div>

        {/* Exclude allergens (iteration 6 §B2) — GET form, repeated params;
            the route loader resolves the exclusion server-side. */}
        <details className="rounded-xl border border-stone-200 bg-white p-3" data-allergen-filter={true}>
          <summary className="cursor-pointer text-sm font-medium text-stone-700">
            Exclude allergens{data.excludeAllergens ? ` (${data.excludeAllergens.split(",").filter(Boolean).length} selected)` : ""}
          </summary>
          <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-7">
            {ALLERGEN_VALUES.map((a: AllergenValue) => {
              const selected = data.excludeAllergens.split(",").filter(Boolean) as AllergenValue[];
              return (
                <label key={a} className="flex items-center gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    name="excludeAllergens"
                    value={a}
                    defaultChecked={selected.includes(a)}
                  />
                  {ALLERGEN_LABELS[a]}
                </label>
              );
            })}
          </div>
        </details>

        <form action="" method="get" className="flex flex-wrap items-center gap-3">
          {data.filters.cuisine ? <input type="hidden" name="cuisine" value={data.filters.cuisine} /> : null}
          {data.filters.q ? <input type="hidden" name="q" value={data.filters.q} /> : null}
          <input
            type="search"
            name="q"
            defaultValue={data.filters.q ?? ""}
            placeholder="Search by name…"
            className="w-full max-w-xs rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#FF4000]"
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

      {page.restaurants.length === 0 ? <div className="mt-6"><EmptyResults /></div> : null}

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
