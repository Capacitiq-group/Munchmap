/**
 * Menu management (iteration 3 + iteration-4 Gap 3): categories (create /
 * reorder / activate / delete) and items (create / edit / delete,
 * availability + featured toggles, dietary tags, images max 4 × 10MB with
 * client-side pre-checks, allergen disclosure) — all writes go through menu
 * server functions, so the owner rules on menu_categories / menu_items stay
 * the single authorisation boundary.
 *
 * Allergens are REAL columns now (menu_items.allergens select-multi +
 * allergen_confirmed_none bool). The editor offers the 13 locked allergens
 * as a multi-select plus an explicit "confirmed no allergens" checkbox —
 * the XOR rule (one or the other, never neither) is enforced here inline
 * and re-enforced in the server function.
 */

import { useRouter } from "@tanstack/react-router";
import { useMemo, useState } from "react";
import { Button, Card, Money, StatusBadge } from "@munchmap/ui";
import {
  menuAdminFn,
  menuCategoryCreateFn,
  menuCategoryDeleteFn,
  menuCategoryReorderFn,
  menuCategoryUpdateFn,
  menuItemCreateFn,
  menuItemDeleteFn,
  menuItemUpdateFn,
} from "../../server/menu.js";
function describeError(error: { code: string; details?: Record<string, string>; message?: string }): string {
  if (error.message) return error.message;
  if (error.details) return Object.values(error.details).join(" ");
  return `Something went wrong (${error.code}).`;
}
import { MENU_ITEM_MAX_IMAGES, validateImageFiles } from "../../lib/website-logic.js";
import { ALLERGEN_LABELS, ALLERGEN_VALUES, allergenDisclosureError, type AllergenValue } from "../../lib/allergens.js";
import type { FnError, MenuAdminDto, MenuItemImageInput } from "../../lib/api-types.js";

const DIETARY_TAG_OPTIONS = [
  { id: "vegetarian", label: "Vegetarian" },
  { id: "vegan", label: "Vegan" },
  { id: "gluten_free", label: "Gluten-free" },
  { id: "halal", label: "Halal" },
  { id: "dairy_free", label: "Dairy-free" },
  { id: "nut_free", label: "Nut-free" },
] as const;

const ALLERGEN_OPTIONS = ALLERGEN_VALUES.map((value) => ({ id: value, label: ALLERGEN_LABELS[value] }));

interface ItemFormState {
  id: string | null; // null = create
  categoryId: string;
  name: string;
  description: string;
  priceRands: string;
  isAvailable: boolean;
  isFeatured: boolean;
  dietaryTags: string[];
  allergens: AllergenValue[];
  allergenConfirmedNone: boolean;
  images: File[];
}

function emptyItemForm(categoryId: string): ItemFormState {
  return {
    id: null,
    categoryId,
    name: "",
    description: "",
    priceRands: "",
    isAvailable: true,
    isFeatured: false,
    dietaryTags: [],
    allergens: [],
    allergenConfirmedNone: false,
    images: [],
  };
}

function randsToCents(rands: string): number | null {
  const value = Number.parseFloat(rands.replace(",", "."));
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

async function fileToImageInput(file: File): Promise<MenuItemImageInput> {
  const buffer = await file.arrayBuffer();
  let binary = "";
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < bytes.length; i += 0x8000) {
    binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return {
    fileName: file.name,
    mimeType: file.type || "image/jpeg",
    base64: btoa(binary),
    sizeBytes: file.size,
  };
}

export function MenuScreen({ menu }: { menu: MenuAdminDto | null }) {
  const router = useRouter();
  const refresh = () => void router.invalidate();

  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [newCategory, setNewCategory] = useState("");
  const [itemForm, setItemForm] = useState<ItemFormState | null>(null);
  const [formError, setFormError] = useState<Record<string, string> | null>(null);
  const [busy, setBusy] = useState(false);

  const categories = menu?.categories ?? [];
  const items = menu?.items ?? [];
  const itemsByCategory = useMemo(() => {
    const map = new Map<string, MenuAdminDto["items"]>();
    for (const item of items) {
      const list = map.get(item.categoryId) ?? [];
      list.push(item);
      map.set(item.categoryId, list);
    }
    return map;
  }, [items]);

  function fail(result: { ok: false; error: FnError }) {
    setError(describeError(result.error));
  }

  async function addCategory() {
    if (!newCategory.trim()) return;
    setBusy(true);
    setError(null);
    const result = await menuCategoryCreateFn({ data: { name: newCategory.trim() } });
    setBusy(false);
    if (!result.ok) return fail(result);
    setNewCategory("");
    setNotice("Category added.");
    refresh();
  }

  async function reorderCategory(index: number, direction: -1 | 1) {
    const target = index + direction;
    if (target < 0 || target >= categories.length) return;
    const orderedIds = categories.map((category) => category.id);
    const [moved] = orderedIds.splice(index, 1);
    if (moved === undefined) return;
    orderedIds.splice(target, 0, moved);
    setBusy(true);
    const result = await menuCategoryReorderFn({ data: { orderedIds } });
    setBusy(false);
    if (!result.ok) return fail(result);
    refresh();
  }

  async function toggleCategory(category: MenuAdminDto["categories"][number]) {
    setBusy(true);
    const result = await menuCategoryUpdateFn({ data: { id: category.id, isActive: !category.isActive } });
    setBusy(false);
    if (!result.ok) return fail(result);
    refresh();
  }

  async function deleteCategory(category: MenuAdminDto["categories"][number]) {
    if (!window.confirm(`Delete category “${category.name}”? Items inside it keep existing but lose their category.`)) {
      return;
    }
    setBusy(true);
    const result = await menuCategoryDeleteFn({ data: { id: category.id } });
    setBusy(false);
    if (!result.ok) return fail(result);
    setNotice("Category deleted.");
    refresh();
  }

  async function toggleItemAvailability(item: MenuAdminDto["items"][number]) {
    setBusy(true);
    const result = await menuItemUpdateFn({
      data: { id: item.id, fields: { isAvailable: !item.isAvailable } },
    });
    setBusy(false);
    if (!result.ok) return fail(result);
    refresh();
  }

  async function toggleItemFeatured(item: MenuAdminDto["items"][number]) {
    setBusy(true);
    const result = await menuItemUpdateFn({
      data: { id: item.id, fields: { isFeatured: !item.isFeatured } },
    });
    setBusy(false);
    if (!result.ok) return fail(result);
    refresh();
  }

  async function deleteItem(item: MenuAdminDto["items"][number]) {
    if (!window.confirm(`Delete “${item.name}” from the menu?`)) return;
    setBusy(true);
    const result = await menuItemDeleteFn({ data: { id: item.id } });
    setBusy(false);
    if (!result.ok) return fail(result);
    setNotice("Item deleted.");
    refresh();
  }

  function openEditForm(item: MenuAdminDto["items"][number]) {
    setFormError(null);
    setItemForm({
      id: item.id,
      categoryId: item.categoryId,
      name: item.name,
      description: item.description,
      priceRands: (item.priceCents / 100).toFixed(2),
      isAvailable: item.isAvailable,
      isFeatured: item.isFeatured,
      dietaryTags: item.dietaryTags,
      allergens: item.allergens as AllergenValue[],
      allergenConfirmedNone: item.allergenConfirmedNone,
      images: [],
    });
  }

  function validateItemForm(state: ItemFormState): Record<string, string> {
    const errors: Record<string, string> = {};
    if (!state.name.trim()) errors.name = "Item name is required.";
    const cents = randsToCents(state.priceRands);
    if (cents === null) errors.priceRands = "Enter a price in rands (e.g. 65.50).";
    // Gap 3 XOR rule: allergens listed or confirmed-none — never neither.
    const allergenError = allergenDisclosureError(state.allergens, state.allergenConfirmedNone);
    if (allergenError) errors.allergens = allergenError;
    if (state.images.length > MENU_ITEM_MAX_IMAGES) {
      errors.images = `At most ${MENU_ITEM_MAX_IMAGES} images per item.`;
    }
    for (const issue of validateImageFiles(
      state.images.map((file) => ({ name: file.name, sizeBytes: file.size })),
      { maxCount: MENU_ITEM_MAX_IMAGES },
    )) {
      errors.images = issue.message;
      break;
    }
    return errors;
  }

  async function saveItemForm() {
    if (!itemForm) return;
    const validation = validateItemForm(itemForm);
    if (Object.keys(validation).length > 0) {
      setFormError(validation);
      return;
    }
    setBusy(true);
    setFormError(null);
    setError(null);
    const cents = randsToCents(itemForm.priceRands)!;
    const fields = {
      name: itemForm.name.trim(),
      description: itemForm.description,
      priceCents: cents,
      isAvailable: itemForm.isAvailable,
      isFeatured: itemForm.isFeatured,
      dietaryTags: itemForm.dietaryTags,
      allergens: itemForm.allergens,
      allergenConfirmedNone: itemForm.allergenConfirmedNone,
    };
    const images = await Promise.all(itemForm.images.map(fileToImageInput));
    const result =
      itemForm.id === null
        ? await menuItemCreateFn({ data: { categoryId: itemForm.categoryId, fields, images } })
        : await menuItemUpdateFn({
            data: {
              id: itemForm.id,
              categoryId: itemForm.categoryId,
              fields,
              ...(images.length > 0 ? { images } : {}),
            },
          });
    setBusy(false);
    if (!result.ok) return fail(result);
    setNotice(itemForm.id === null ? "Item added." : "Item saved.");
    setItemForm(null);
    refresh();
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Menu</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Categories, items, prices (entered in rands) and availability.
      </p>

      {error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {error}
        </p>
      ) : null}
      {notice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
          {notice}
        </p>
      ) : null}

      {/* categories */}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Categories</h2>
          <div className="flex gap-2">
            <input
              value={newCategory}
              onChange={(event) => setNewCategory(event.target.value)}
              placeholder="New category name"
              className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm dark:border-stone-600 dark:bg-stone-800"
              aria-label="New category name"
            />
            <Button variant="primary" onClick={() => void addCategory()} disabled={busy}>
              Add
            </Button>
          </div>
        </div>
        <ul className="mt-3 flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
          {categories.length === 0 ? (
            <li className="py-3 text-sm text-stone-500 dark:text-stone-400">
              No categories yet — add your first one above.
            </li>
          ) : (
            categories.map((category, index) => (
              <li key={category.id} className="flex items-center justify-between gap-3 py-2">
                <div className="flex items-center gap-2">
                  <span className="flex flex-col">
                    <button
                      type="button"
                      aria-label={`Move ${category.name} up`}
                      disabled={busy || index === 0}
                      className="text-xs text-stone-400 hover:text-stone-700 disabled:opacity-30 dark:hover:text-stone-200"
                      onClick={() => void reorderCategory(index, -1)}
                    >
                      ▲
                    </button>
                    <button
                      type="button"
                      aria-label={`Move ${category.name} down`}
                      disabled={busy || index === categories.length - 1}
                      className="text-xs text-stone-400 hover:text-stone-700 disabled:opacity-30 dark:hover:text-stone-200"
                      onClick={() => void reorderCategory(index, 1)}
                    >
                      ▼
                    </button>
                  </span>
                  <span className="text-sm font-medium text-stone-800 dark:text-stone-100">{category.name}</span>
                  <StatusBadge status={category.isActive ? "active" : "inactive"} />
                </div>
                <div className="flex gap-2">
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300"
                    onClick={() => void toggleCategory(category)}
                  >
                    {category.isActive ? "Deactivate" : "Activate"}
                  </button>
                  <button
                    type="button"
                    disabled={busy}
                    className="rounded-lg border border-red-300 px-2 py-1 text-xs text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
                    onClick={() => void deleteCategory(category)}
                  >
                    Delete
                  </button>
                </div>
              </li>
            ))
          )}
        </ul>
      </Card>

      {/* items */}
      <div className="mt-6 flex items-center justify-between">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Items</h2>
        <Button
          variant="primary"
          disabled={busy || categories.length === 0}
          onClick={() => {
            setFormError(null);
            setItemForm(emptyItemForm(categories[0]?.id ?? ""));
          }}
        >
          New item
        </Button>
      </div>

      {categories.map((category) => {
        const categoryItems = itemsByCategory.get(category.id) ?? [];
        return (
          <div key={category.id} className="mt-4">
            <p className="text-sm font-medium text-stone-500 dark:text-stone-400">{category.name}</p>
            {categoryItems.length === 0 ? (
              <p className="mt-1 text-xs text-stone-400">No items in this category.</p>
            ) : (
              <ul className="mt-1 flex flex-col divide-y divide-stone-100 dark:divide-stone-800">
                {categoryItems.map((item) => (
                  <li key={item.id} className="flex flex-wrap items-center justify-between gap-3 py-2">
                    <div className="min-w-0">
                      <p className="text-sm font-medium text-stone-800 dark:text-stone-100">
                        {item.name}
                        {item.isFeatured ? (
                          <span className="ml-2 rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-medium text-amber-800 dark:bg-amber-900/40 dark:text-amber-200">
                            featured
                          </span>
                        ) : null}
                      </p>
                      <p className="text-xs text-stone-500 dark:text-stone-400">
                        <Money cents={item.priceCents} className="font-medium" />
                        {item.dietaryTags.length > 0 ? ` · ${item.dietaryTags.join(", ")}` : ""}
                        {item.allergens.length > 0
                          ? ` · allergens: ${item.allergens
                              .map((a) => (ALLERGEN_LABELS as Record<string, string>)[a] ?? a)
                              .join(", ")}`
                          : item.allergenConfirmedNone
                            ? " · no allergens (confirmed)"
                            : " · allergens undisclosed"}
                        {item.imageNames.length > 0 ? ` · ${item.imageNames.length} image(s)` : ""}
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300"
                        onClick={() => void toggleItemAvailability(item)}
                      >
                        {item.isAvailable ? "Mark unavailable" : "Mark available"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300"
                        onClick={() => void toggleItemFeatured(item)}
                      >
                        {item.isFeatured ? "Unfeature" : "Feature"}
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs text-stone-600 disabled:opacity-50 dark:border-stone-600 dark:text-stone-300"
                        onClick={() => openEditForm(item)}
                      >
                        Edit
                      </button>
                      <button
                        type="button"
                        disabled={busy}
                        className="rounded-lg border border-red-300 px-2 py-1 text-xs text-red-700 disabled:opacity-50 dark:border-red-800 dark:text-red-300"
                        onClick={() => void deleteItem(item)}
                      >
                        Delete
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}

      {/* item editor */}
      {itemForm ? (
        <div className="fixed inset-0 z-40 flex items-center justify-center bg-stone-900/40 p-4" role="dialog" aria-modal="true">
          <Card className="max-h-[90vh] w-full max-w-xl overflow-y-auto dark:border-stone-800 dark:bg-stone-900">
            <div className="flex items-center justify-between">
              <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
                {itemForm.id === null ? "New menu item" : "Edit menu item"}
              </h2>
              <Button variant="secondary" onClick={() => setItemForm(null)}>
                Cancel
              </Button>
            </div>

            <div className="mt-4 grid gap-3">
              <label className="text-sm">
                <span className="text-stone-600 dark:text-stone-300">Name</span>
                <input
                  value={itemForm.name}
                  onChange={(event) => setItemForm({ ...itemForm, name: event.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
                />
                {formError?.name ? <span className="mt-1 block text-xs text-red-600">{formError.name}</span> : null}
              </label>

              <label className="text-sm">
                <span className="text-stone-600 dark:text-stone-300">Category</span>
                <select
                  value={itemForm.categoryId}
                  onChange={(event) => setItemForm({ ...itemForm, categoryId: event.target.value })}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
                >
                  {categories.map((category) => (
                    <option key={category.id} value={category.id}>
                      {category.name}
                    </option>
                  ))}
                </select>
              </label>

              <label className="text-sm">
                <span className="text-stone-600 dark:text-stone-300">Price (rands — stored as cents)</span>
                <input
                  value={itemForm.priceRands}
                  onChange={(event) => setItemForm({ ...itemForm, priceRands: event.target.value })}
                  inputMode="decimal"
                  placeholder="65.50"
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
                />
                {formError?.priceRands ? (
                  <span className="mt-1 block text-xs text-red-600">{formError.priceRands}</span>
                ) : null}
              </label>

              <label className="text-sm">
                <span className="text-stone-600 dark:text-stone-300">Description</span>
                <textarea
                  value={itemForm.description}
                  onChange={(event) => setItemForm({ ...itemForm, description: event.target.value })}
                  rows={3}
                  className="mt-1 w-full rounded-lg border border-stone-300 px-3 py-2 dark:border-stone-600 dark:bg-stone-800"
                />
              </label>

              <fieldset className="text-sm">
                <legend className="text-stone-600 dark:text-stone-300">Allergens</legend>
                <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
                  {ALLERGEN_OPTIONS.map((allergen) => (
                    <label key={allergen.id} className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={itemForm.allergens.includes(allergen.id)}
                        onChange={(event) =>
                          setItemForm((current) => {
                            if (!current) return current;
                            const next = event.target.checked
                              ? [...current.allergens, allergen.id]
                              : current.allergens.filter((entry) => entry !== allergen.id);
                            // Ticking an allergen clears "confirmed none" (XOR).
                            return { ...current, allergens: next, allergenConfirmedNone: event.target.checked ? false : current.allergenConfirmedNone };
                          })
                        }
                      />
                      {allergen.label}
                    </label>
                  ))}
                </div>
                <label className="mt-2 flex items-center gap-2 text-xs">
                  <input
                    type="checkbox"
                    checked={itemForm.allergenConfirmedNone}
                    onChange={(event) =>
                      setItemForm((current) =>
                        current
                          ? {
                              ...current,
                              allergenConfirmedNone: event.target.checked,
                              // Confirming none clears any ticked allergens (XOR).
                              allergens: event.target.checked ? [] : current.allergens,
                            }
                          : current,
                      )
                    }
                  />
                  This item contains none of the listed allergens (confirmed)
                </label>
                {formError?.allergens ? (
                  <span className="mt-1 block text-xs text-red-600">{formError.allergens}</span>
                ) : null}
              </fieldset>

              <fieldset className="text-sm">
                <legend className="text-stone-600 dark:text-stone-300">Dietary tags</legend>
                <div className="mt-1 flex flex-wrap gap-2">
                  {DIETARY_TAG_OPTIONS.map((tag) => (
                    <label key={tag.id} className="flex items-center gap-1 text-xs">
                      <input
                        type="checkbox"
                        checked={itemForm.dietaryTags.includes(tag.id)}
                        onChange={(event) =>
                          setItemForm({
                            ...itemForm,
                            dietaryTags: event.target.checked
                              ? [...itemForm.dietaryTags, tag.id]
                              : itemForm.dietaryTags.filter((entry) => entry !== tag.id),
                          })
                        }
                      />
                      {tag.label}
                    </label>
                  ))}
                </div>
              </fieldset>

              <div className="flex gap-4 text-sm">
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={itemForm.isAvailable}
                    onChange={(event) => setItemForm({ ...itemForm, isAvailable: event.target.checked })}
                  />
                  Available
                </label>
                <label className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={itemForm.isFeatured}
                    onChange={(event) => setItemForm({ ...itemForm, isFeatured: event.target.checked })}
                  />
                  Featured
                </label>
              </div>

              <label className="text-sm">
                <span className="text-stone-600 dark:text-stone-300">
                  Images (max {MENU_ITEM_MAX_IMAGES}, 10MB each)
                </span>
                <input
                  type="file"
                  accept="image/*"
                  multiple
                  onChange={(event) =>
                    setItemForm({ ...itemForm, images: Array.from(event.target.files ?? []) })
                  }
                  className="mt-1 w-full text-sm"
                />
                {formError?.images ? <span className="mt-1 block text-xs text-red-600">{formError.images}</span> : null}
                <span className="mt-1 block text-xs text-stone-400">
                  {itemForm.id !== null
                    ? "Uploading new images replaces the current set; leave empty to keep them."
                    : "JPG/PNG/WebP."}
                </span>
              </label>

              <div className="mt-2 flex justify-end gap-2">
                <Button variant="secondary" onClick={() => setItemForm(null)}>
                  Cancel
                </Button>
                <Button variant="primary" onClick={() => void saveItemForm()} disabled={busy}>
                  {busy ? "Saving…" : "Save item"}
                </Button>
              </div>
            </div>
          </Card>
        </div>
      ) : null}
    </section>
  );
}
