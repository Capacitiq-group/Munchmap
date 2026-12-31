/**
 * Curated discover collections (iteration 3 §home + §discover).
 *
 * DEFINITIONS ONLY — the resolution against PocketBase data runs server-side
 * (see server/collections-fn.ts) with a superuser client; these pure
 * helpers mirror each collection's rule so both sides stay in lockstep and
 * stay unit-testable without a PocketBase connection.
 */
export type CollectionKind =
  | "local_favourites"
  | "hidden_gems"
  | "under_r100"
  | "best_lunch"
  | "newest";

export interface CollectionDefinition {
  id: CollectionKind;
  title: string;
  description: string;
}

export const CURATED_COLLECTIONS: CollectionDefinition[] = [
  {
    id: "local_favourites",
    title: "Local Favourites",
    description: "The kitchens your neighbourhood keeps coming back to — ranked by review volume.",
  },
  {
    id: "hidden_gems",
    title: "Hidden Gems",
    description: "Rated 4.0+ with few reviews so far — the quiet greats before everyone finds them.",
  },
  {
    id: "under_r100",
    title: "Under R100",
    description: "Menus with real meals at or under R100. Honest prices, no asterisks.",
  },
  {
    id: "best_lunch",
    title: "Best Lunch Spots",
    description: "Fast, well-priced kitchens that suit a midday run.",
  },
  {
    id: "newest",
    title: "New on MunchMap",
    description: "The latest restaurants to join the map.",
  },
];

export function collectionById(id: string): CollectionDefinition | undefined {
  return CURATED_COLLECTIONS.find((c) => c.id === id);
}

// ---------------------------------------------------------------------------
// pure predicates shared with the server resolver (mirrored in tests)
// ---------------------------------------------------------------------------

/** Hidden Gems: rating >= 4 with a LOW review count (fewer than 25 reviews). */
export const HIDDEN_GEM_MIN_RATING = 4;
export const HIDDEN_GEM_MAX_REVIEWS = 25;

export interface GemLike {
  averageRating: number;
  reviewCount: number;
}

export function isHiddenGem(r: GemLike): boolean {
  return r.averageRating >= HIDDEN_GEM_MIN_RATING && r.reviewCount >= 1 && r.reviewCount < HIDDEN_GEM_MAX_REVIEWS;
}

/** Under R100: at least one menu item priced at or below R100 (10000 cents). */
export const UNDER_R100_CAP_CENTS = 10000;

export function hasItemUnderR100(priceCentsList: number[]): boolean {
  return priceCentsList.some((p) => Number.isFinite(p) && p >= 0 && p <= UNDER_R100_CAP_CENTS);
}

/** Best Lunch: tag-based constant list of cuisine names that suit a lunch run. */
export const LUNCH_CUISINE_TAGS = [
  "Burgers",
  "Fast Food",
  "Healthy & Salads",
  "Bakery & Coffee",
  "Pizza",
  "Chicken",
  "Sandwiches",
] as const;

export function matchesLunchTags(cuisineNames: string[]): boolean {
  const lower = cuisineNames.map((c) => c.toLowerCase());
  return LUNCH_CUISINE_TAGS.some((tag) => lower.includes(tag.toLowerCase()));
}
