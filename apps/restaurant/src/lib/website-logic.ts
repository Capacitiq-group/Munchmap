/**
 * Client-safe website-editor logic (iteration 3): bounded section reordering,
 * upload validation and the publish-payload builder with the mandatory-field
 * client pre-check. Pure functions — unit-tested in src/lib/__tests__.
 *
 * NOTE: this module must stay importable from both client and server code —
 * no server-only dependencies here.
 */

import { SECTION_ORDER_BY_PRESET, type LayoutPreset, type ProfileSection } from "@munchmap/types";
import type { DayHours, DayKey, WeeklyHours } from "./api-types.js";

// ---------------------------------------------------------------------------
// bounded section reorder
// ---------------------------------------------------------------------------

/**
 * Moves a section within the current order. Clamps both indices and never
 * adds, removes or duplicates entries — the result is always a permutation
 * of the input.
 */
export function reorderSections<T>(order: T[], from: number, to: number): T[] {
  if (order.length === 0) return [];
  const fromIdx = Math.max(0, Math.min(order.length - 1, Math.floor(from)));
  const toIdx = Math.max(0, Math.min(order.length - 1, Math.floor(to)));
  if (fromIdx === toIdx) return [...order];
  const next = [...order];
  const [moved] = next.splice(fromIdx, 1);
  if (moved === undefined) return [...order];
  next.splice(toIdx, 0, moved);
  return next;
}

/**
 * Bounded reorder for a layout preset: after the move, the result is checked
 * against SECTION_ORDER_BY_PRESET[preset] — it must contain exactly that
 * section set (reordering allowed, removal NOT). If the input ever drifts
 * from the preset set (corrupted draft), the preset default is returned.
 */
export function reorderBoundedSections(
  preset: LayoutPreset,
  order: ProfileSection[],
  from: number,
  to: number,
): ProfileSection[] {
  const allowed = SECTION_ORDER_BY_PRESET[preset] ?? [];
  const allowedSet = new Set<string>(allowed);
  const result = reorderSections(order, from, to);
  const inPreset = result.filter((s) => allowedSet.has(s));
  const matches =
    inPreset.length === allowed.length && new Set(inPreset).size === allowed.length;
  return matches ? inPreset : [...allowed];
}

/** Convenience wrappers for the editor's up/down buttons. */
export function moveSectionUp(preset: LayoutPreset, order: ProfileSection[], index: number): ProfileSection[] {
  return reorderBoundedSections(preset, order, index, index - 1);
}

export function moveSectionDown(preset: LayoutPreset, order: ProfileSection[], index: number): ProfileSection[] {
  return reorderBoundedSections(preset, order, index, index + 1);
}

// ---------------------------------------------------------------------------
// image upload validation (client-side pre-check; the server re-validates)
// ---------------------------------------------------------------------------

export const IMAGE_MAX_BYTES = 10 * 1024 * 1024; // 10MB per image

export interface ImageFileLike {
  name: string;
  sizeBytes: number;
}

export interface ImageFileListIssue {
  file: string;
  code: "too_many" | "too_large";
  message: string;
}

/**
 * Validates a candidate list of image files against a maximum count and the
 * 10MB-per-image limit. Returns one issue per offending file.
 */
export function validateImageFiles(
  files: ImageFileLike[],
  opts: { maxCount: number; maxBytes?: number },
): ImageFileListIssue[] {
  const maxBytes = opts.maxBytes ?? IMAGE_MAX_BYTES;
  const issues: ImageFileListIssue[] = [];
  files.forEach((file, index) => {
    if (index >= opts.maxCount) {
      issues.push({
        file: file.name,
        code: "too_many",
        message: `At most ${opts.maxCount} image${opts.maxCount === 1 ? "" : "s"} allowed.`,
      });
    }
    if (file.sizeBytes > maxBytes) {
      issues.push({
        file: file.name,
        code: "too_large",
        message: `${file.name} exceeds the ${Math.round(maxBytes / (1024 * 1024))}MB limit.`,
      });
    }
  });
  return issues;
}

export const GALLERY_MAX_IMAGES = 20;
export const MENU_ITEM_MAX_IMAGES = 4;

// ---------------------------------------------------------------------------
// trading hours (kept in the profile snapshot — schema has no hours columns)
// ---------------------------------------------------------------------------

export const DAY_KEYS: DayKey[] = ["mon", "tue", "wed", "thu", "fri", "sat", "sun"];

export const DAY_LABELS: Record<DayKey, string> = {
  mon: "Monday",
  tue: "Tuesday",
  wed: "Wednesday",
  thu: "Thursday",
  fri: "Friday",
  sat: "Saturday",
  sun: "Sunday",
};

const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

export function isValidTime(value: string): boolean {
  return TIME_RE.test(value);
}

export function defaultWeeklyHours(): WeeklyHours {
  return {
    mon: { open: "09:00", close: "17:00", closed: true },
    tue: { open: "09:00", close: "17:00", closed: true },
    wed: { open: "09:00", close: "17:00", closed: true },
    thu: { open: "09:00", close: "17:00", closed: true },
    fri: { open: "09:00", close: "17:00", closed: true },
    sat: { open: "09:00", close: "17:00", closed: true },
    sun: { open: "09:00", close: "17:00", closed: true },
  };
}

export function coerceWeeklyHours(value: unknown): WeeklyHours | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  const out = {} as WeeklyHours;
  for (const key of DAY_KEYS) {
    const day = record[key];
    if (!day || typeof day !== "object") return null;
    const d = day as Record<string, unknown>;
    const open = typeof d.open === "string" ? d.open : "";
    const close = typeof d.close === "string" ? d.close : "";
    out[key] = { open, close, closed: Boolean(d.closed) };
  }
  return out;
}

/** True when at least one day is open with valid open/close times. */
export function hoursHasOpenDay(hours: WeeklyHours | null | undefined): boolean {
  if (!hours) return false;
  return DAY_KEYS.some((key) => {
    const day = hours[key];
    return Boolean(day) && !day.closed && isValidTime(day.open) && isValidTime(day.close);
  });
}

// ---------------------------------------------------------------------------
// publish payload builder — mandatory-field client pre-check
// ---------------------------------------------------------------------------

export interface PublishBrandTokens {
  primaryToken?: string;
  accentToken?: string;
  backgroundToken?: string;
}

export interface PublishDraft {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens: PublishBrandTokens;
  typographyPreset: string;
  story: string;
  aiDisclosure: boolean;
  hours: WeeklyHours | null;
}

/** Restaurant facts the client already knows from the website loader. */
export interface PublishPrecheckContext {
  name: string;
  cuisinesCount: number;
  hasLocation: boolean;
  hasContact: boolean;
  hasMenuWithPricedItems: boolean;
  orderingEnabled: boolean;
}

export type PublishPrecheckErrors = Record<string, string>;

export interface PublishPrecheckResult {
  payload: PublishDraft;
  errors: PublishPrecheckErrors;
}

/**
 * Builds the publish payload and runs the mandatory-field pre-check so the
 * obvious failures never reach the server (which re-validates everything
 * with validateProfile).
 */
export function buildPublishPayload(
  draft: PublishDraft,
  ctx: PublishPrecheckContext,
): PublishPrecheckResult {
  const errors: PublishPrecheckErrors = {};

  if (!ctx.name || ctx.name.trim().length < 2) {
    errors.name = "Restaurant name is required.";
  }
  if (ctx.cuisinesCount < 1) {
    errors.cuisines = "Select at least one cuisine before publishing.";
  }
  if (!ctx.hasLocation) {
    errors.location = "Set your location in setup before publishing.";
  }
  if (!hoursHasOpenDay(draft.hours)) {
    errors.hours = "Add trading hours for at least one open day.";
  }
  if (!ctx.hasContact) {
    errors.contact = "Add a phone number, email or social link before publishing.";
  }
  if (ctx.orderingEnabled && !ctx.hasMenuWithPricedItems) {
    errors.menu = "A menu with priced items is required while ordering is enabled.";
  }

  // Bounded reorder pre-check: section set must match the preset exactly.
  const allowed = SECTION_ORDER_BY_PRESET[draft.layoutPreset] ?? [];
  const allowedSet = new Set(allowed);
  const orderSet = new Set(draft.sectionOrder);
  const setMatches =
    draft.sectionOrder.length === allowed.length &&
    draft.sectionOrder.every((s) => allowedSet.has(s)) &&
    allowed.every((s) => orderSet.has(s));
  if (!setMatches) {
    errors.sectionOrder = "Sections must match the selected layout preset (reordering only).";
  }

  const payload: PublishDraft = {
    layoutPreset: draft.layoutPreset,
    sectionOrder: setMatches ? [...draft.sectionOrder] : [...allowed],
    brandTokens: draft.brandTokens,
    typographyPreset: draft.typographyPreset,
    story: draft.story,
    aiDisclosure: draft.aiDisclosure,
    hours: draft.hours,
  };
  return { payload, errors };
}

// ---------------------------------------------------------------------------
// allergens persistence helper
// ---------------------------------------------------------------------------

const ALLERGENS_LINE_RE = /\n?Allergens:.*$/s;

/**
 * The locked menu_items schema has no allergens column, so the editor's
 * allergens text is persisted deterministically as a trailing
 * "Allergens: …" line on the item description (idempotent on re-save).
 */
export function withAllergensLine(description: string, allergens: string): string {
  const base = description.replace(ALLERGENS_LINE_RE, "").trimEnd();
  const trimmed = allergens.trim();
  return trimmed ? `${base ? `${base}\n` : ""}Allergens: ${trimmed}` : base;
}

export function extractAllergensLine(description: string): string {
  const match = /Allergens:\s*(.*)$/s.exec(description ?? "");
  return match?.[1]?.trim() ?? "";
}
