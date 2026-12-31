/**
 * Shared server-side browse queries (superuser client, PROJECTED output).
 *
 * Every helper here returns projected public shapes only:
 *  - restaurants go through toPublicRestaurant (@munchmap/api) — bank/KYC/
 *    documents/owner/internal fields are structurally absent;
 *  - promotions/vouchers are reduced to a small public deal shape (no
 *    redemption counters, attribution revenue or internal statuses);
 *  - menu items are reduced to the public menu item shape.
 *
 * NEVER return raw PocketBase records from these helpers.
 */
import {
  computeCompleteness,
  toPublicRestaurant,
  getPocketbaseEnv,
} from "@munchmap/api";
import { PB_COLLECTIONS, getSuperuserClient } from "@munchmap/types";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@munchmap/types";
import type PocketBase from "pocketbase";
import { absoluteFileUrl } from "../lib/restaurant-mapper";
import { SA_CUISINE_SLUGS } from "../lib/sa-cuisines";
import { isHiddenGem, hasItemUnderR100, matchesLunchTags } from "../lib/collections";

export interface ProjectedMenuItem {
  id: string;
  restaurantId: string;
  categoryId: string;
  name: string;
  description: string;
  priceCents: number;
  isAvailable: boolean;
  isFeatured: boolean;
  dietaryTags: string[];
  imageUrls: string[];
  /** Disclosure columns (iteration 6 §B2) — for the discovery allergen filter. */
  allergens: string[];
}

export interface DealCard {
  kind: "promotion" | "voucher";
  code: string;
  label: string;
  restaurantName: string;
  restaurantSlug: string;
  expiresAt?: string;
}

// ---------------------------------------------------------------- restaurants

type RawRestaurant = Record<string, unknown> & {
  id: string;
  location?: unknown;
  expand?: { location?: { city?: unknown } | null } | undefined;
};

/**
 * Active restaurants projected to PublicRestaurantDto, with cuisine names
 * resolved and file fields rewritten to absolute URLs. Optionally filtered
 * to a city ("all" disables the filter).
 */
export async function fetchProjectedRestaurants(
  pb: PocketBase,
  opts: { city?: string; restaurantIds?: string[]; sort?: string } = {},
): Promise<PublicRestaurantDto[]> {
  const filterParts: string[] = ['status = "active"'];
  if (opts.city && opts.city.toLowerCase() !== "all") {
    filterParts.push(`location.city = "${opts.city.replace(/"/g, "")}"`);
  }
  if (opts.restaurantIds && opts.restaurantIds.length > 0) {
    filterParts.push(
      opts.restaurantIds.map((id) => `id = "${id.replace(/"/g, "")}"`).join(" || "),
    );
  }
  const records = (await pb.collection(PB_COLLECTIONS.restaurants).getFullList({
    filter: filterParts.join(" && "),
    expand: "location",
    sort: opts.sort ?? "-average_rating",
    requestKey: null,
  })) as unknown as RawRestaurant[];
  return records.map((r) =>
    toPublicRestaurant(
      {
        ...r,
        // toPublicRestaurant reads delivery_city ?? city — the restaurant's
        // city lives on the expanded location record.
        delivery_city: String(r.expand?.location?.city ?? ""),
        logo: r.logo ? absoluteFileUrl(PB_COLLECTIONS.restaurants, r.id, String(r.logo)) : "",
        cover_image: r.cover_image
          ? absoluteFileUrl(PB_COLLECTIONS.restaurants, r.id, String(r.cover_image))
          : "",
      },
      { cuisineNames: [] },
    ),
  );
}

/** restaurant id -> cuisine NAMES (active cuisines only), via the join table. */
export async function fetchCuisineNamesMap(pb: PocketBase): Promise<Map<string, string[]>> {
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

/** restaurant id -> cuisine SLUGS (active cuisines only). */
export async function fetchCuisineSlugsMap(pb: PocketBase): Promise<Map<string, string[]>> {
  const joins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
    expand: "cuisine",
    requestKey: null,
  });
  const map = new Map<string, string[]>();
  for (const join of joins) {
    const cuisine = join.expand?.cuisine;
    if (!cuisine || cuisine.is_active === false) continue;
    const list = map.get(join.restaurant) ?? [];
    list.push(String(cuisine.slug ?? ""));
    map.set(join.restaurant, list);
  }
  return map;
}

/** restaurant id -> the cuisine slugs of the 12-item SA taxonomy it serves. */
export async function fetchTaxonomyCuisineMap(pb: PocketBase): Promise<Map<string, string[]>> {
  const slugs = await fetchCuisineSlugsMap(pb);
  const out = new Map<string, string[]>();
  for (const [restaurantId, list] of slugs) {
    const taxonomyHits = list.filter((s) => SA_CUISINE_SLUGS.includes(s));
    if (taxonomyHits.length > 0) out.set(restaurantId, taxonomyHits);
  }
  return out;
}

/** Distinct cities from the locations collection (discover area dropdown). */
export async function fetchLocationAreas(pb: PocketBase): Promise<string[]> {
  const rows = await pb.collection(PB_COLLECTIONS.locations).getFullList({
    filter: "city != ''",
    requestKey: null,
  });
  return [...new Set(rows.map((l) => String(l.city)).filter(Boolean))].sort();
}

// --------------------------------------------------------------------- menus

export async function fetchProjectedMenuItems(pb: PocketBase): Promise<ProjectedMenuItem[]> {
  const records = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({
    filter: "is_available = true",
    requestKey: null,
  });
  return records.map((item) => ({
    id: String(item.id),
    restaurantId: String(item.restaurant ?? ""),
    categoryId: String(item.category ?? ""),
    name: String(item.name ?? ""),
    description: String(item.description ?? ""),
    priceCents: Number(item.price_cents ?? 0),
    isAvailable: item.is_available !== false,
    isFeatured: Boolean(item.is_featured),
    dietaryTags: Array.isArray(item.dietary_tags) ? item.dietary_tags.map(String) : [],
    imageUrls: Array.isArray(item.images)
      ? item.images
          .filter((f) => typeof f === "string" && f)
          .map((f) => absoluteFileUrl(PB_COLLECTIONS.menuItems, String(item.id), String(f)))
      : [],
    allergens: Array.isArray(item.allergens) ? item.allergens.map(String) : [],
  }));
}

// --------------------------------------------------------------------- deals

export interface RawPromotionLike {
  id: string;
  restaurant: unknown;
  code: unknown;
  name: unknown;
  discount_type: unknown;
  percentage_bps: unknown;
  fixed_amount_cents: unknown;
  ends_at: unknown;
}

function promotionLabel(p: RawPromotionLike): string {
  if (p.discount_type === "percentage") {
    const bps = Number(p.percentage_bps ?? 0);
    return `${(bps / 100).toFixed(bps % 100 === 0 ? 0 : 1)}% off food`;
  }
  return `${Math.round(Number(p.fixed_amount_cents ?? 0) / 100)} off food`;
}

/** Active promotions of ACTIVE restaurants, projected to DealCard. */
export async function fetchActivePromotions(pb: PocketBase): Promise<DealCard[]> {
  const records = (await pb.collection(PB_COLLECTIONS.promotions).getFullList({
    filter: 'status = "active"',
    expand: "restaurant",
    requestKey: null,
  })) as unknown as Array<RawPromotionLike & { expand?: { restaurant?: { name?: unknown; slug?: unknown; status?: unknown } } }>;
  return records
    .filter((p) => p.expand?.restaurant && p.expand.restaurant.status === "active")
    .map((p) => ({
      kind: "promotion" as const,
      code: String(p.code ?? ""),
      label: promotionLabel(p),
      restaurantName: String(p.expand?.restaurant?.name ?? ""),
      restaurantSlug: String(p.expand?.restaurant?.slug ?? ""),
      ...(p.ends_at ? { expiresAt: new Date(String(p.ends_at)).toISOString() } : {}),
    }));
}

/** Active platform vouchers, projected to DealCard (no redemption internals). */
export async function fetchActiveVouchers(pb: PocketBase): Promise<DealCard[]> {
  const records = await pb.collection(PB_COLLECTIONS.vouchers).getFullList({
    filter: 'status = "active"',
    requestKey: null,
  });
  return records.map((v) => ({
    kind: "voucher" as const,
    code: String(v.code ?? ""),
    label: `${Math.round(Number(v.value_cents ?? 0) / 100)} MunchMap voucher`,
    restaurantName: "MunchMap",
    restaurantSlug: "",
    ...(v.expires_at ? { expiresAt: new Date(String(v.expires_at)).toISOString() } : {}),
  }));
}

// ------------------------------------------------------- collection resolvers

export interface CollectionRestaurantFilterInput {
  restaurants: PublicRestaurantDto[];
  cuisineNames: Map<string, string[]>;
  menuItems: ProjectedMenuItem[];
}

export function filterCollection(
  kind: string,
  input: CollectionRestaurantFilterInput,
): PublicRestaurantDto[] {
  const { restaurants, cuisineNames, menuItems } = input;
  switch (kind) {
    case "local_favourites":
      return [...restaurants].sort((a, b) => b.reviewCount - a.reviewCount);
    case "hidden_gems":
      return restaurants.filter(isHiddenGem).sort((a, b) => b.averageRating - a.averageRating);
    case "under_r100": {
      const qualifying = new Set(
        menuItems.filter((i) => hasItemUnderR100([i.priceCents])).map((i) => i.restaurantId),
      );
      return restaurants.filter((r) => qualifying.has(r.id)).sort((a, b) => b.averageRating - a.averageRating);
    }
    case "best_lunch":
      return restaurants
        .filter((r) => matchesLunchTags(cuisineNames.get(r.id) ?? []))
        .sort((a, b) => b.averageRating - a.averageRating);
    case "newest":
      // Restaurants are already fetched; "newest" needs created order, so the
      // caller passes a created-sorted list via this flag instead:
      return restaurants;
    default:
      return [];
  }
}

// -------------------------------------------------------- completeness gate

export interface IndexationGate {
  indexable: boolean;
  score: number;
  missing: string[];
}

/**
 * Indexation gate for a restaurant (computeCompleteness from @munchmap/api).
 * photoCount comes from media_assets (superuser read, server-side only);
 * menuCategoriesWithPricedItems counts categories holding an available item
 * priced above zero.
 */
export async function computeRestaurantIndexation(
  pb: PocketBase,
  restaurant: Record<string, unknown>,
  menuItems: ProjectedMenuItem[],
): Promise<IndexationGate> {
  const location = restaurant.location;
  const locationRow = location
    ? await pb.collection(PB_COLLECTIONS.locations).getOne(String(location), { requestKey: null }).catch(() => null)
    : null;
  const categories = await pb.collection(PB_COLLECTIONS.menuCategories).getFullList({
    filter: `restaurant = "${String(restaurant.id)}" && is_active = true`,
    requestKey: null,
  });
  const pricedCategories = new Set(
    menuItems
      .filter((i) => i.restaurantId === String(restaurant.id) && i.priceCents > 0 && i.isAvailable)
      .map((i) => i.categoryId),
  );
  const photos = await pb.collection(PB_COLLECTIONS.mediaAssets).getList(1, 1, {
    filter: `restaurant = "${String(restaurant.id)}"`,
    requestKey: null,
  });
  const result = computeCompleteness({
    status: String(restaurant.status ?? ""),
    name: String(restaurant.name ?? ""),
    hasLogo: Boolean(restaurant.logo),
    hasDescription: Boolean(String(restaurant.description ?? "").trim()),
    photoCount: photos.totalItems + (restaurant.cover_image ? 1 : 0),
    menuCategoriesWithPricedItems: categories.filter((c) => pricedCategories.has(String(c.id))).length,
    hasHours: Boolean(locationRow?.hours_note),
    hasLocation: Boolean(restaurant.location),
  });
  return { indexable: result.indexable, score: result.score, missing: result.missing };
}

// ------------------------------------------------------------------ bootstrap

/** Convenience: superuser client for the server functions in this app. */
export async function superuserPb(): Promise<PocketBase> {
  return getSuperuserClient(getPocketbaseEnv());
}
