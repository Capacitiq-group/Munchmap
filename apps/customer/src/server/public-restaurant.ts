/**
 * Public restaurant profile + menu (iteration 3 §4 + §11).
 *
 * One server function backs BOTH the customer /restaurant/$slug route and
 * the public SSR /restaurants/$slug route. It resolves:
 *  - the canonical slug (current restaurants.slug; falls back to seo_profiles
 *    slug history or the record id) so callers can 301-redirect stale slugs;
 *  - the projected PublicRestaurantDto + public menu shapes (raw records
 *    never leave the server);
 *  - ai_disclosure from restaurant_profiles (single public bool);
 *  - the indexation gate via computeCompleteness (@munchmap/api) for the
 *    robots noindex rule and the sitemap;
 *  - active promotions of the restaurant for the checkout discount UI
 *    (public deal shape only).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS } from "@munchmap/types";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@munchmap/types";
import { absoluteFileUrl } from "../lib/restaurant-mapper";
import { computeRestaurantIndexation, superuserPb, type IndexationGate } from "./browse.server";

const inputSchema = z.object({ slug: z.string().min(1).max(200) });

export interface PublicRestaurantPageData {
  found: boolean;
  /** Current canonical slug ("" when not found at all). */
  canonicalSlug: string;
  /** True when the caller's slug resolved through an id or an old slug. */
  slugIsStale: boolean;
  restaurant: PublicRestaurantDto | null;
  categories: Array<{ id: string; name: string }>;
  items: PublicMenuItemDto[];
  aiDisclosure: boolean;
  /** Public copy of restaurants.group_order_enabled (not on the base DTO). */
  groupOrderEnabled: boolean;
  indexation: IndexationGate | null;
  promotions: Array<{ code: string; label: string; minFoodSubtotalCents: number }>;
}

function escapeFilter(value: string): string {
  return value.replace(/"/g, "");
}

async function resolveRestaurantBySlug(pb: Awaited<ReturnType<typeof superuserPb>>, slug: string) {
  const direct = await pb
    .collection(PB_COLLECTIONS.restaurants)
    .getFirstListItem(`slug = "${escapeFilter(slug)}"`, { expand: "location", requestKey: null })
    .catch(() => null);
  if (direct) return { record: direct, stale: false };

  // Old slug: seo_profiles keeps per-restaurant slug history.
  const seo = await pb
    .collection(PB_COLLECTIONS.seoProfiles)
    .getFirstListItem(`slug = "${escapeFilter(slug)}"`, { requestKey: null })
    .catch(() => null);
  if (seo?.restaurant) {
    const record = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getOne(String(seo.restaurant), { expand: "location", requestKey: null })
      .catch(() => null);
    if (record) return { record, stale: true };
  }

  // Record id as a last resort (shareable stale links).
  if (/^[a-z0-9]{12,25}$/i.test(slug)) {
    const record = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getOne(slug, { expand: "location", requestKey: null })
      .catch(() => null);
    if (record) return { record, stale: true };
  }
  return { record: null, stale: false };
}

export const fetchPublicRestaurantFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<PublicRestaurantPageData> => {
    const pb = await superuserPb();
    const { record, stale } = await resolveRestaurantBySlug(pb, data.slug);
    if (!record) {
      return {
        found: false,
        canonicalSlug: "",
        slugIsStale: false,
        restaurant: null,
        categories: [],
        items: [],
        aiDisclosure: false,
        groupOrderEnabled: false,
        indexation: null,
        promotions: [],
      };
    }

    const restaurantId = String(record.id);
    const canonicalSlug = String(record.slug ?? "");
    const locationCity = String(record.expand?.location?.city ?? "");
    const projected = {
      id: restaurantId,
      name: String(record.name ?? ""),
      slug: canonicalSlug,
      description: String(record.description ?? ""),
      city: locationCity,
      cuisines: [] as string[],
      logoUrl: record.logo ? absoluteFileUrl(PB_COLLECTIONS.restaurants, restaurantId, String(record.logo)) : undefined,
      coverImageUrl: record.cover_image
        ? absoluteFileUrl(PB_COLLECTIONS.restaurants, restaurantId, String(record.cover_image))
        : undefined,
      averageRating: Number(record.average_rating ?? 0),
      reviewCount: Number(record.review_count ?? 0),
      isOpen: record.status === "active" && !record.is_busy,
      deliveryEnabled: Boolean(record.delivery_enabled),
      collectionEnabled: Boolean(record.collection_enabled),
      deliveryMode: String(record.delivery_mode ?? "") as PublicRestaurantDto["deliveryMode"],
      deliveryPriceCents: Number(record.delivery_price_cents ?? 0),
      estimatedPreparationMinutes: Number(record.estimated_preparation_minutes ?? 0),
      dineInEnabled: Boolean(record.dine_in_enabled),
      payAtTillEnabled: Boolean(record.pay_at_till_enabled),
      cashAtTillEnabled: Boolean(record.cash_at_till_enabled),
    };
    // Full busy-window logic only needs the record; recompute precisely.
    const busyUntil = record.busy_until ? new Date(String(record.busy_until)).getTime() : NaN;
    projected.isOpen =
      record.status === "active" && (!record.is_busy || (Number.isFinite(busyUntil) && busyUntil <= Date.now()));

    // Cuisine names via the join table (active cuisines only).
    const joins = await pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({
      filter: `restaurant = "${restaurantId}"`,
      expand: "cuisine",
      requestKey: null,
    });
    projected.cuisines = joins
      .map((j) => j.expand?.cuisine)
      .filter((c) => c && c.is_active !== false)
      .map((c) => String(c!.name));

    // Menu: active categories with display order + available items.
    const categories = await pb.collection(PB_COLLECTIONS.menuCategories).getFullList({
      filter: `restaurant = "${restaurantId}" && is_active = true`,
      sort: "display_order",
      requestKey: null,
    });
    const items = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({
      filter: `restaurant = "${restaurantId}" && is_available = true`,
      requestKey: null,
    });
    const projectedItems: PublicMenuItemDto[] = items.map((item) => ({
      id: String(item.id),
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
      categoryId: String(item.category ?? ""),
      categoryName: "",
    }));

    // AI disclosure from the restaurant_profiles row (single public bool).
    const profile = await pb
      .collection(PB_COLLECTIONS.restaurantProfiles)
      .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
      .catch(() => null);

    // Indexation gate (status/name/logo/description/photo/menu/hours/location).
    const indexation = await computeRestaurantIndexation(
      pb,
      record as unknown as Record<string, unknown>,
      projectedItems.map((i) => ({
        id: i.id,
        restaurantId,
        categoryId: i.categoryId,
        name: i.name,
        description: i.description,
        priceCents: i.priceCents,
        isAvailable: i.isAvailable,
        isFeatured: i.isFeatured,
        dietaryTags: i.dietaryTags,
        imageUrls: i.imageUrls,
      })),
    );

    // Active promotions for the checkout discount UI (public shape only).
    const promoRows = await pb.collection(PB_COLLECTIONS.promotions).getFullList({
      filter: `restaurant = "${restaurantId}" && status = "active"`,
      requestKey: null,
    });

    return {
      found: true,
      canonicalSlug,
      slugIsStale: stale || data.slug !== canonicalSlug,
      restaurant: projected,
      categories: categories.map((c) => ({ id: String(c.id), name: String(c.name) })),
      items: projectedItems,
      aiDisclosure: Boolean(profile?.ai_disclosure),
      groupOrderEnabled: Boolean(record.group_order_enabled),
      indexation,
      promotions: promoRows.map((p) => ({
        code: String(p.code ?? ""),
        label:
          p.discount_type === "percentage"
            ? `${(Number(p.percentage_bps ?? 0) / 100).toFixed(Number(p.percentage_bps ?? 0) % 100 === 0 ? 0 : 1)}% off food`
            : `${Math.round(Number(p.fixed_amount_cents ?? 0) / 100)} off food`,
        minFoodSubtotalCents: Number(p.min_food_subtotal_cents ?? 0),
      })),
    };
  });
