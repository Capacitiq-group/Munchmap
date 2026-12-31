/**
 * Allergen disclosure (iteration-4 Gap 3) — customer-side DISPLAY helper.
 *
 * menu_items.allergens is a select-multi of 13 locked values plus the
 * explicit allergen_confirmed_none bool:
 *  - allergens listed        → render one chip per allergen;
 *  - confirmed_none          → render a single "No allergens" chip;
 *  - neither (undisclosed)   → render nothing (honest: no claim is made).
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

export interface AllergenDisclosure {
  allergens?: unknown;
  allergenConfirmedNone?: boolean;
}

export type AllergenDisplay =
  | { kind: "list"; values: AllergenValue[]; labels: string[] }
  | { kind: "none"; labels: ["No allergens"] }
  | { kind: "undisclosed"; labels: [] };

/**
 * Pure projection of a menu item's allergen columns to the chip list.
 * Unknown/select values outside the locked list are dropped so the public
 * UI can never render an arbitrary string.
 */
export function allergenDisplay(item: AllergenDisclosure): AllergenDisplay {
  const values = Array.isArray(item.allergens)
    ? (item.allergens.filter(
        (v): v is AllergenValue =>
          typeof v === "string" && (ALLERGEN_VALUES as readonly string[]).includes(v),
      ) as AllergenValue[])
    : [];
  if (values.length > 0) {
    return { kind: "list", values, labels: values.map((v) => ALLERGEN_LABELS[v]) };
  }
  if (item.allergenConfirmedNone === true) {
    return { kind: "none", labels: ["No allergens"] };
  }
  return { kind: "undisclosed", labels: [] };
}
