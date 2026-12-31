/**
 * Discover (iteration 3 §2): editorial photo grid with URL-param filters
 * (area, cuisine taxonomy, price band, delivery/collection, min rating,
 * promotions-only, availability). Favourites hearts live in localStorage.
 */
import { useEffect, useState } from "react";
import { useNavigate, useRouter } from "@tanstack/react-router";
import { Card } from "@munchmap/ui";
import { PhotoCard } from "../components/photo-card";
import { EmptyResults } from "../components/empty-state";
import { SkeletonGrid } from "../components/skeletons";
import { discoverSearchFn, type DiscoverFilters, type DiscoverResult } from "../server/discover-fns";
import { SA_CUISINES } from "../lib/sa-cuisines";
import { ALLERGEN_VALUES, ALLERGEN_LABELS, type AllergenValue } from "../lib/allergens";

export interface DiscoverLoaderData {
  initial: DiscoverResult;
  filters: DiscoverFilters;
  facets: { areas: string[] };
}

export function DiscoverPage({ data }: { data: DiscoverLoaderData }) {
  const navigate = useNavigate();
  const router = useRouter();
  const [result, setResult] = useState<DiscoverResult>(data.initial);
  const [loading, setLoading] = useState(false);
  const current = data.filters;

  function setFilter(patch: Partial<DiscoverFilters>) {
    const next: DiscoverFilters = { ...current, ...patch };
    // Allergens travel as a comma string so the URL stays tidy; the UI
    // hands us the array and we serialize here.
    const allergenPatch = (patch as unknown as { excludeAllergens?: unknown }).excludeAllergens;
    if (Array.isArray(allergenPatch)) {
      next.excludeAllergens = (allergenPatch as AllergenValue[]).join(",");
    }
    // Clean empty values so the URL stays tidy.
    for (const key of Object.keys(next) as Array<keyof DiscoverFilters>) {
      const value = next[key];
      if (value === undefined || value === "" || value === "any" || value === false) {
        delete next[key];
      }
    }
    void navigate({
      to: "/discover",
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      search: next as any,
      replace: true,
    });
  }

  // Re-query on filter changes (URL is the source of truth).
  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    discoverSearchFn({ data: current })
      .then((res) => {
        if (!cancelled) setResult(res);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [router.state.location.search]);

  const minRating = current.minRating ?? 0;

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Discover</h1>
      <p className="mt-1 text-sm text-stone-500">
        Editorial picks across South Africa — filter by area, cuisine, price and fulfilment.
      </p>

      {/* Exclude allergens (iteration 6 §B2): multi-select of the 13 locked
          values; the server drops restaurants whose menu carries any of them. */}
      <details className="mt-4 rounded-xl border border-stone-200 bg-white p-3" data-allergen-filter={true}>
        <summary className="cursor-pointer text-sm font-medium text-stone-700">
          Exclude allergens{current.excludeAllergens ? ` (${current.excludeAllergens.split(",").filter(Boolean).length} selected)` : ""}
        </summary>
        <div className="mt-2 grid grid-cols-2 gap-1 sm:grid-cols-4 lg:grid-cols-7">
          {ALLERGEN_VALUES.map((a) => {
            const selected: AllergenValue[] = (current.excludeAllergens ?? "").split(",").filter(Boolean) as AllergenValue[];
            const checked = selected.includes(a);
            return (
              <label key={a} className="flex items-center gap-2 rounded-lg px-2 py-1 text-sm text-stone-700 hover:bg-stone-50">
                <input
                  type="checkbox"
                  checked={checked}
                  onChange={(e) => {
                    const next = e.target.checked ? [...selected, a] : selected.filter((v) => v !== a);
                    setFilter({ excludeAllergens: next } as unknown as Partial<DiscoverFilters>);
                  }}
                />
                {ALLERGEN_LABELS[a]}
              </label>
            );
          })}
        </div>
        <p className="mt-2 text-xs text-stone-400">
          Kitchens whose menu lists any selected allergen are hidden entirely.
        </p>
      </details>

      <div className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
        <FilterSelect
          label="Area"
          value={current.area ?? ""}
          onChange={(v) => setFilter({ area: v || undefined })}
          options={[{ value: "", label: "All areas" }, ...data.facets.areas.map((a) => ({ value: a, label: a }))]}
        />
        <FilterSelect
          label="Cuisine"
          value={current.cuisineSlug ?? ""}
          onChange={(v) => setFilter({ cuisineSlug: v || undefined })}
          options={[
            { value: "", label: "All cuisines" },
            ...SA_CUISINES.map((c) => ({ value: c.slug, label: c.name })),
          ]}
        />
        <FilterSelect
          label="Price"
          value={current.maxItemPriceCents ? String(current.maxItemPriceCents) : ""}
          onChange={(v) => setFilter({ maxItemPriceCents: v ? Number(v) : undefined })}
          options={[
            { value: "", label: "Any price" },
            { value: "5000", label: "Up to R50" },
            { value: "10000", label: "Up to R100" },
            { value: "15000", label: "Up to R150" },
            { value: "20000", label: "Up to R200" },
          ]}
        />
        <FilterSelect
          label="Fulfilment"
          value={current.fulfillment ?? "any"}
          onChange={(v) => setFilter({ fulfillment: (v || "any") as DiscoverFilters["fulfillment"] })}
          options={[
            { value: "any", label: "Delivery or collection" },
            { value: "delivery", label: "Delivery" },
            { value: "collection", label: "Collection" },
          ]}
        />
        <FilterSelect
          label="Rating"
          value={String(minRating)}
          onChange={(v) => setFilter({ minRating: v ? Number(v) : undefined })}
          options={[
            { value: "0", label: "Any rating" },
            { value: "3", label: "3.0+" },
            { value: "4", label: "4.0+" },
            { value: "4.5", label: "4.5+" },
          ]}
        />
        <FilterSelect
          label="Search"
          value={current.q ?? ""}
          onChange={(v) => setFilter({ q: v || undefined })}
          options={[{ value: "", label: "Name contains…" }, { value: "a", label: "—" }]}
          asText={true}
          textPlaceholder="Restaurant name…"
        />
        <div className="flex flex-col justify-end gap-1 text-sm">
          <label className="flex items-center gap-2 text-stone-700">
            <input type="checkbox" checked={Boolean(current.dealsOnly)} onChange={(e) => setFilter({ dealsOnly: e.target.checked })} />
            Deals only
          </label>
          <label className="flex items-center gap-2 text-stone-700">
            <input type="checkbox" checked={Boolean(current.availableOnly)} onChange={(e) => setFilter({ availableOnly: e.target.checked })} />
            Available now
          </label>
        </div>
      </div>

      <p className="mt-4 text-xs text-stone-400" role="status">
        {loading ? "Loading…" : `${result.restaurants.length} kitchen${result.restaurants.length === 1 ? "" : "s"}`}
      </p>

      {loading ? (
        <div className="mt-3"><SkeletonGrid /></div>
      ) : (
        <section className="mt-3 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {result.restaurants.map((r) => (
            <PhotoCard key={r.id} restaurant={r} />
          ))}
        </section>
      )}
      {!loading && result.restaurants.length === 0 ? <div className="mt-4"><EmptyResults /></div> : null}
    </main>
  );
}

function FilterSelect({
  label,
  value,
  onChange,
  options,
  asText = false,
  textPlaceholder = "",
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  asText?: boolean;
  textPlaceholder?: string;
}) {
  return (
    <label className="block text-xs font-medium text-stone-500">
      {label}
      {asText ? (
        <input
          type="search"
          value={value}
          placeholder={textPlaceholder}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm text-stone-800 outline-none focus:border-[#0C453C]"
        />
      ) : (
        <select
          value={value}
          onChange={(e) => onChange(e.target.value)}
          className="mt-1 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm text-stone-800 outline-none focus:border-[#0C453C]"
        >
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      )}
    </label>
  );
}
