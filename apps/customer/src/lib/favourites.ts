/**
 * Favourites (saved restaurants + meals) — localStorage-backed.
 *
 * Deliberately local-only for launch: no server sync, no content_reports
 * implications, gone when you clear your browser storage. All helpers take
 * the storage as a parameter so the round-trip is unit-testable in node
 * (mirrors the cart's injected-storage pattern).
 */

export interface RestaurantFavourite {
  kind: "restaurant";
  id: string; // restaurant record id
  slug: string;
  name: string;
  city: string;
}

export interface MealFavourite {
  kind: "meal";
  id: string; // menu item record id
  restaurantId: string;
  restaurantSlug: string;
  restaurantName: string;
  name: string;
  priceCents: number;
}

export type FavouriteEntry = RestaurantFavourite | MealFavourite;

export interface FavouritesList {
  restaurants: RestaurantFavourite[];
  meals: MealFavourite[];
}

export const FAVOURITES_STORAGE_KEY = "munchmap-favourites";

function sanitizeEntry(raw: unknown): FavouriteEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const rec = raw as Record<string, unknown>;
  const kind = rec.kind;
  if (kind === "restaurant") {
    const id = typeof rec.id === "string" ? rec.id : "";
    if (!id) return null;
    return {
      kind: "restaurant",
      id,
      slug: typeof rec.slug === "string" ? rec.slug : "",
      name: typeof rec.name === "string" ? rec.name : "",
      city: typeof rec.city === "string" ? rec.city : "",
    };
  }
  if (kind === "meal") {
    const id = typeof rec.id === "string" ? rec.id : "";
    if (!id) return null;
    const priceCents = Number(rec.priceCents);
    return {
      kind: "meal",
      id,
      restaurantId: typeof rec.restaurantId === "string" ? rec.restaurantId : "",
      restaurantSlug: typeof rec.restaurantSlug === "string" ? rec.restaurantSlug : "",
      restaurantName: typeof rec.restaurantName === "string" ? rec.restaurantName : "",
      name: typeof rec.name === "string" ? rec.name : "",
      priceCents: Number.isInteger(priceCents) && priceCents >= 0 ? priceCents : 0,
    };
  }
  return null;
}

export function loadFavourites(storage: Storage): FavouritesList {
  const raw = storage.getItem(FAVOURITES_STORAGE_KEY);
  if (!raw) return { restaurants: [], meals: [] };
  try {
    const parsed: unknown = JSON.parse(raw);
    const restaurants: RestaurantFavourite[] = [];
    const meals: MealFavourite[] = [];
    for (const entry of Array.isArray(parsed) ? parsed : []) {
      const clean = sanitizeEntry(entry);
      if (!clean) continue;
      if (clean.kind === "restaurant") restaurants.push(clean);
      else meals.push(clean);
    }
    return { restaurants, meals };
  } catch {
    return { restaurants: [], meals: [] };
  }
}

export function saveFavourites(storage: Storage, list: FavouritesList): void {
  const entries: FavouriteEntry[] = [...list.restaurants, ...list.meals];
  if (entries.length === 0) {
    storage.removeItem(FAVOURITES_STORAGE_KEY);
    return;
  }
  storage.setItem(FAVOURITES_STORAGE_KEY, JSON.stringify(entries));
}

export function isRestaurantFavourited(storage: Storage, restaurantId: string): boolean {
  return loadFavourites(storage).restaurants.some((r) => r.id === restaurantId);
}

export function isMealFavourited(storage: Storage, mealId: string): boolean {
  return loadFavourites(storage).meals.some((m) => m.id === mealId);
}

export function toggleRestaurantFavourite(storage: Storage, entry: RestaurantFavourite): boolean {
  const list = loadFavourites(storage);
  const exists = list.restaurants.some((r) => r.id === entry.id);
  const next: FavouritesList = exists
    ? { ...list, restaurants: list.restaurants.filter((r) => r.id !== entry.id) }
    : { ...list, restaurants: [...list.restaurants, entry] };
  saveFavourites(storage, next);
  return !exists;
}

export function toggleMealFavourite(storage: Storage, entry: MealFavourite): boolean {
  const list = loadFavourites(storage);
  const exists = list.meals.some((m) => m.id === entry.id);
  const next: FavouritesList = exists
    ? { ...list, meals: list.meals.filter((m) => m.id !== entry.id) }
    : { ...list, meals: [...list.meals, entry] };
  saveFavourites(storage, next);
  return !exists;
}

export function removeFavourite(storage: Storage, kind: "restaurant" | "meal", id: string): void {
  const list = loadFavourites(storage);
  saveFavourites(
    storage,
    kind === "restaurant"
      ? { ...list, restaurants: list.restaurants.filter((r) => r.id !== id) }
      : { ...list, meals: list.meals.filter((m) => m.id !== id) },
  );
}
