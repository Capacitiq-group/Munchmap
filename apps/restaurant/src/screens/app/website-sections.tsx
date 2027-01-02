/**
 * Bounded mini-website section renderer (iteration 3 + iteration 6).
 * Renders the SAME section vocabulary the publish validation enforces — a
 * simple React renderer driven by restaurant facts and profile settings.
 * There is no arbitrary-HTML surface anywhere: every section maps to a fixed
 * block shaped by the approved brand tokens.
 *
 * Iteration 6: the EDITOR preview now matches the published rendering
 * contract per layout preset (the customer app ships the real templates):
 *   - editorial:    photo collage hero + lime accents, serif masthead;
 *   - menu_first:   cream background + an overlapping diner quote card;
 *   - gallery:      dense photo grid at the top;
 *   - contemporary: dark bold hero with big serif display text.
 * Each frame still renders the same bounded section set (hero, when present,
 * is replaced by the preset's signature treatment) — only arrangement and
 * theme treatment differ, exactly like the published templates.
 */

import { SECTION_ORDER_BY_PRESET, type LayoutPreset, type ProfileSection } from "@numo/types";
import { BRAND, TOKENS } from "@numo/ui";
import { DAY_KEYS, DAY_LABELS } from "../../lib/website-logic.js";
import type { BrandTokenOptionDto, WeeklyHours } from "../../lib/api-types.js";

export interface SectionRendererData {
  name: string;
  slug: string;
  description: string;
  story: string;
  cuisinesCount: number;
  hasMenuWithPricedItems: boolean;
  galleryCount: number;
  logoUrl: string | null;
  hours: WeeklyHours | null;
  contact: { phone: string; contactEmail: string; websiteUrl: string; instagramUrl: string; facebookUrl: string };
  aiDisclosure: boolean;
  brandTokens: { primaryToken?: string; accentToken?: string; backgroundToken?: string };
}

const FALLBACK_HEX: Record<string, string> = {
  "munch-green": BRAND.colors.pennBlue,
  "munch-cream": BRAND.colors.offWhite,
  "munch-charcoal": BRAND.colors.pennBlue,
  "munch-tomato": BRAND.colors.coquelicot,
};

function hexFor(tokens: BrandTokenOptionDto[], token: string | undefined, fallback: string): string {
  if (!token) return fallback;
  return tokens.find((option) => option.token === token)?.hex ?? FALLBACK_HEX[token] ?? fallback;
}

function SectionShell({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="border-b border-line px-5 py-5 last:border-b-0 dark:border-ink">
      <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-line-strong dark:text-ink-soft-2">
        {label}
      </p>
      {children}
    </div>
  );
}

export function WebsiteSectionRenderer({
  section,
  data,
  brandTokenOptions,
}: {
  section: ProfileSection;
  data: SectionRendererData;
  brandTokenOptions: BrandTokenOptionDto[];
}) {
  const primary = hexFor(brandTokenOptions, data.brandTokens.primaryToken, BRAND.colors.pennBlue);
  const accent = hexFor(brandTokenOptions, data.brandTokens.accentToken, BRAND.colors.coquelicot);
  const background = hexFor(brandTokenOptions, data.brandTokens.backgroundToken, BRAND.colors.offWhite);

  switch (section) {
    case "hero":
      return (
        <SectionShell label="hero">
          <div className="rounded-xl px-5 py-8 text-center" style={{ backgroundColor: primary, color: background }}>
            <p className="text-xl font-bold tracking-tight">{data.name}</p>
            <p className="mt-1 text-xs opacity-80">
              {data.description || `${data.cuisinesCount} cuisine${data.cuisinesCount === 1 ? "" : "s"} · NUMO`}
            </p>
          </div>
        </SectionShell>
      );
    case "story":
      return (
        <SectionShell label="story">
          <p className="whitespace-pre-line text-sm leading-relaxed text-ink-deep dark:text-line-strong">
            {data.story || `${data.name} hasn't written their story yet.`}
          </p>
        </SectionShell>
      );
    case "featured_dishes":
      return (
        <SectionShell label="featured dishes">
          {data.hasMenuWithPricedItems ? (
            <div className="grid grid-cols-2 gap-2">
              {["Signature dish", "Chef's special", "House favourite"].slice(0, 2).map((label) => (
                <div key={label} className="rounded-lg border border-line p-3 dark:border-ink-deep">
                  <p className="text-sm font-medium text-ink dark:text-wash-2">{label}</p>
                  <div className="mt-1 h-1.5 w-10 rounded" style={{ backgroundColor: accent }} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-mute">Menu coming soon.</p>
          )}
        </SectionShell>
      );
    case "menu_categories":
      return (
        <SectionShell label="menu">
          <div className="flex flex-col gap-2">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between border-b border-dotted border-line pb-1 text-sm dark:border-ink-deep">
                <span className="text-ink-soft-2 dark:text-line-strong">Menu line {row}</span>
                <span className="text-ink-mute">R—</span>
              </div>
            ))}
          </div>
        </SectionShell>
      );
    case "gallery":
      return (
        <SectionShell label="gallery">
          {data.galleryCount > 0 ? (
            <div className="grid grid-cols-3 gap-2">
              {Array.from({ length: Math.min(data.galleryCount, 6) }).map((_, index) => (
                <div key={index} className="aspect-square rounded-lg bg-wash-2 dark:bg-ink" />
              ))}
            </div>
          ) : (
            <p className="text-sm text-ink-mute">No photos yet.</p>
          )}
        </SectionShell>
      );
    case "promotions":
      return (
        <SectionShell label="promotions">
          <div className="rounded-lg px-4 py-3 text-center text-sm font-medium" style={{ backgroundColor: accent, color: BRAND.colors.offWhite }}>
            Ask about today's special
          </div>
        </SectionShell>
      );
    case "reviews":
      return (
        <SectionShell label="reviews">
          <p className="text-sm text-ink-soft dark:text-ink-mute">★★★★★ — reviews from NUMO diners</p>
        </SectionShell>
      );
    case "hours_location":
      return (
        <SectionShell label="hours & location">
          {data.hours ? (
            <ul className="flex flex-col gap-0.5 text-sm text-ink-soft-2 dark:text-line-strong">
              {DAY_KEYS.map((day) => {
                const entry = data.hours![day];
                return (
                  <li key={day} className="flex justify-between">
                    <span>{DAY_LABELS[day]}</span>
                    <span>{entry.closed ? "Closed" : `${entry.open} – ${entry.close}`}</span>
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-sm text-ink-mute">Hours not set yet.</p>
          )}
        </SectionShell>
      );
    case "contact_socials":
      return (
        <SectionShell label="contact & socials">
          <p className="text-sm text-ink-soft-2 dark:text-line-strong">
            {data.contact.phone || "—"} · {data.contact.contactEmail || "—"}
          </p>
          <p className="mt-1 text-xs text-ink-mute">
            {[data.contact.websiteUrl, data.contact.instagramUrl, data.contact.facebookUrl].filter(Boolean).join(" · ") ||
              "No social links yet"}
          </p>
        </SectionShell>
      );
    case "delivery_cta":
      return (
        <SectionShell label="delivery CTA">
          <div className="rounded-lg border-2 border-dashed border-line-strong px-4 py-3 text-center text-sm font-medium text-ink-soft-2 dark:border-ink-soft-2 dark:text-line-strong">
            Order delivery on NUMO →
          </div>
        </SectionShell>
      );
    case "collection_cta":
      return (
        <SectionShell label="collection CTA">
          <div className="rounded-lg border-2 border-dashed border-line-strong px-4 py-3 text-center text-sm font-medium text-ink-soft-2 dark:border-ink-soft-2 dark:text-line-strong">
            Collect in store →
          </div>
        </SectionShell>
      );
    case "dine_in_cta":
      return (
        <SectionShell label="dine-in CTA">
          <div className="rounded-lg border-2 border-dashed border-line-strong px-4 py-3 text-center text-sm font-medium text-ink-soft-2 dark:border-ink-soft-2 dark:text-line-strong">
            Book a table →
          </div>
        </SectionShell>
      );
    case "group_order_cta":
      return (
        <SectionShell label="group order CTA">
          <div className="rounded-lg border-2 border-dashed border-line-strong px-4 py-3 text-center text-sm font-medium text-ink-soft-2 dark:border-ink-soft-2 dark:text-line-strong">
            Start a group order →
          </div>
        </SectionShell>
      );
    default:
      return null;
  }
}

// ---------------------------------------------------------------------------
// iteration-6 preset preview variants — VISUAL MATCH to the published
// rendering contract (customer app templates): photo collage + lime
// (editorial), cream + overlapping quote card (menu_first), dense photo grid
// top (gallery), dark bold display hero (contemporary).
// ---------------------------------------------------------------------------

/** Placeholder photo tile (no arbitrary imagery in previews). */
function PhotoTile({ size = "aspect-square", rotate = "" }: { size?: string; rotate?: string }) {
  return (
    <div
      className={`rounded-lg bg-line dark:bg-ink-deep ${size} ${rotate}`}
      style={
        rotate
          ? undefined
          : {
              backgroundImage:
                "linear-gradient(135deg, rgba(255,255,255,0.35) 0%, rgba(255,255,255,0) 45%, rgba(0,0,0,0.08) 100%)",
            }
      }
    />
  );
}

/** EDITORIAL — serif masthead + photo collage with lime accents. */
function EditorialHero({ data }: { data: SectionRendererData }) {
  return (
    <div className="border-b border-line px-5 pb-6 pt-6 dark:border-ink" style={{ backgroundColor: TOKENS.cream }}>
      <p
        className="text-[10px] font-semibold uppercase tracking-[0.2em]"
        style={{ color: TOKENS.lime }}
      >
        Editorial · NUMO
      </p>
      <p className="mt-1 text-2xl leading-tight" style={{ fontFamily: TOKENS.font.display, color: TOKENS.textPrimary }}>
        {data.name}
      </p>
      <div className="mt-1 h-0.5 w-14 rounded" style={{ backgroundColor: TOKENS.lime }} />
      <div className="mt-4 grid grid-cols-3 gap-2">
        <div className="col-span-2">
          <PhotoTile size="aspect-[16/10]" />
        </div>
        <div className="flex flex-col gap-2">
          <PhotoTile />
          <PhotoTile />
        </div>
      </div>
      <p className="mt-2 text-center text-xs" style={{ color: TOKENS.textSecondary }}>
        {data.description || `${data.cuisinesCount} cuisine${data.cuisinesCount === 1 ? "" : "s"}`}
      </p>
    </div>
  );
}

/** MENU-FIRST — cream page + overlapping diner quote card after the menu. */
function MenuFirstQuoteCard({ data }: { data: SectionRendererData }) {
  return (
    <div className="relative z-10 -mt-4 px-5">
      <div
        className="rounded-xl border border-line bg-white p-4 shadow-md dark:border-ink-deep dark:bg-ink"
        style={{ boxShadow: TOKENS.shadow.card }}
      >
        <p className="text-[10px] font-semibold uppercase tracking-widest !text-brand">
          Diners say
        </p>
        <p className="mt-1 text-sm" style={{ fontFamily: TOKENS.font.display, color: TOKENS.textPrimary }}>
          “The {data.hasMenuWithPricedItems ? "short rib" : "food"} alone is worth the drive.”
        </p>
        <p className="mt-1 text-xs text-ink-mute">★★★★★ — NUMO review</p>
      </div>
    </div>
  );
}

/** GALLERY — dense photo grid across the very top. */
function GalleryTop({ data }: { data: SectionRendererData }) {
  const tiles = Math.max(6, Math.min(data.galleryCount, 8));
  return (
    <div className="border-b border-line dark:border-ink">
      <div className="grid grid-cols-4 gap-0.5">
        {Array.from({ length: tiles }).map((_, index) => (
          <div key={index} className="aspect-square bg-line dark:bg-ink-deep" style={{ backgroundImage: "linear-gradient(135deg, rgba(255,255,255,0.3) 0%, rgba(255,255,255,0) 50%, rgba(0,0,0,0.08) 100%)" }} />
        ))}
      </div>
      <div className="px-5 py-3">
        <p className="text-lg" style={{ fontFamily: TOKENS.font.display, color: TOKENS.textPrimary }}>
          {data.name}
        </p>
      </div>
    </div>
  );
}

/** CONTEMPORARY — dark bold hero with large serif display text. */
function ContemporaryHero({ data }: { data: SectionRendererData }) {
  return (
    <div className="px-5 py-10 text-center" style={{ backgroundColor: TOKENS.surfaceDark }}>
      <p className="text-[10px] font-semibold uppercase tracking-[0.25em]" style={{ color: TOKENS.lime }}>
        {data.slug}
      </p>
      <p
        className="mx-auto mt-2 max-w-sm text-3xl font-bold leading-tight"
        style={{ fontFamily: TOKENS.font.display, color: "var(--color-white)" }}
      >
        {data.name}
      </p>
      <p className="mt-2 text-xs text-line-strong">
        {data.description || `${data.cuisinesCount} cuisine${data.cuisinesCount === 1 ? "" : "s"} · NUMO`}
      </p>
      <span
        className="mt-4 inline-block rounded-full px-4 py-1.5 text-xs font-bold"
        style={{ backgroundColor: TOKENS.lime, color: TOKENS.charcoal }}
      >
        Order now
      </span>
    </div>
  );
}

/**
 * Full bounded preview: renders the preset's sections in order, with the
 * preset's signature hero treatment replacing the plain hero block.
 */
export function WebsitePreview({
  preset,
  sectionOrder,
  data,
  brandTokenOptions,
  mode,
}: {
  preset: LayoutPreset;
  sectionOrder: ProfileSection[];
  data: SectionRendererData;
  brandTokenOptions: BrandTokenOptionDto[];
  mode: "desktop" | "mobile";
}) {
  const allowed = SECTION_ORDER_BY_PRESET[preset] ?? [];
  const safeOrder = sectionOrder.filter((s) => allowed.includes(s));
  const frame =
    "mx-auto overflow-hidden rounded-xl border border-line shadow-sm dark:border-ink-deep " +
    (mode === "mobile" ? "max-w-[340px]" : "max-w-full");
  const renderSection = (section: ProfileSection) => (
    <WebsiteSectionRenderer key={section} section={section} data={data} brandTokenOptions={brandTokenOptions} />
  );

  if (preset === "editorial") {
    return (
      <div className={`${frame} bg-white dark:bg-ink`}>
        <EditorialHero data={data} />
        {safeOrder.filter((s) => s !== "hero").map(renderSection)}
      </div>
    );
  }

  if (preset === "menu_first") {
    const items: React.ReactNode[] = [];
    for (const section of safeOrder) {
      items.push(renderSection(section));
      // The diner quote card overlaps the menu block's bottom edge.
      if (section === "menu_categories") {
        items.push(<MenuFirstQuoteCard key="quote_card" data={data} />);
      }
    }
    return (
      <div className={`${frame} dark:bg-ink`} style={{ backgroundColor: TOKENS.cream }}>
        {items}
      </div>
    );
  }

  if (preset === "gallery") {
    return (
      <div className={`${frame} bg-white dark:bg-ink`}>
        <GalleryTop data={data} />
        {safeOrder
          .filter((s) => s !== "gallery" && s !== "hero")
          .map(renderSection)}
      </div>
    );
  }

  // contemporary
  return (
    <div className={`${frame} bg-white dark:bg-ink`}>
      <ContemporaryHero data={data} />
      {safeOrder.filter((s) => s !== "hero").map(renderSection)}
    </div>
  );
}
