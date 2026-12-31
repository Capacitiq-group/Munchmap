/**
 * JSON-LD builders for the public SSR pages (iteration 3 §11).
 * Restaurant + LocalBusiness on profile pages, Menu for the menu, Product
 * per dish row. Money is formatted as ZAR decimal strings per schema.org.
 * Builders are pure so the structured output is unit-testable.
 */
import { formatZar } from "@munchmap/ui";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@munchmap/types";

export function canonicalUrl(origin: string, path: string): string {
  const cleanOrigin = origin.replace(/\/$/, "");
  const cleanPath = path.startsWith("/") ? path : `/${path}`;
  return `${cleanOrigin}${cleanPath}`;
}

interface RestaurantLdInput {
  restaurant: PublicRestaurantDto;
  origin: string;
  imageUrl?: string;
  /** Price floor/ceiling over available menu items, in cents. */
  menuPriceRangeCents?: { min: number; max: number };
}

/** Restaurant + LocalBusiness graph for the profile page. */
export function restaurantJsonLd(input: RestaurantLdInput): Record<string, unknown> {
  const { restaurant: r, origin } = input;
  const url = canonicalUrl(origin, `/restaurants/${r.slug}`);
  const servesCuisine = r.cuisines.length > 0 ? r.cuisines : undefined;
  const priceRange =
    input.menuPriceRangeCents && input.menuPriceRangeCents.max > 0
      ? `R${Math.ceil(input.menuPriceRangeCents.min / 100)} - R${Math.ceil(input.menuPriceRangeCents.max / 100)}`
      : undefined;
  return {
    "@context": "https://schema.org",
    "@type": "Restaurant",
    name: r.name,
    url,
    ...(r.description ? { description: r.description } : {}),
    ...(input.imageUrl ? { image: input.imageUrl } : {}),
    ...(servesCuisine ? { servesCuisine } : {}),
    ...(priceRange ? { priceRange } : {}),
    ...(r.city ? { address: { "@type": "PostalAddress", addressLocality: r.city, addressCountry: "ZA" } } : {}),
    ...(r.reviewCount > 0
      ? {
          aggregateRating: {
            "@type": "AggregateRating",
            ratingValue: Number(r.averageRating.toFixed(1)),
            reviewCount: r.reviewCount,
          },
        }
      : {}),
    acceptsReservations: "False",
    hasMenu: canonicalUrl(origin, `/restaurants/${r.slug}#menu`),
    "@graph": [
      {
        "@type": "LocalBusiness",
        "@id": `${url}#business`,
        name: r.name,
        url,
        ...(r.city ? { address: { "@type": "PostalAddress", addressLocality: r.city, addressCountry: "ZA" } } : {}),
      },
    ],
  };
}

/** Menu + hasMenuSection + Product per dish row (dish-level structured data). */
export function menuJsonLd(input: {
  restaurant: PublicRestaurantDto;
  origin: string;
  categories: Array<{ id: string; name: string }>;
  items: PublicMenuItemDto[];
}): Record<string, unknown> {
  const url = canonicalUrl(input.origin, `/restaurants/${input.restaurant.slug}`);
  const sections = input.categories
    .map((category) => {
      const inCategory = input.items.filter((i) => i.categoryId === category.id);
      if (inCategory.length === 0) return null;
      return {
        "@type": "MenuSection",
        name: category.name,
        hasMenuItems: inCategory.map((item) => menuItemJsonLd(item, input.restaurant, input.origin)),
      };
    })
    .filter((s): s is NonNullable<typeof s> => s !== null);
  return {
    "@context": "https://schema.org",
    "@type": "Menu",
    "@id": `${url}#menu`,
    name: `${input.restaurant.name} menu`,
    inLanguage: "en-ZA",
    hasMenuSection: sections,
  };
}

/** Product for a dish row (dish-level structured data on the profile page). */
export function menuItemJsonLd(
  item: PublicMenuItemDto,
  restaurant: PublicRestaurantDto,
  origin: string,
): Record<string, unknown> {
  return {
    "@type": "MenuItem",
    name: item.name,
    ...(item.description ? { description: item.description } : {}),
    ...(item.imageUrls.length > 0 ? { image: item.imageUrls } : {}),
    offers: {
      "@type": "Offer",
      price: (item.priceCents / 100).toFixed(2),
      priceCurrency: "ZAR",
      availability: item.isAvailable ? "https://schema.org/InStock" : "https://schema.org/OutOfStock",
      offeredBy: {
        "@type": "Restaurant",
        name: restaurant.name,
        url: canonicalUrl(origin, `/restaurants/${restaurant.slug}`),
      },
    },
  };
}

/** Compact per-dish JSON-LD rendered next to each dish row. */
export function dishJsonLdScript(item: PublicMenuItemDto, restaurant: PublicRestaurantDto, origin: string): string {
  return JSON.stringify({
    "@context": "https://schema.org",
    ...menuItemJsonLd(item, restaurant, origin),
  });
}

/** Display price used in JSON-LD contexts (single source: formatZar). */
export function zarPriceLabel(cents: number): string {
  return formatZar(cents);
}
