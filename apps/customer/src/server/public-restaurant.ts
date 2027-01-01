/**
 * Public restaurant profile + menu (iteration 3 §4 + §11, iteration 4 gaps).
 *
 * One server function backs BOTH the customer /restaurant/$slug route and
 * the public SSR /restaurants/$slug route. It resolves:
 *  - the canonical slug (current restaurants.slug; falls back to seo_profiles
 *    slug history or the record id) so callers can 301-redirect stale slugs;
 *  - the projected PublicRestaurantDto + public menu shapes (raw records
 *    never leave the server) WITH the allergen disclosure columns (Gap 3);
 *  - ai_disclosure from restaurant_profiles (single public bool);
 *  - the indexation gate via computeCompleteness (@numo/api) for the
 *    robots noindex rule and the sitemap (completeness gate unchanged);
 *  - active promotions of the restaurant for the checkout discount UI
 *    (public deal shape only);
 *  - published reviews via publicReviews (Gap 2 — the aggregate rating is
 *    the real restaurants.average_rating the review service maintains);
 *  - trading hours as OPERATIONAL data (Gap 4): operating_hours +
 *    special_hours rows plus a server-side computeIsCurrentlyOpen verdict —
 *    nothing is read from publish snapshots; TODAY's special_hours row
 *    ships in the payload for the special-hours banners (iteration 6 §B3);
 *  - gallery media with moderation applied (Gap 5): hidden/removed
 *    media_assets never reach a public payload (filterPublicMedia);
 *    reported-status media stay visible. Menu item images are unchanged —
 *    they do not route through media_assets;
 *  - the restaurant's layout preset (iteration 6 §A): the restaurant_profiles
 *    row's PUBLIC design fields (layout_preset, section_order, brand_tokens,
 *    typography_preset, story) drive the four distinct public templates.
 *    Default "editorial" when no profile row exists.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { computeIsCurrentlyOpen, filterPublicMedia, loadHours, publicReviews } from "@numo/api";
import { PB_COLLECTIONS } from "@numo/types";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@numo/types";
import { absoluteFileUrl } from "../lib/restaurant-mapper";
import { resolveProfileDesign, specialTodayRow, type PublicProfileDesign, type SpecialTodayRow } from "../lib/preset-contract";
import { computeRestaurantIndexation, superuserPb, type IndexationGate } from "./browse.server";

const inputSchema = z.object({ slug: z.string().min(1).max(200) });

/** Public menu item + the allergen disclosure columns (Gap 3). */
export type PublicMenuItemWithAllergens = PublicMenuItemDto & {
  allergens: string[];
  allergenConfirmedNone: boolean;
};

export interface PublicGalleryImage {
  id: string;
  url: string;
  altText: string;
  isAiGenerated: boolean;
}

export interface PublicReviewRow {
  id: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface PublicHoursData {
  /** Server-side computeIsCurrentlyOpen verdict (live, not stored). */
  openNow: boolean;
  openSource: string;
  openReason: string;
  days: Array<{ dayOfWeek: number; openTime: string; closeTime: string; isClosed: boolean }>;
  specialDays: Array<{
    date: string;
    status: "open" | "closed";
    openTime?: string;
    closeTime?: string;
    note?: string;
  }>;
  /** Today's special_hours row (Africa/Johannesburg), null when none. */
  specialToday: SpecialTodayRow | null;
}

export interface PublicRestaurantPageData {
  found: boolean;
  /** Current canonical slug ("" when not found at all). */
  canonicalSlug: string;
  /** True when the caller's slug resolved through an id or an old slug. */
  slugIsStale: boolean;
  restaurant: PublicRestaurantDto | null;
  categories: Array<{ id: string; name: string }>;
  items: PublicMenuItemWithAllergens[];
  aiDisclosure: boolean;
  /** Public copy of restaurants.group_order_enabled (not on the base DTO). */
  groupOrderEnabled: boolean;
  indexation: IndexationGate | null;
  promotions: Array<{ code: string; label: string; minFoodSubtotalCents: number }>;
  reviews: PublicReviewRow[];
  gallery: PublicGalleryImage[];
  hours: PublicHoursData | null;
  /** Public design slice of restaurant_profiles (layout preset + tokens). */
  profile: PublicProfileDesign;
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
        reviews: [],
        gallery: [],
        hours: null,
        profile: resolveProfileDesign(null),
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
    busyMode: Boolean(record.busy_mode),
    busyModeSetAt: record.busy_mode_set_at ? String(record.busy_mode_set_at) : undefined,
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
    const projectedItems: PublicMenuItemWithAllergens[] = items.map((item) => ({
      id: String(item.id),
      name: String(item.name ?? ""),
      description: String(item.description ?? ""),
      priceCents: Number(item.price_cents ?? 0),
      isAvailable: item.is_available !== false,
      isFeatured: Boolean(item.is_featured),
      dietaryTags: Array.isArray(item.dietary_tags) ? item.dietary_tags.map(String) : [],
      // Gap 3: allergen disclosure columns (select-multi + confirmed-none).
      allergens: Array.isArray(item.allergens) ? item.allergens.map(String) : [],
      allergenConfirmedNone: item.allergen_confirmed_none === true,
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

    // Iteration 6 §A: the public design slice drives the four templates.
    // No profile row -> editorial default with canonical section order.
    const profileDesign = resolveProfileDesign(
      profile
        ? {
            layout_preset: profile.layout_preset,
            section_order: profile.section_order,
            brand_tokens: profile.brand_tokens,
            typography_preset: profile.typography_preset,
            story: profile.story,
          }
        : null,
    );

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
        allergens: i.allergens,
      })),
    );

    // Active promotions for the checkout discount UI (public shape only).
    const promoRows = await pb.collection(PB_COLLECTIONS.promotions).getFullList({
      filter: `restaurant = "${restaurantId}" && status = "active"`,
      requestKey: null,
    });

    // Gap 5: media moderation on public surfaces. media_assets rows carry
    // moderation_status; hidden/removed assets never reach a public payload
    // (filterPublicMedia) while reported-status media stay visible. The
    // profile header's cover/logo ride the restaurants record fields — when
    // a 'cover'/'logo' media asset was hidden by admins, the header drops
    // that image too rather than showing moderated content.
    const mediaRows = await pb.collection(PB_COLLECTIONS.mediaAssets).getFullList({
      filter: `restaurant = "${restaurantId}"`,
      requestKey: null,
    });
    const projectedMedia = mediaRows.map((row) => ({
      id: String(row.id),
      kind: String(row.kind ?? ""),
      moderationStatus: String(row.moderation_status ?? "live"),
      altText: String(row.alt_text ?? ""),
      isAiGenerated: row.is_ai_generated === true,
      file: String(row.file ?? ""),
    }));
    const visibleMedia = filterPublicMedia(projectedMedia);
    const hiddenKinds = new Set(
      projectedMedia.filter((m) => !visibleMedia.includes(m)).map((m) => m.kind),
    );
    const gallery: PublicGalleryImage[] = visibleMedia
      .filter((m) => m.kind === "gallery" && m.file)
      .map((m) => ({
        id: m.id,
        url: absoluteFileUrl(PB_COLLECTIONS.mediaAssets, m.id, m.file),
        altText: m.altText,
        isAiGenerated: m.isAiGenerated,
      }));

    // Gap 2: published reviews (publicReviews projects the public shape).
    const reviews: PublicReviewRow[] = await publicReviews(pb, restaurantId, 20);

    // Gap 4: operational hours — live rows + a server-side open/closed
    // verdict (computeIsCurrentlyOpen is pure; unconfigured = open).
    const { hours: hourRows, specialDays } = await loadHours(pb, restaurantId);
    const verdict = computeIsCurrentlyOpen(hourRows, specialDays);

    return {
      found: true,
      canonicalSlug,
      slugIsStale: stale || data.slug !== canonicalSlug,
      restaurant: {
        ...projected,
        // Profile header honours media moderation (Gap 5) — see above.
        coverImageUrl: hiddenKinds.has("cover") ? undefined : projected.coverImageUrl,
        logoUrl: hiddenKinds.has("logo") ? undefined : projected.logoUrl,
      },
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
      reviews,
      gallery,
      hours: {
        openNow: verdict.open,
        openSource: verdict.source,
        openReason: verdict.reason,
        days: hourRows,
        specialDays,
        // Iteration 6 §B3: today's special row ships for the banner UIs.
        specialToday: specialTodayRow(specialDays),
      },
      profile: profileDesign,
    };
  });
