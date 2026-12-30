/**
 * Restaurant mini-website validation.
 *
 * LOCKED RULES:
 * - One public mini-website per location.
 * - Four layout presets ONLY: Editorial, Menu-first, Gallery, Contemporary.
 * - Bounded section reordering per preset — no arbitrary HTML/CSS/JS.
 * - Colours from approved tokens; typography presets.
 * - Gallery max 20 images, max 10MB each; menu item max 4 images.
 * - Rights confirmation + alt text required for gallery/menu imagery.
 * - AI-generated imagery discouraged but not auto-blocked; AI disclosure
 *   toggle exists, and a public AI badge is shown when disclosed.
 * - No misleading imagery (post-publish reports handle enforcement).
 * - Publish immediately after validation succeeds (no pre-moderation).
 */

import {
  LAYOUT_PRESETS,
  PROFILE_SECTIONS,
  SECTION_ORDER_BY_PRESET,
  type LayoutPreset,
  type ProfileSection,
} from "@munchmap/types";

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

export interface BrandTokenOption {
  token: string;
  hex: string;
}

/** Approved colour tokens — restaurants pick from these, never raw hex. */
export const APPROVED_BRAND_TOKENS: BrandTokenOption[] = [
  { token: "munch-green", hex: "#0C453C" },
  { token: "munch-cream", hex: "#F6F1E7" },
  { token: "munch-charcoal", hex: "#222222" },
  { token: "munch-sun", hex: "#F2A93B" },
  { token: "munch-tomato", hex: "#C63D2F" },
  { token: "munch-sky", hex: "#2D6A9F" },
];

export interface ValidationResult {
  ok: boolean;
  errors: { code: string; field: string; message: string }[];
  warnings: { code: string; field: string; message: string }[];
}

const GALLERY_MAX_IMAGES = 20;
const GALLERY_MAX_BYTES = 10 * 1024 * 1024;
const MENU_ITEM_MAX_IMAGES = 4;

/**
 * Validates a mini-website configuration against the locked constraints.
 * The public page renders ONLY from this bounded vocabulary: section ids,
 * approved colour tokens, typography presets and structured content — there
 * is no free-form HTML/CSS/JS surface anywhere in the pipeline.
 */
export function validateProfile(input: PublishProfileInput): ValidationResult {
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
    if (asset.sizeBytes > GALLERY_MAX_BYTES) {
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

  return { ok: errors.length === 0, errors, warnings };
}

/**
 * Menu item image limit is enforced where menu items are saved (maxSelect 4
 * on menu_items.images); this helper exists for client-side pre-checks.
 */
export function menuItemImageLimit(): number {
  return MENU_ITEM_MAX_IMAGES;
}
