/**
 * Public browse data access (PocketBase, PUBLIC data only):
 * restaurants (status=active via collection rule), cuisines, and the
 * restaurant_cuisines join. Also small pure helpers shared with tests.
 */
import { PB_COLLECTIONS } from "@munchmap/types";
import type { PublicRestaurantDto } from "@munchmap/types";
import type PocketBase from "pocketbase";
import { mapPublicRestaurant, type RawRestaurantRecord } from "./restaurant-mapper";

export type RestaurantSort = "rating" | "delivery" | "prep";

const SORT_TO_PB: Record<RestaurantSort, string> = {
  rating: "-average_rating",
  delivery: "delivery_price_cents",
  prep: "estimated_preparation_minutes",
};

export function pbSortFor(sort: RestaurantSort): string {
  return SORT_TO_PB[sort];
}

export interface BrowseFilters {
  city: string; // "all" disables the city filter
  cuisine?: string; // cuisine name; undefined = all
  q?: string; // free-text name search
  sort: RestaurantSort;
}

export interface BrowsePage {
  restaurants: PublicRestaurantDto[];
  total: number;
  page: number;
  hasMore: boolean;
}

const PAGE_SIZE = 12;

export async function fetchRestaurantsPage(
  pb: PocketBase,
  filters: BrowseFilters,
  cuisineMap: Map<string, string[]>,
  page: number,
): Promise<BrowsePage> {
  const filterParts: string[] = ['status = "active"'];
  if (filters.city && filters.city.toLowerCase() !== "all") {
    filterParts.push(`location.city = "${filters.city.replace(/"/g, "")}"`);
  }
  if (filters.q) {
    filterParts.push(`name ~ "${filters.q.replace(/"/g, "")}"`);
  }
  const result = await pb.collection(PB_COLLECTIONS.restaurants).getList(page, PAGE_SIZE, {
    filter: filterParts.join(" && "),
    sort: pbSortFor(filters.sort),
    expand: "location",
    requestKey: null,
  });

  let restaurants = result.items.map((r) =>
    mapPublicRestaurant(r as unknown as RawRestaurantRecord, {
      cuisineNames: cuisineMap.get(r.id) ?? [],
    }),
  );
  if (filters.cuisine) {
    const wanted = filters.cuisine.toLowerCase();
    restaurants = restaurants.filter((r) =>
      r.cuisines.some((c) => c.toLowerCase() === wanted),
    );
  }

  return {
    restaurants,
    total: result.totalItems,
    page,
    hasMore: page < result.totalPages,
  };
}

export interface CuisineChip {
  name: string;
  slug: string;
}

/** Cuisines that are active, sorted by name — used for the filter chips. */
export function mapCuisineChips(records: Array<Record<string, unknown>>): CuisineChip[] {
  return records
    .filter((c) => c.is_active !== false)
    .map((c) => ({ name: String(c.name ?? ""), slug: String(c.slug ?? "") }))
    .filter((c) => c.name)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/**
 * restaurant_id -> [cuisine names], from the restaurant_cuisines join
 * collection with the cuisine relation expanded.
 */
export async function fetchCuisineMap(pb: PocketBase): Promise<Map<string, string[]>> {
  const joins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
    expand: "cuisine",
    requestKey: null,
  });
  const map = new Map<string, string[]>();
  for (const join of joins) {
    const cuisine = join.expand?.cuisine;
    if (!cuisine || cuisine.is_active === false) continue;
    const list = map.get(join.restaurant) ?? [];
    list.push(String(cuisine.name ?? ""));
    map.set(join.restaurant, list);
  }
  return map;
}
