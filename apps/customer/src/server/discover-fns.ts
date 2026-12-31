/**
 * Discover (iteration 3 §2) — /search-style server function with editorial
 * filters. All reads run with the superuser client server-side; results are
 * projected to PublicRestaurantDto before they reach the client.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS } from "@munchmap/types";
import type { PublicRestaurantDto } from "@munchmap/types";
import type PocketBase from "pocketbase";
import {
  fetchProjectedRestaurants,
  fetchCuisineNamesMap,
  fetchTaxonomyCuisineMap,
  fetchLocationAreas,
  fetchProjectedMenuItems,
  fetchActivePromotions,
  superuserPb,
} from "./browse.server";
import {
  parseAllergenSelection,
  restaurantIdsContainingAllergens,
  excludeRestaurantIds,
} from "../lib/allergen-filter";

/**
 * URL search params arrive JSON-coerced by the router (booleans as 0/1,
 * numbers as numbers or strings), so the filters accept both shapes.
 */
function boolish(v: unknown): boolean | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  return v === true || v === 1 || v === "1" || v === "true";
}

function numish(v: unknown): number | undefined {
  if (v === undefined || v === null || v === "") return undefined;
  const n = Number(v);
  return Number.isFinite(n) ? n : undefined;
}

const inputSchema = z.object({
  area: z.string().max(120).optional(),
  cuisineSlug: z.string().max(60).optional(),
  /** Max item price band: restaurants with at least one item <= this. */
  maxItemPriceCents: z.preprocess(numish, z.number().int().min(0).max(1000000).optional()),
  fulfillment: z.enum(["delivery", "collection", "any"]).optional(),
  minRating: z.preprocess(numish, z.number().min(0).max(5).optional()),
  dealsOnly: z.preprocess(boolish, z.boolean().optional()),
  availableOnly: z.preprocess(boolish, z.boolean().optional()),
  q: z.string().max(120).optional(),
  /**
   * Exclude-allergens filter (iteration 6 §B2): comma-separated allergen
   * values. Restaurants with ANY available menu item carrying one of them
   * are dropped server-side (menu_items.allergens fetched with the
   * superuser client).
   */
  excludeAllergens: z.string().max(200).optional(),
});

export type DiscoverFilters = z.infer<typeof inputSchema>;

/** Lenient URL-search parse shared by the route's validateSearch. */
export function parseDiscoverSearch(search: Record<string, unknown>): DiscoverFilters {
  const parsed = inputSchema.safeParse(search);
  return parsed.success ? parsed.data : {};
}

export interface DiscoverFacets {
  areas: string[];
  taxonomySlugs: string[];
  priceBands: Array<{ label: string; maxItemPriceCents: number }>;
}

const PRICE_BANDS: Array<{ label: string; maxItemPriceCents: number }> = [
  { label: "Up to R50", maxItemPriceCents: 5000 },
  { label: "Up to R100", maxItemPriceCents: 10000 },
  { label: "Up to R150", maxItemPriceCents: 15000 },
  { label: "Up to R200", maxItemPriceCents: 20000 },
];

export const discoverFacetsFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<DiscoverFacets> => {
    const pb = await superuserPb();
    return discoverFacets(pb);
  },
);

export interface DiscoverResult {
  restaurants: PublicRestaurantDto[];
  facets: DiscoverFacets;
}

export const discoverSearchFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<DiscoverResult> => {
    const pb = await superuserPb();

    // Resolve the taxonomy slug to restaurant ids through the join table
    // (cuisines -> restaurant_cuisines). Unknown slug -> no supply.
    let cuisineRestaurantIds: string[] | undefined;
    if (data.cuisineSlug) {
      const cuisine = await pb.collection(PB_COLLECTIONS.cuisines).getFirstListItem(
        `slug = "${data.cuisineSlug.replace(/"/g, "")}" && is_active = true`,
        { requestKey: null },
      ).catch(() => null);
      if (!cuisine) {
        return { restaurants: [], facets: await discoverFacets(pb) };
      }
      const joins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
        filter: `cuisine = "${cuisine.id}"`,
        requestKey: null,
      });
      cuisineRestaurantIds = joins.map((j) => j.restaurant);
      if (cuisineRestaurantIds.length === 0) {
        return { restaurants: [], facets: await discoverFacets(pb) };
      }
    }

    const cuisineNames = await fetchCuisineNamesMap(pb);
    let restaurants = (
      await fetchProjectedRestaurants(pb, {
        ...(data.area ? { city: data.area } : {}),
        ...(cuisineRestaurantIds ? { restaurantIds: cuisineRestaurantIds } : {}),
      })
    ).map((r) => ({ ...r, cuisines: cuisineNames.get(r.id) ?? r.cuisines }));

    if (data.q) {
      const needle = data.q.trim().toLowerCase();
      if (needle) {
        restaurants = restaurants.filter((r) => r.name.toLowerCase().includes(needle));
      }
    }
    if (data.fulfillment && data.fulfillment !== "any") {
      restaurants = restaurants.filter((r) =>
        data.fulfillment === "delivery" ? r.deliveryEnabled : r.collectionEnabled,
      );
    }
    if (data.minRating !== undefined) {
      restaurants = restaurants.filter((r) => r.averageRating >= data.minRating!);
    }
    if (data.availableOnly) {
      restaurants = restaurants.filter((r) => r.isOpen);
    }
    if (data.maxItemPriceCents !== undefined) {
      const items = await fetchProjectedMenuItems(pb);
      const qualifying = new Set(
        items.filter((i) => i.priceCents <= data.maxItemPriceCents!).map((i) => i.restaurantId),
      );
      restaurants = restaurants.filter((r) => qualifying.has(r.id));
    }
    if (data.dealsOnly) {
      const promos = await fetchActivePromotions(pb);
      const dealSlugs = new Set(promos.map((p) => p.restaurantSlug));
      restaurants = restaurants.filter((r) => dealSlugs.has(r.slug));
    }
    // Iteration 6 §B2: exclude restaurants whose menu carries a selected
    // allergen. PERFORMANCE NOTE: one getFullList over all available
    // menu_items per query, filtered in memory (index-free) — fine for the
    // pilot catalogue; move to a PocketBase filter or a denormalized
    // allergen index on restaurants when the catalogue grows.
    if (data.excludeAllergens) {
      const selected = parseAllergenSelection(data.excludeAllergens);
      if (selected.length > 0) {
        const items = await fetchProjectedMenuItems(pb);
        restaurants = excludeRestaurantIds(restaurants, restaurantIdsContainingAllergens(items, selected));
      }
    }

    return { restaurants, facets: await discoverFacets(pb) };
  });

/**
 * Standalone exclusion-id lookup for the /search path (whose loader pages
 * through lib/browse client-side): returns the restaurant ids to hide for a
 * comma-separated allergen selection.
 */
export const allergenExcludedRestaurantIdsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ allergens: z.string().max(200).optional() }).parse(input))
  .handler(async ({ data }): Promise<string[]> => {
    const selected = parseAllergenSelection(data.allergens);
    if (selected.length === 0) return [];
    const pb = await superuserPb();
    const items = await fetchProjectedMenuItems(pb);
    return [...restaurantIdsContainingAllergens(items, selected)];
  });

async function discoverFacets(pb: PocketBase): Promise<DiscoverFacets> {
  const areas = await fetchLocationAreas(pb);
  const slugs = [...(await fetchTaxonomyCuisineMap(pb)).values()].flat();
  return {
    areas,
    taxonomySlugs: [...new Set(slugs)],
    priceBands: PRICE_BANDS,
  };
}
