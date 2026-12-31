import { describe, expect, it } from "vitest";
import {
  FAVOURITES_STORAGE_KEY,
  isMealFavourited,
  isRestaurantFavourited,
  loadFavourites,
  removeFavourite,
  saveFavourites,
  toggleMealFavourite,
  toggleRestaurantFavourite,
  type MealFavourite,
  type RestaurantFavourite,
} from "../src/lib/favourites";

/** Storage-shaped fake backed by a Map (vitest runs in node). */
function fakeLocalStorage(): Storage {
  const store = new Map<string, string>();
  return {
    get length() {
      return store.size;
    },
    key: () => null,
    clear: () => store.clear(),
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  } as unknown as Storage;
}

const restaurant: RestaurantFavourite = {
  kind: "restaurant",
  id: "r1",
  slug: "the-grill-house",
  name: "The Grill House",
  city: "Cape Town",
};

const meal: MealFavourite = {
  kind: "meal",
  id: "m1",
  restaurantId: "r1",
  restaurantSlug: "the-grill-house",
  restaurantName: "The Grill House",
  name: "Snoek braai platter",
  priceCents: 9500,
};

describe("favourites localStorage round-trip", () => {
  it("starts empty and round-trips entries through storage", () => {
    const storage = fakeLocalStorage();
    expect(loadFavourites(storage)).toEqual({ restaurants: [], meals: [] });
    saveFavourites(storage, { restaurants: [restaurant], meals: [meal] });
    expect(loadFavourites(storage)).toEqual({ restaurants: [restaurant], meals: [meal] });
    expect(storage.getItem(FAVOURITES_STORAGE_KEY)).toContain("the-grill-house");
  });

  it("toggleRestaurantFavourite adds then removes and reports state", () => {
    const storage = fakeLocalStorage();
    expect(toggleRestaurantFavourite(storage, restaurant)).toBe(true);
    expect(isRestaurantFavourited(storage, "r1")).toBe(true);
    expect(toggleRestaurantFavourite(storage, restaurant)).toBe(false);
    expect(isRestaurantFavourited(storage, "r1")).toBe(false);
  });

  it("toggleMealFavourite works independently of restaurants", () => {
    const storage = fakeLocalStorage();
    toggleMealFavourite(storage, meal);
    expect(isMealFavourited(storage, "m1")).toBe(true);
    expect(loadFavourites(storage).restaurants).toHaveLength(0);
    toggleMealFavourite(storage, meal);
    expect(isMealFavourited(storage, "m1")).toBe(false);
  });

  it("removeFavourite removes only the matching entry", () => {
    const storage = fakeLocalStorage();
    saveFavourites(storage, { restaurants: [restaurant], meals: [meal] });
    removeFavourite(storage, "restaurant", "r1");
    const after = loadFavourites(storage);
    expect(after.restaurants).toHaveLength(0);
    expect(after.meals).toHaveLength(1);
  });

  it("drops corrupt payloads and junk entries instead of throwing", () => {
    const storage = fakeLocalStorage();
    storage.setItem(FAVOURITES_STORAGE_KEY, "not json at all");
    expect(loadFavourites(storage)).toEqual({ restaurants: [], meals: [] });
    storage.setItem(
      FAVOURITES_STORAGE_KEY,
      JSON.stringify([
        { kind: "restaurant", id: "", name: "missing id" },
        { kind: "restaurant", id: "ok" },
        { kind: "meal", id: "m9", priceCents: "junk" },
        { kind: "unknown" },
        "garbage",
      ]),
    );
    const loaded = loadFavourites(storage);
    expect(loaded.restaurants.map((r) => r.id)).toEqual(["ok"]);
    expect(loaded.meals.map((m) => m.id)).toEqual(["m9"]);
    expect(loaded.meals[0]?.priceCents).toBe(0);
  });

  it("clears the storage key when the last favourite is removed", () => {
    const storage = fakeLocalStorage();
    saveFavourites(storage, { restaurants: [restaurant], meals: [] });
    removeFavourite(storage, "restaurant", "r1");
    expect(storage.getItem(FAVOURITES_STORAGE_KEY)).toBeNull();
  });
});
