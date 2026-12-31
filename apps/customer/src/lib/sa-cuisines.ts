/**
 * SA cuisine taxonomy (iteration 3 home grid + discover dropdown).
 *
 * These 12 entries are the customer-facing South African food taxonomy. Each
 * maps to a `cuisines` collection slug — tiles/filters link to
 * /discover?cuisine={slug} and the server resolves supply through the
 * cuisines + restaurant_cuisines join, so the taxonomy NEVER hardcodes
 * restaurant names.
 */
export interface SaCuisine {
  name: string;
  slug: string;
  /** One-line blurb shown on the home taxonomy tile. */
  blurb: string;
}

export const SA_CUISINES: SaCuisine[] = [
  { name: "Braai & Grills", slug: "braai-grills", blurb: "Flame-grilled classics" },
  { name: "Burgers", slug: "burgers", blurb: "Smash, stack, roll" },
  { name: "Pizza", slug: "pizza", blurb: "Wood-fired to pan" },
  { name: "Chicken", slug: "chicken", blurb: "Fried, peri-peri, roasted" },
  { name: "Curries & Bunny Chow", slug: "curries-bunny-chow", blurb: "Durban's hollowed loaf" },
  { name: "Seafood", slug: "seafood", blurb: "Hake, prawns, snoek" },
  { name: "Sushi", slug: "sushi", blurb: "Rolls, platters, poke" },
  { name: "Bakery & Coffee", slug: "bakery-coffee", blurb: "Fresh bakes + roasts" },
  { name: "Fast Food", slug: "fast-food", blurb: "Quick and familiar" },
  { name: "Healthy & Salads", slug: "healthy-salads", blurb: "Light and green" },
  { name: "Desserts", slug: "desserts", blurb: "Sweet endings" },
  { name: "Drinks", slug: "drinks", blurb: "Coolers, coffees, juice" },
];

export const SA_CUISINE_SLUGS: string[] = SA_CUISINES.map((c) => c.slug);

export function saCuisineBySlug(slug: string): SaCuisine | undefined {
  return SA_CUISINES.find((c) => c.slug === slug);
}

/** Display name for a slug; falls back to the slug itself. */
export function saCuisineName(slug: string): string {
  return saCuisineBySlug(slug)?.name ?? slug;
}
