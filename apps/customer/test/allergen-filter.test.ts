/** Allergen exclusion filter (iteration 6 §B2) — pure helper. */
import { describe, expect, it } from "vitest";
import {
  parseAllergenSelection,
  restaurantIdsContainingAllergens,
  excludeRestaurantIds,
} from "../src/lib/allergen-filter";
import type { AllergenFilterableItem } from "../src/lib/allergen-filter";

const items: AllergenFilterableItem[] = [
  { restaurantId: "r1", allergens: ["gluten", "dairy"], isAvailable: true },
  { restaurantId: "r2", allergens: ["peanuts"], isAvailable: true },
  { restaurantId: "r3", allergens: [], allergenConfirmedNone: undefined, isAvailable: true },
  { restaurantId: "r4", allergens: ["shellfish"], isAvailable: false }, // unavailable item — ignored
] as AllergenFilterableItem[];

describe("parseAllergenSelection", () => {
  it("parses a comma-separated URL value", () => {
    expect(parseAllergenSelection("gluten,dairy")).toEqual(["gluten", "dairy"]);
  });
  it("parses a repeated-param array and drops unknown values", () => {
    expect(parseAllergenSelection(["gluten", "space-cake", "sesame"])).toEqual(["gluten", "sesame"]);
  });
  it("is empty for empty input", () => {
    expect(parseAllergenSelection(undefined)).toEqual([]);
    expect(parseAllergenSelection("")).toEqual([]);
    expect(parseAllergenSelection(",,")).toEqual([]);
  });
});

describe("restaurantIdsContainingAllergens", () => {
  it("excludes restaurants with ANY selected allergen", () => {
    const excluded = restaurantIdsContainingAllergens(items, ["gluten"]);
    expect(excluded.has("r1")).toBe(true);
    expect(excluded.has("r2")).toBe(false);
  });
  it("matches any of several selected allergens", () => {
    const excluded = restaurantIdsContainingAllergens(items, ["gluten", "peanuts"]);
    expect([...excluded].sort()).toEqual(["r1", "r2"]);
  });
  it("ignores unavailable items", () => {
    expect(restaurantIdsContainingAllergens(items, ["shellfish"]).size).toBe(0);
  });
  it("excludes nothing when the selection is empty", () => {
    expect(restaurantIdsContainingAllergens(items, []).size).toBe(0);
  });
});

describe("excludeRestaurantIds", () => {
  it("filters the restaurant list by the exclusion set", () => {
    const excluded = restaurantIdsContainingAllergens(items, ["peanuts"]);
    const rows = [{ id: "r1" }, { id: "r2" }, { id: "r3" }];
    expect(excludeRestaurantIds(rows, excluded).map((r) => r.id)).toEqual(["r1", "r3"]);
  });
  it("returns the list untouched with no exclusions", () => {
    const rows = [{ id: "a" }];
    expect(excludeRestaurantIds(rows, new Set())).toEqual(rows);
  });
});
