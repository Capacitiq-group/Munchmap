/**
 * SA cuisine taxonomy (mirrors apps/customer/src/lib/sa-cuisines.ts — the
 * 12-category customer-facing South African food taxonomy; kept in sync by
 * convention since apps do not import from each other).
 */
export interface SaCuisine {
  name: string;
  slug: string;
}

export const SA_CUISINES: SaCuisine[] = [
  { name: "Braai & Grills", slug: "braai-grills" },
  { name: "Burgers", slug: "burgers" },
  { name: "Pizza", slug: "pizza" },
  { name: "Chicken", slug: "chicken" },
  { name: "Curries & Bunny Chow", slug: "curries-bunny-chow" },
  { name: "Seafood", slug: "seafood" },
  { name: "Sushi", slug: "sushi" },
  { name: "Bakery & Coffee", slug: "bakery-coffee" },
  { name: "Fast Food", slug: "fast-food" },
  { name: "Healthy & Salads", slug: "healthy-salads" },
  { name: "Desserts", slug: "desserts" },
  { name: "Drinks", slug: "drinks" },
];

export const SA_CUISINE_NAMES: string[] = SA_CUISINES.map((c) => c.name);
