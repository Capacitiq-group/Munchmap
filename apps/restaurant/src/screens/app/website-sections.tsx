/**
 * Bounded mini-website section renderer (iteration 3). Renders the SAME
 * section vocabulary the publish validation enforces — a simple React
 * renderer driven by restaurant facts and profile settings. There is no
 * arbitrary-HTML surface anywhere: every section maps to a fixed block
 * shaped by the approved brand tokens.
 */

import { SECTION_ORDER_BY_PRESET, type LayoutPreset, type ProfileSection } from "@munchmap/types";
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
  "munch-green": "#0C453C",
  "munch-cream": "#F6F1E7",
  "munch-charcoal": "#222222",
  "munch-sun": "#F2A93B",
  "munch-tomato": "#C63D2F",
  "munch-sky": "#2D6A9F",
};

function hexFor(tokens: BrandTokenOptionDto[], token: string | undefined, fallback: string): string {
  if (!token) return fallback;
  return tokens.find((option) => option.token === token)?.hex ?? FALLBACK_HEX[token] ?? fallback;
}

function SectionShell({ children, label }: { children: React.ReactNode; label: string }) {
  return (
    <div className="border-b border-stone-200 px-5 py-5 last:border-b-0 dark:border-stone-800">
      <p className="mb-2 text-[10px] font-medium uppercase tracking-widest text-stone-300 dark:text-stone-600">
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
  const primary = hexFor(brandTokenOptions, data.brandTokens.primaryToken, "#0C453C");
  const accent = hexFor(brandTokenOptions, data.brandTokens.accentToken, "#F2A93B");
  const background = hexFor(brandTokenOptions, data.brandTokens.backgroundToken, "#F6F1E7");

  switch (section) {
    case "hero":
      return (
        <SectionShell label="hero">
          <div className="rounded-xl px-5 py-8 text-center" style={{ backgroundColor: primary, color: background }}>
            <p className="text-xl font-bold tracking-tight">{data.name}</p>
            <p className="mt-1 text-xs opacity-80">
              {data.description || `${data.cuisinesCount} cuisine${data.cuisinesCount === 1 ? "" : "s"} · MunchMap`}
            </p>
          </div>
        </SectionShell>
      );
    case "story":
      return (
        <SectionShell label="story">
          <p className="whitespace-pre-line text-sm leading-relaxed text-stone-700 dark:text-stone-300">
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
                <div key={label} className="rounded-lg border border-stone-200 p-3 dark:border-stone-700">
                  <p className="text-sm font-medium text-stone-800 dark:text-stone-100">{label}</p>
                  <div className="mt-1 h-1.5 w-10 rounded" style={{ backgroundColor: accent }} />
                </div>
              ))}
            </div>
          ) : (
            <p className="text-sm text-stone-400">Menu coming soon.</p>
          )}
        </SectionShell>
      );
    case "menu_categories":
      return (
        <SectionShell label="menu">
          <div className="flex flex-col gap-2">
            {[1, 2, 3].map((row) => (
              <div key={row} className="flex items-center justify-between border-b border-dotted border-stone-200 pb-1 text-sm dark:border-stone-700">
                <span className="text-stone-600 dark:text-stone-300">Menu line {row}</span>
                <span className="text-stone-400">R—</span>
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
                <div key={index} className="aspect-square rounded-lg bg-stone-100 dark:bg-stone-800" />
              ))}
            </div>
          ) : (
            <p className="text-sm text-stone-400">No photos yet.</p>
          )}
        </SectionShell>
      );
    case "promotions":
      return (
        <SectionShell label="promotions">
          <div className="rounded-lg px-4 py-3 text-center text-sm font-medium" style={{ backgroundColor: accent, color: "#222222" }}>
            Ask about today's special
          </div>
        </SectionShell>
      );
    case "reviews":
      return (
        <SectionShell label="reviews">
          <p className="text-sm text-stone-500 dark:text-stone-400">★★★★★ — reviews from MunchMap diners</p>
        </SectionShell>
      );
    case "hours_location":
      return (
        <SectionShell label="hours & location">
          {data.hours ? (
            <ul className="flex flex-col gap-0.5 text-sm text-stone-600 dark:text-stone-300">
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
            <p className="text-sm text-stone-400">Hours not set yet.</p>
          )}
        </SectionShell>
      );
    case "contact_socials":
      return (
        <SectionShell label="contact & socials">
          <p className="text-sm text-stone-600 dark:text-stone-300">
            {data.contact.phone || "—"} · {data.contact.contactEmail || "—"}
          </p>
          <p className="mt-1 text-xs text-stone-400">
            {[data.contact.websiteUrl, data.contact.instagramUrl, data.contact.facebookUrl].filter(Boolean).join(" · ") ||
              "No social links yet"}
          </p>
        </SectionShell>
      );
    case "delivery_cta":
      return (
        <SectionShell label="delivery CTA">
          <div className="rounded-lg border-2 border-dashed border-stone-300 px-4 py-3 text-center text-sm font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">
            Order delivery on MunchMap →
          </div>
        </SectionShell>
      );
    case "collection_cta":
      return (
        <SectionShell label="collection CTA">
          <div className="rounded-lg border-2 border-dashed border-stone-300 px-4 py-3 text-center text-sm font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">
            Collect in store →
          </div>
        </SectionShell>
      );
    case "dine_in_cta":
      return (
        <SectionShell label="dine-in CTA">
          <div className="rounded-lg border-2 border-dashed border-stone-300 px-4 py-3 text-center text-sm font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">
            Book a table →
          </div>
        </SectionShell>
      );
    case "group_order_cta":
      return (
        <SectionShell label="group order CTA">
          <div className="rounded-lg border-2 border-dashed border-stone-300 px-4 py-3 text-center text-sm font-medium text-stone-600 dark:border-stone-600 dark:text-stone-300">
            Start a group order →
          </div>
        </SectionShell>
      );
    default:
      return null;
  }
}

/** Full bounded preview: renders the preset's sections in order. */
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
  return (
    <div
      className={
        "mx-auto overflow-hidden rounded-xl border border-stone-200 bg-white shadow-sm dark:border-stone-700 dark:bg-stone-900 " +
        (mode === "mobile" ? "max-w-[340px]" : "max-w-full")
      }
    >
      {safeOrder.map((section) => (
        <WebsiteSectionRenderer key={section} section={section} data={data} brandTokenOptions={brandTokenOptions} />
      ))}
    </div>
  );
}
