/**
 * Allergen EXCLUSION filter for discovery (iteration 6 §B2) — pure helper.
 *
 * The discovery/search server functions fetch menu_items (with the allergen
 * columns) server-side and drop any restaurant with at least ONE available
 * menu item carrying one of the excluded allergens. The exclusion is
 * restaurant-level on purpose: a kitchen that lists a single gluten dish is
 * excluded entirely (honest for coeliac-style filtering; per-item filtering
 * would silently expose cross-contact risk).
 *
 * PERFORMANCE NOTE: menu_items is fetched for ALL active restaurants per
 * query (one getFullList) and filtered in memory — fine for the pilot
 * catalogue, O(restaurants × items) and index-free by design. When the
 * catalogue grows this must move to a PocketBase filter or a denormalized
 * allergen index on restaurants.
 */
import { ALLERGEN_VALUES, type AllergenValue } from "./allergens";

export interface AllergenFilterableItem {
  restaurantId: string;
  allergens: string[];
  isAvailable?: boolean;
}

/** Clean + validate a selection of allergens (URL-facing). */
export function parseAllergenSelection(input: unknown): AllergenValue[] {
  const raw: string[] = Array.isArray(input)
    ? input.filter((v): v is string => typeof v === "string")
    : typeof input === "string" && input.trim()
      ? input.split(",")
      : [];
  const set = new Set(
    raw.map((v) => v.trim().toLowerCase()).filter((v) => (ALLERGEN_VALUES as readonly string[]).includes(v)),
  );
  return ALLERGEN_VALUES.filter((v) => set.has(v));
}

/** Restaurant ids with at least one AVAILABLE item containing ANY selected allergen. */
export function restaurantIdsContainingAllergens(
  items: AllergenFilterableItem[],
  selected: readonly AllergenValue[],
): Set<string> {
  const excluded = new Set<string>();
  if (selected.length === 0) return excluded;
  const wanted = new Set<string>(selected);
  for (const item of items) {
    if (item.isAvailable === false) continue;
    if (item.allergens.some((a) => wanted.has(a))) excluded.add(item.restaurantId);
  }
  return excluded;
}

/** Generic restaurant-shape filter used by both discovery paths. */
export function excludeRestaurantIds<T extends { id: string }>(rows: T[], excluded: Set<string>): T[] {
  if (excluded.size === 0) return rows;
  return rows.filter((r) => !excluded.has(r.id));
}
