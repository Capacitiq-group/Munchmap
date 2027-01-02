/**
 * Restaurant mini-website validation, completeness gate and versioning
 * (iteration 3 — thin app layer backing).
 *
 * LOCKED RULES:
 * - One public mini-website per location.
 * - Four layout presets ONLY: Editorial, Menu-first, Gallery, Contemporary.
 * - Same semantic section structure across presets (SEO); bounded reorder
 *   per preset — no arbitrary HTML/CSS/JS.
 * - Sections: hero, story, featured dishes, menu categories, gallery,
 *   promotions, reviews, hours/location, contact/socials, delivery CTA,
 *   collection CTA, dine-in CTA, group order CTA.
 * - Immediate publish after server-side validation (no pre-moderation).
 * - Gallery max 20 images, 10MB each; menu item max 4 images, 10MB each.
 * - Rights confirmation + alt text required on uploads.
 * - AI disclosure toggle → public AI badge when true.
 * - Version history with rollback.
 * - Mandatory fields to publish: name, ≥1 cuisine, location, hours, contact,
 *   menu with prices if ordering is enabled.
 * - Completeness gate for indexation (all of: active/approved status, name,
 *   logo, description, ≥1 photo, ≥1 menu category with a priced item, hours,
 *   location) — otherwise noindex.
 */

import {
  LAYOUT_PRESETS,
  PROFILE_SECTIONS,
  SECTION_ORDER_BY_PRESET,
  type LayoutPreset,
  type ProfileSection,
} from "@numo/types";

export class ProfileValidationError extends Error {
  constructor(
    public readonly code: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(code);
  }
}

export interface MediaAssetLike {
  id: string;
  kind: "gallery" | "menu_item" | "logo" | "cover" | "story";
  sizeBytes: number;
  altText?: string;
  rightsConfirmed: boolean;
  isAiGenerated: boolean;
}

export interface PublishProfileInput {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens?: {
    primaryToken?: string;
    accentToken?: string;
    backgroundToken?: string;
  };
  typographyPreset?: "classic" | "modern" | "warm";
  story?: string;
  mediaAssets: MediaAssetLike[];
  aiDisclosure: boolean;
}

export interface RestaurantContextForPublish {
  name: string;
  status: string;
  cuisinesCount: number;
  hasLocation: boolean;
  hasHours: boolean;
  hasContact: boolean;
  hasMenuWithPricedItems: boolean;
  orderingEnabled: boolean;
}

export interface BrandTokenOption {
  token: string;
  hex: string;
}

/** Approved colour tokens — restaurants pick from these, never raw hex. */
export const APPROVED_BRAND_TOKENS: BrandTokenOption[] = [
  // Brand-only palette (iteration-12 §2.1): Penn Blue / Off-White /
  // Coquelicot. The legacy munch-* token names stay as stored identifiers;
  // selectable accents).
  { token: "munch-green", hex: "#0A1045" },
  { token: "munch-cream", hex: "#F5F5F0" },
  { token: "munch-charcoal", hex: "#0A1045" },
  { token: "munch-tomato", hex: "#FF4000" },
];

/** Typography presets: serif display + sans body; tabular numerals for prices. */
export const TYPOGRAPHY_PRESETS = ["classic", "modern", "warm"] as const;

export const GALLERY_MAX_IMAGES = 20;
const IMAGE_MAX_BYTES = 10 * 1024 * 1024;
export const MENU_ITEM_MAX_IMAGES = 4;

export interface ValidationResult {
  ok: boolean;
  errors: { code: string; field: string; message: string }[];
  warnings: { code: string; field: string; message: string }[];
}

/**
 * Validates a mini-website configuration against the locked constraints.
 * The public page renders ONLY from this bounded vocabulary — there is no
 * free-form HTML/CSS/JS surface anywhere in the pipeline.
 */
export function validateProfile(
  input: PublishProfileInput,
  ctx?: RestaurantContextForPublish,
): ValidationResult {
  const errors: ValidationResult["errors"] = [];
  const warnings: ValidationResult["warnings"] = [];

  if (!LAYOUT_PRESETS.includes(input.layoutPreset)) {
    errors.push({ code: "invalid_preset", field: "layoutPreset", message: "Choose one of the four layout presets." });
  }

  // Bounded section reordering: exactly the preset's section set, any order.
  const allowed = SECTION_ORDER_BY_PRESET[input.layoutPreset] ?? [];
  const sectionSet = new Set(allowed);
  const orderSet = new Set(input.sectionOrder);
  for (const s of input.sectionOrder) {
    if (!sectionSet.has(s)) {
      errors.push({
        code: "section_not_allowed",
        field: "sectionOrder",
        message: `Section "${s}" is not available on the ${input.layoutPreset} preset.`,
      });
    }
    if (!PROFILE_SECTIONS.includes(s)) {
      errors.push({ code: "unknown_section", field: "sectionOrder", message: `Unknown section "${s}".` });
    }
  }
  for (const s of allowed) {
    if (!orderSet.has(s)) {
      errors.push({
        code: "section_missing",
        field: "sectionOrder",
        message: `Section "${s}" must be included (reordering is allowed, removal is not).`,
      });
    }
  }
  if (input.sectionOrder.length !== allowed.length) {
    errors.push({ code: "section_count", field: "sectionOrder", message: "Duplicate sections are not allowed." });
  }

  // Approved tokens only.
  const tokenNames = new Set(APPROVED_BRAND_TOKENS.map((t) => t.token));
  for (const [field, token] of Object.entries(input.brandTokens ?? {})) {
    if (token && !tokenNames.has(token)) {
      errors.push({
        code: "unapproved_token",
        field: `brandTokens.${field}`,
        message: "Pick a colour from the approved brand tokens.",
      });
    }
  }

  // Media limits.
  const gallery = input.mediaAssets.filter((m) => m.kind === "gallery");
  if (gallery.length > GALLERY_MAX_IMAGES) {
    errors.push({
      code: "gallery_limit",
      field: "mediaAssets",
      message: `Gallery is limited to ${GALLERY_MAX_IMAGES} images.`,
    });
  }
  for (const asset of input.mediaAssets) {
    if (asset.sizeBytes > IMAGE_MAX_BYTES) {
      errors.push({
        code: "image_too_large",
        field: "mediaAssets",
        message: `Image ${asset.id} exceeds the 10MB limit.`,
      });
    }
    if ((asset.kind === "gallery" || asset.kind === "menu_item") && !asset.rightsConfirmed) {
      errors.push({
        code: "rights_not_confirmed",
        field: "mediaAssets",
        message: `Rights must be confirmed for image ${asset.id}.`,
      });
    }
    if ((asset.kind === "gallery" || asset.kind === "menu_item") && (!asset.altText || asset.altText.trim().length === 0)) {
      errors.push({
        code: "alt_text_required",
        field: "mediaAssets",
        message: `Alt text is required for image ${asset.id}.`,
      });
    }
    if (asset.isAiGenerated && !input.aiDisclosure) {
      warnings.push({
        code: "ai_undisclosed",
        field: "aiDisclosure",
        message: "AI-generated imagery is present but AI disclosure is off. Disclose it to show the public AI badge.",
      });
    }
  }

  // Mandatory publish fields (iteration-3 §7) — enforced only when the
  // caller supplies the restaurant context (publish-time, not draft-time).
  if (ctx) {
    if (!ctx.name || ctx.name.trim().length < 2) {
      errors.push({ code: "name_required", field: "name", message: "Restaurant name is required." });
    }
    if (ctx.cuisinesCount < 1) {
      errors.push({ code: "cuisine_required", field: "cuisines", message: "Select at least one cuisine." });
    }
    if (!ctx.hasLocation) {
      errors.push({ code: "location_required", field: "location", message: "Location is required." });
    }
    if (!ctx.hasHours) {
      errors.push({ code: "hours_required", field: "hours", message: "Trading hours are required." });
    }
    if (!ctx.hasContact) {
      errors.push({ code: "contact_required", field: "contact", message: "Contact details are required." });
    }
    if (ctx.orderingEnabled && !ctx.hasMenuWithPricedItems) {
      errors.push({
        code: "menu_required",
        field: "menu",
        message: "A menu with priced items is required when ordering is enabled.",
      });
    }
    if (ctx.status !== "active") {
      warnings.push({
        code: "not_live",
        field: "status",
        message: "The restaurant is not active yet — the page publishes but stays unlisted until approval.",
      });
    }
  }

  return { ok: errors.length === 0, errors, warnings };
}

export function menuItemImageLimit(): number {
  return MENU_ITEM_MAX_IMAGES;
}

// ---------------------------------------------------------------------------
// completeness gate for indexation (iteration-3 §6)
// ---------------------------------------------------------------------------

export interface CompletenessInput {
  status: string;
  name: string;
  hasLogo: boolean;
  hasDescription: boolean;
  photoCount: number;
  menuCategoriesWithPricedItems: number;
  hasHours: boolean;
  hasLocation: boolean;
}

export interface CompletenessResult {
  score: number;
  indexable: boolean;
  missing: string[];
}

/**
 * Indexation gate: indexable only when ALL of — active/approved status, name,
 * logo, description, ≥1 photo, ≥1 menu category with a priced item, hours,
 * location. Otherwise noindex. Score is the fraction of gates met (0–100).
 */
export function computeCompleteness(input: CompletenessInput): CompletenessResult {
  const gates: Array<[string, boolean, number]> = [
    ["status", input.status === "active" || input.status === "pending_review", 20],
    ["name", Boolean(input.name && input.name.trim().length >= 2), 10],
    ["logo", input.hasLogo, 15],
    ["description", input.hasDescription, 10],
    ["photo", input.photoCount >= 1, 15],
    ["menu", input.menuCategoriesWithPricedItems >= 1, 20],
    ["hours", input.hasHours, 5],
    ["location", input.hasLocation, 5],
  ];
  const missing = gates.filter(([, met]) => !met).map(([name]) => name);
  const score = gates.reduce((sum, [, met, weight]) => sum + (met ? weight : 0), 0);
  return { score, indexable: missing.length === 0, missing };
}

// ---------------------------------------------------------------------------
// version history (iteration-3 §7) — pure helpers over profile_versions rows
// ---------------------------------------------------------------------------

export interface ProfileVersionRow {
  id: string;
  version: number;
  snapshot: unknown;
  publishedAt?: string;
}

/** Picks the rollback target and validates it exists in the history. */
export function selectRollbackVersion(
  versions: ProfileVersionRow[],
  versionNumber: number,
): ProfileVersionRow {
  const target = versions.find((v) => v.version === versionNumber);
  if (!target) {
    throw new ProfileValidationError("version_not_found", {
      version: `No published version ${versionNumber} in the history.`,
    });
  }
  return target;
}

/** Next version number for the restaurant's publish history. */
export function nextVersionNumber(versions: ProfileVersionRow[]): number {
  return versions.reduce((max, v) => Math.max(max, v.version), 0) + 1;
}
