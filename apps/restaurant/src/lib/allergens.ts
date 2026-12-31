/**
 * Allergen disclosure (iteration-4 Gap 3) — the restaurant-side validation
 * helper + option list shared by the menu editor and the menu server
 * functions.
 *
 * menu_items.allergens is a select-multi of 13 locked values and
 * allergen_confirmed_none is an explicit bool. The disclosure rule is XOR:
 * either the item lists allergens, OR the restaurant confirms there are
 * none — an item with neither is undisclosed and MUST NOT save (South
 * African allergen-labelling honesty: silence is not a valid disclosure).
 */

export const ALLERGEN_VALUES = [
  "gluten",
  "dairy",
  "eggs",
  "nuts",
  "peanuts",
  "soy",
  "fish",
  "shellfish",
  "sesame",
  "mustard",
  "sulphites",
  "lupin",
  "molluscs",
] as const;

export type AllergenValue = (typeof ALLERGEN_VALUES)[number];

export const ALLERGEN_LABELS: Record<AllergenValue, string> = {
  gluten: "Gluten",
  dairy: "Dairy",
  eggs: "Eggs",
  nuts: "Nuts",
  peanuts: "Peanuts",
  soy: "Soy",
  fish: "Fish",
  shellfish: "Shellfish",
  sesame: "Sesame",
  mustard: "Mustard",
  sulphites: "Sulphites",
  lupin: "Lupin",
  molluscs: "Molluscs",
};

const ALLERGEN_SET: ReadonlySet<string> = new Set(ALLERGEN_VALUES);

/** Keeps only values in the locked schema select. */
export function cleanAllergens(value: unknown): AllergenValue[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (v): v is AllergenValue => typeof v === "string" && ALLERGEN_SET.has(v),
  );
}

/**
 * The XOR rule: allergens listed XOR confirmed-none. Returns the inline
 * error message (null when the disclosure is valid).
 */
export function allergenDisclosureError(allergens: AllergenValue[], confirmedNone: boolean): string | null {
  if (allergens.length > 0 && confirmedNone) {
    return "Either list allergens or confirm none — not both.";
  }
  if (allergens.length === 0 && !confirmedNone) {
    return "disclose allergens or confirm none";
  }
  return null;
}
