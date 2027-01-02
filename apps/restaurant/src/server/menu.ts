/**
 * Menu management server functions (iteration 3 + iteration-4 Gap 3).
 *
 * Categories and items are written with the user's own token — the
 * menu_categories / menu_items create/update/delete rules are exactly the
 * owner guard, so PocketBase enforces membership + role server-side (a
 * non-owner member gets a clean "forbidden" result).
 *
 * Images ride as multipart FormData built on the server from base64
 * payloads, with the 4-image / 10MB limits enforced HERE as well as in the
 * client (client checks are UX; the server check is the boundary).
 *
 * Allergens (iteration-4 Gap 3): menu_items.allergens select-multi +
 * allergen_confirmed_none are REAL columns now. The XOR rule (disclose
 * allergens or confirm none — never neither, never both) is enforced here
 * server-side; the legacy "Allergens: …" description line from the
 * pre-column approach is stripped from descriptions and no longer written.
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import { allergenDisclosureError, cleanAllergens } from "../lib/allergens.js";
import type { AllergenValue } from "../lib/allergens.js";
import type { MenuAdminDto, MenuItemImageInput } from "../lib/api-types.js";
import { requireCapability, GuardError, fnError, fnOk, num, requireMembership, str, toFnError } from "./fn-kit.js";

const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
const ITEM_MAX_IMAGES = 4;
const DIETARY_TAGS = new Set(["vegetarian", "vegan", "gluten_free", "halal", "dairy_free", "nut_free"]);
const MAX_PRICE_CENTS = 10_000_000; // R100 000 — catches rands/cents mix-ups
const LEGACY_ALLERGENS_LINE_RE = /\n?Allergens:.*$/s;

interface ItemFieldsInput {
  name?: unknown;
  description?: unknown;
  priceCents?: unknown;
  isAvailable?: unknown;
  isFeatured?: unknown;
  dietaryTags?: unknown;
  allergens?: unknown;
  allergenConfirmedNone?: unknown;
}

/** Strips the legacy "Allergens: …" trailing line (pre-column approach). */
function cleanDescription(value: string): string {
  return value.replace(LEGACY_ALLERGENS_LINE_RE, "").trimEnd();
}

/**
 * The XOR allergen disclosure check (allergens listed XOR confirmed-none).
 * Throws a field error naming the field so the editor can inline it.
 */
function validateAllergenFields(fields: ItemFieldsInput): { allergens: AllergenValue[]; confirmedNone: boolean } {
  const allergens = cleanAllergens(fields.allergens);
  const confirmedNone = fields.allergenConfirmedNone === true;
  const error = allergenDisclosureError(allergens, confirmedNone);
  if (error) {
    throw new GuardError("invalid_input", { allergens: error });
  }
  return { allergens, confirmedNone };
}

function cleanDietaryTags(value: unknown): string[] {
  if (!Array.isArray(value)) return [];
  return value.filter((tag): tag is string => typeof tag === "string" && DIETARY_TAGS.has(tag));
}

function validatePriceCents(value: unknown): number {
  const price = Number(value);
  if (!Number.isInteger(price) || price < 0 || price > MAX_PRICE_CENTS) {
    throw new GuardError("invalid_input", { priceCents: "Price must be between R0 and R100 000." });
  }
  return price;
}

function validateImages(images: unknown): MenuItemImageInput[] {
  if (!Array.isArray(images) || images.length === 0) return [];
  if (images.length > ITEM_MAX_IMAGES) {
    throw new GuardError("invalid_input", {
      images: `Menu items take at most ${ITEM_MAX_IMAGES} images.`,
    });
  }
  return images.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new GuardError("invalid_input", { [`images.${index}`]: "Invalid image payload." });
    }
    const image = entry as Record<string, unknown>;
    const fileName = str(image, "fileName");
    const mimeType = str(image, "mimeType", "image/jpeg");
    const base64 = str(image, "base64");
    const sizeBytes = Number(image.sizeBytes);
    if (!fileName || !base64) {
      throw new GuardError("invalid_input", { [`images.${index}`]: "Image file is required." });
    }
    const buffer = Buffer.from(base64, "base64");
    if (!Number.isFinite(sizeBytes) || sizeBytes <= 0 || sizeBytes > IMAGE_MAX_BYTES || buffer.byteLength > IMAGE_MAX_BYTES) {
      throw new GuardError("invalid_input", {
        [`images.${index}`]: "Images are limited to 10MB each.",
      });
    }
    return { fileName, mimeType, base64, sizeBytes: buffer.byteLength };
  });
}

function buildItemFormData(
  restaurantId: string,
  fields: ItemFieldsInput,
  images: MenuItemImageInput[],
): FormData {
  const description = typeof fields.description === "string" ? cleanDescription(fields.description.slice(0, 2000)) : "";
  // Gap 3 XOR check — throws a field error when the disclosure is missing.
  const { allergens, confirmedNone } = validateAllergenFields(fields);
  const fd = new FormData();
  fd.append("restaurant", restaurantId);
  fd.append("name", str(fields as Record<string, unknown>, "name").slice(0, 150));
  fd.append("description", description);
  fd.append("price_cents", String(validatePriceCents(fields.priceCents)));
  fd.append("is_available", fields.isAvailable === false ? "false" : "true");
  fd.append("is_featured", fields.isFeatured === true ? "true" : "false");
  for (const tag of cleanDietaryTags(fields.dietaryTags)) {
    fd.append("dietary_tags", tag);
  }
  for (const allergen of allergens) {
    fd.append("allergens", allergen);
  }
  fd.append("allergen_confirmed_none", confirmedNone ? "true" : "false");
  for (const image of images) {
    const bytes = new Uint8Array(Buffer.from(image.base64, "base64"));
    fd.append("images", new Blob([bytes], { type: image.mimeType }), image.fileName);
  }
  return fd;
}

// ---------------------------------------------------------------------------
// reads
// ---------------------------------------------------------------------------

export const menuAdminFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<import("../lib/api-types.js").FnResult<MenuAdminDto>> => {
    try {
      const guard = await requireCapability("menu");
      const categoryRows = await guard.userPb
        .collection(PB_COLLECTIONS.menuCategories)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "display_order,name",
          requestKey: null,
        });
      const itemRows = await guard.userPb
        .collection(PB_COLLECTIONS.menuItems)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "name",
          requestKey: null,
        });

      return fnOk({
        categories: categoryRows.map((row) => {
          const r = row as unknown as Record<string, unknown>;
          return {
            id: row.id,
            name: str(r, "name"),
            displayOrder: num(r, "display_order"),
            isActive: r.is_active !== false,
          };
        }),
        items: itemRows.map((row) => {
          const r = row as unknown as Record<string, unknown>;
          const images = Array.isArray(r.images) ? (r.images as unknown[]).map(String) : [];
          const description = str(r, "description");
          return {
            id: row.id,
            categoryId: str(r, "category"),
            name: str(r, "name"),
            // Legacy "Allergens: …" lines (pre-column approach) are stripped.
            description: cleanDescription(description),
            priceCents: num(r, "price_cents"),
            isAvailable: r.is_available !== false,
            isFeatured: r.is_featured === true,
            dietaryTags: Array.isArray(r.dietary_tags) ? (r.dietary_tags as unknown[]).map(String) : [],
            imageNames: images,
            // Gap 3: real allergen columns.
            allergens: cleanAllergens(r.allergens),
            allergenConfirmedNone: r.allergen_confirmed_none === true,
          };
        }),
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

// ---------------------------------------------------------------------------
// categories
// ---------------------------------------------------------------------------

export const menuCategoryCreateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { name: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ id: string }>> => {
    try {
      const guard = await requireCapability("menu");
      const name = data.name.trim().slice(0, 120);
      if (!name) return fnError("invalid_input", { name: "Category name is required." });
      const existing = await guard.userPb
        .collection(PB_COLLECTIONS.menuCategories)
        .getFullList({ filter: `restaurant = "${guard.restaurantId}"`, requestKey: null });
      const displayOrder = existing.reduce((max, row) => Math.max(max, num(row as unknown as Record<string, unknown>, "display_order")), 0) + 1;
      const record = await guard.userPb.collection(PB_COLLECTIONS.menuCategories).create({
        restaurant: guard.restaurantId,
        name,
        display_order: displayOrder,
        is_active: true,
      });
      return fnOk({ id: record.id });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const menuCategoryUpdateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { id: string; name?: string; isActive?: boolean })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ updated: true }>> => {
    try {
      const guard = await requireCapability("menu");
      const update: Record<string, unknown> = {};
      if (typeof data.name === "string") {
        const name = data.name.trim().slice(0, 120);
        if (!name) return fnError("invalid_input", { name: "Category name is required." });
        update.name = name;
      }
      if (typeof data.isActive === "boolean") update.is_active = data.isActive;
      if (Object.keys(update).length === 0) return fnOk({ updated: true });
      await guard.userPb.collection(PB_COLLECTIONS.menuCategories).update(data.id, update);
      return fnOk({ updated: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

/** Whole-list reorder: display_order is renumbered 1..n in the given order. */
export const menuCategoryReorderFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { orderedIds: string[] })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ updated: true }>> => {
    try {
      const guard = await requireCapability("menu");
      if (!Array.isArray(data.orderedIds) || data.orderedIds.length === 0) {
        return fnError("invalid_input", { orderedIds: "Nothing to reorder." });
      }
      let order = 1;
      for (const id of data.orderedIds) {
        await guard.userPb.collection(PB_COLLECTIONS.menuCategories).update(id, {
          display_order: order++,
        });
      }
      return fnOk({ updated: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const menuCategoryDeleteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { id: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ deleted: true }>> => {
    try {
      const guard = await requireCapability("menu");
      await guard.userPb.collection(PB_COLLECTIONS.menuCategories).delete(data.id);
      return fnOk({ deleted: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

// ---------------------------------------------------------------------------
// items
// ---------------------------------------------------------------------------

export const menuItemCreateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as {
      categoryId: string;
      fields: ItemFieldsInput;
      images?: unknown;
    },
  )
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ id: string }>> => {
    try {
      const guard = await requireCapability("menu");
      const name = str(data.fields as Record<string, unknown>, "name").trim();
      if (!name) return fnError("invalid_input", { name: "Item name is required." });
      if (!data.categoryId) return fnError("invalid_input", { categoryId: "Pick a category." });
      const images = validateImages(data.images);
      const record = await guard.userPb
        .collection(PB_COLLECTIONS.menuItems)
        .create(buildItemFormData(guard.restaurantId, data.fields, images));
      return fnOk({ id: record.id });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

/**
 * Item edit. When `images` is supplied the file set is REPLACED (PocketBase
 * multipart semantics); omit it to keep the current images.
 */
export const menuItemUpdateFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    input as {
      id: string;
      categoryId?: string;
      fields: ItemFieldsInput;
      images?: unknown;
    },
  )
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ updated: true }>> => {
    try {
      const guard = await requireCapability("menu");
      const update: Record<string, unknown> = {};
      const fields = data.fields as Record<string, unknown>;
      if (typeof fields.name === "string") {
        const name = fields.name.trim().slice(0, 150);
        if (!name) return fnError("invalid_input", { name: "Item name is required." });
        update.name = name;
      }
      if (typeof fields.description === "string") {
        update.description = cleanDescription(fields.description.slice(0, 2000));
      }
      // Gap 3: allergen disclosure — only when the editor sent allergen
      // fields at all (availability/featured toggles never touch them).
      if (fields.allergens !== undefined || fields.allergenConfirmedNone !== undefined) {
        const { allergens, confirmedNone } = validateAllergenFields(fields);
        update.allergens = allergens;
        update.allergen_confirmed_none = confirmedNone;
      }
      if (fields.priceCents !== undefined) {
        update.price_cents = validatePriceCents(fields.priceCents);
      }
      if (typeof fields.isAvailable === "boolean") update.is_available = fields.isAvailable;
      if (typeof fields.isFeatured === "boolean") update.is_featured = fields.isFeatured;
      if (Array.isArray(fields.dietaryTags)) update.dietary_tags = cleanDietaryTags(fields.dietaryTags);
      if (data.categoryId) update.category = data.categoryId;

      if (Array.isArray(data.images) && data.images.length > 0) {
        const images = validateImages(data.images);
        const fd = new FormData();
        for (const [key, value] of Object.entries(update)) {
          if (Array.isArray(value)) {
            for (const entry of value) fd.append(key, String(entry));
          } else {
            fd.append(key, String(value));
          }
        }
        for (const image of images) {
          const bytes = new Uint8Array(Buffer.from(image.base64, "base64"));
          fd.append("images", new Blob([bytes], { type: image.mimeType }), image.fileName);
        }
        await guard.userPb.collection(PB_COLLECTIONS.menuItems).update(data.id, fd);
        return fnOk({ updated: true });
      }

      if (Object.keys(update).length === 0) return fnOk({ updated: true });
      await guard.userPb.collection(PB_COLLECTIONS.menuItems).update(data.id, update);
      return fnOk({ updated: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const menuItemDeleteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { id: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<{ deleted: true }>> => {
    try {
      const guard = await requireCapability("menu");
      await guard.userPb.collection(PB_COLLECTIONS.menuItems).delete(data.id);
      return fnOk({ deleted: true });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });
