/**
 * Restaurant preset DATA CONTRACT (iteration 6 §A) — the single source both
 * the customer public page and the restaurant editor preview consume.
 *
 * The public server function (server/public-restaurant.ts) fetches the
 * restaurant's restaurant_profiles row and projects ONLY the public design
 * fields (layout_preset / section_order / brand_tokens / typography_preset /
 * story / ai_disclosure) into PublicProfileDesign. Raw profile records never
 * leave the server — this module is pure projection + helpers so the
 * contract is unit-testable and importable from both apps (the restaurant
 * editor's preview is briefed to consume the same preset ids + section
 * vocabulary via @munchmap/types LAYOUT_PRESETS / SECTION_ORDER_BY_PRESET).
 */
import { LAYOUT_PRESETS, SECTION_ORDER_BY_PRESET, type LayoutPreset, type ProfileSection } from "@munchmap/types";
import type { SpecialDay } from "@munchmap/api";

export type { LayoutPreset, ProfileSection };
export { LAYOUT_PRESETS, SECTION_ORDER_BY_PRESET };

/** The four preset ids in canonical order. */
export const PRESET_IDS = LAYOUT_PRESETS;

export const DEFAULT_PRESET: LayoutPreset = "editorial";

/** Brand tokens a restaurant may override (whitelist — nothing else lands). */
export interface PublicBrandTokens {
  accent?: string;
  surface?: string;
}

/** Public design slice of restaurant_profiles (no publish internals). */
export interface PublicProfileDesign {
  layoutPreset: LayoutPreset;
  sectionOrder: ProfileSection[];
  brandTokens: PublicBrandTokens;
  typographyPreset: "classic" | "modern" | "warm";
  /** Editor "story" copy (rich text) — stripped to plain text for SSR. */
  story: string;
}

function isLayoutPreset(value: unknown): value is LayoutPreset {
  return typeof value === "string" && (LAYOUT_PRESETS as readonly string[]).includes(value);
}

function isProfileSection(value: unknown): value is ProfileSection {
  return typeof value === "string" && (SECTION_ORDER_BY_PRESET.editorial as string[]).includes(value);
}

/** #rgb / #rrggbb / #rrggbbaa hex only — anything else is dropped. */
function safeHex(value: unknown): string | undefined {
  return typeof value === "string" && /^#[0-9a-fA-F]{3,8}$/.test(value) ? value : undefined;
}

/**
 * Projects the raw profile row (or its absence) to the public design. No
 * profile row, or an unknown preset, falls back to "editorial" with the
 * preset's canonical section order.
 */
export function resolveProfileDesign(
  profile:
    | {
        layout_preset?: unknown;
        section_order?: unknown;
        brand_tokens?: unknown;
        typography_preset?: unknown;
        story?: unknown;
      }
    | null
    | undefined,
): PublicProfileDesign {
  const layoutPreset = isLayoutPreset(profile?.layout_preset) ? profile!.layout_preset : DEFAULT_PRESET;
  const rawOrder = Array.isArray(profile?.section_order) ? profile!.section_order : [];
  const allowed = SECTION_ORDER_BY_PRESET[layoutPreset];
  // Only sections the preset allows survive, and always in the preset's
  // canonical order (the order row can omit sections, never invent them).
  const requested = new Set(rawOrder.filter(isProfileSection) as ProfileSection[]);
  const sectionOrder = allowed.filter((s) => requested.size === 0 || requested.has(s));

  const tokens: Record<string, unknown> =
    profile?.brand_tokens && typeof profile.brand_tokens === "object"
      ? (profile.brand_tokens as Record<string, unknown>)
      : {};
  const typography = ["classic", "modern", "warm"].includes(String(profile?.typography_preset))
    ? (String(profile?.typography_preset) as PublicProfileDesign["typographyPreset"])
    : "classic";

  return {
    layoutPreset,
    sectionOrder,
    brandTokens: {
      ...(safeHex(tokens.accent) ? { accent: safeHex(tokens.accent) } : {}),
      ...(safeHex(tokens.surface) ? { surface: safeHex(tokens.surface) } : {}),
    },
    typographyPreset: typography,
    story: typeof profile?.story === "string" ? stripMarkup(profile.story) : "",
  };
}

/** Editor "story" arrives as HTML from the editor field — strip tags for SSR. */
export function stripMarkup(html: string): string {
  return html
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/\s+/g, " ")
    .trim();
}

// ------------------------------------------------------- special hours today

export type SpecialTodayRow = SpecialDay;

/**
 * Today's special_hours row in Africa/Johannesburg (UTC+2, no DST — the same
 * convention computeIsCurrentlyOpen uses), or null when none applies.
 */
export function specialTodayRow(specialDays: SpecialDay[], now: Date = new Date()): SpecialTodayRow | null {
  const jhb = new Date(now.getTime() + 2 * 60 * 60 * 1000);
  const todayIso = jhb.toISOString().slice(0, 10);
  return specialDays.find((s) => s.date === todayIso) ?? null;
}

/**
 * One-line message for today's special hours, e.g.
 *  - "Closed today — public holiday"
 *  - "Open 09:00–14:00 — public holiday"
 *  - "Open all day today"
 */
export function specialTodayMessage(row: SpecialTodayRow | null | undefined): string | null {
  if (!row) return null;
  const suffix = row.note ? ` — ${row.note}` : "";
  if (row.status === "closed") return `Closed today${suffix}`;
  if (row.openTime && row.closeTime) return `Open ${row.openTime}–${row.closeTime} today${suffix}`;
  return `Open all day today${suffix}`;
}

// ------------------------------------------------------------ preset themes

/** Tailwind classes each preset theme uses — keeps the four looks distinct. */
export const PRESET_THEME: Record<
  LayoutPreset,
  { id: LayoutPreset; accent: string; accentText: string; pageBg: string; display: string }
> = {
  editorial: {
    id: "editorial",
    accent: "bg-[#B8E62E]",
    accentText: "text-[#0C453C]",
    pageBg: "bg-white",
    display: "font-serif",
  },
  menu_first: {
    id: "menu_first",
    accent: "bg-[#0C453C]",
    accentText: "text-[#0C453C]",
    pageBg: "bg-[#F6F1E7]",
    display: "font-serif",
  },
  gallery: {
    id: "gallery",
    accent: "bg-[#B8E62E]",
    accentText: "text-[#0C453C]",
    pageBg: "bg-stone-50",
    display: "font-sans",
  },
  contemporary: {
    id: "contemporary",
    accent: "bg-white",
    accentText: "text-white",
    pageBg: "bg-[#161616] text-stone-100",
    display: "font-serif",
  },
};

/** Class hook per preset so DOM-class tests can pin the distinctive layout. */
export function presetRootClass(preset: LayoutPreset): string {
  switch (preset) {
    case "editorial":
      return "preset-editorial";
    case "menu_first":
      return "preset-menu-first";
    case "gallery":
      return "preset-gallery";
    case "contemporary":
      return "preset-contemporary";
  }
}
