/**
 * The four restaurant LAYOUT PRESETS (iteration 6 §A).
 *
 * One shared data contract (PresetContext) feeds all four components. Every
 * preset renders the SAME semantic sections — hero, story, featured_dishes,
 * menu_categories, gallery, promotions, reviews, hours_location,
 * contact_socials, delivery_cta / collection_cta / dine_in_cta /
 * group_order_cta (data-section hooks, in the preset's canonical order per
 * @numo/types SECTION_ORDER_BY_PRESET) — so crawlers see an equivalent
 * document on every template. Only the VISUAL arrangement differs:
 *
 *  - editorial:    photo-led destination-restaurant feel. Asymmetric collage
 *                  hero (cover + gallery), lime #FF4000 chips/underlines,
 *                  serif display headings, cuisine filter chips near the top,
 *                  hearts on menu items, "Local Favourites" tagline strip,
 *                  generous whitespace.
 *  - menu_first:   cream #F5F5F0 takeaway feel. Hero photo with an
 *                  OVERLAPPING serif review-quote card, CTAs prominent at
 *                  the top, collapsible categories, dish rows.
 *  - gallery:      café/bakery feel. Dense 5x2 photo grid filling the top,
 *                  name/logo + quick actions BELOW the grid, then menu.
 *  - contemporary: modern fast-casual. Full-bleed dark #0A1045 hero with a
 *                  big serif brand-statement overlay, one-large-two-stacked
 *                  image arrangement, high-contrast buttons, bold menu cards.
 *
 * Every preset carries the shared behaviours: report button on the profile
 * header, image lightbox with report, menu-item detail with report +
 * allergen chips, AI badge when disclosed, adaptive CTAs, a visually
 * distinct Closed state with ordering disabled, live hours, promotions
 * strip, reviews with per-review report, and today's special-hours banner.
 *
 * SSR-safe: no window access here (favourites/cart state arrive via ctx).
 */
import type { ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Money, formatZar, PoweredBy } from "@numo/ui";
import type { PublicRestaurantDto } from "@numo/types";
import type {
  PublicGalleryImage,
  PublicMenuItemWithAllergens,
  PublicRestaurantPageData,
  PublicReviewRow,
} from "../server/public-restaurant";
import type { HoursStatusLike } from "../lib/hours";
import { hoursRows, openBadge } from "../lib/hours";
import { allergenDisplay } from "../lib/allergens";
import { SA_CUISINES } from "../lib/sa-cuisines";
import {
  presetRootClass,
  specialTodayMessage,
  type LayoutPreset,
  type ProfileSection,
} from "../lib/preset-contract";
import { ReportButton } from "./report-dialog";
import { ListingHeader, ListingFooter } from "./listing-header";

// ------------------------------------------------------------------ context

export interface MenuCategoryGroup {
  id: string;
  name: string;
  items: PublicMenuItemWithAllergens[];
}

export interface PresetContext {
  data: PublicRestaurantPageData;
  restaurant: PublicRestaurantDto;
  groups: MenuCategoryGroup[];
  /** Server open/closed verdict — false disables every ordering CTA. */
  closed: boolean;
  hoursStatus: HoursStatusLike | null;
  aiBadge: boolean;
  /** Meal-favourite hearts (localStorage-backed; empty during SSR). */
  favouritedItemIds: ReadonlySet<string>;
  // actions
  addItem: (item: PublicMenuItemWithAllergens) => void;
  openItem: (item: PublicMenuItemWithAllergens) => void;
  openGalleryImage: (image: PublicGalleryImage) => void;
  toggleItemFavourite: (item: PublicMenuItemWithAllergens) => void;
  reportProfile: () => void;
  reportMenuItem: (itemId: string) => void;
  reportReview: (reviewId: string) => void;
  reportMedia: (assetId: string) => void;
  startGroupOrder: () => void;
  chooseFulfillment: (mode: "delivery" | "collection") => void;
  activeFulfillment: "delivery" | "collection" | null;
  // iteration-12 §3/§4: global cart badge + drawer, per-item stepper state,
  // and the gated "write a review" node for the reviews section.
  cartCount: number;
  openCart: () => void;
  quantityFor: (menuItemId: string) => number;
  reviewGate: ReactNode;
}

// ------------------------------------------------------------- shared atoms

function Stars({ rating, className = "" }: { rating: number; className?: string }) {
  const clamped = Math.max(0, Math.min(5, Math.round(rating)));
  return (
    <span className={className} aria-label={`${rating.toFixed(1)} out of 5 stars`}>
      <span className="text-amber-500">{"★".repeat(clamped)}</span>
      <span className="text-line-strong dark:text-ink-soft-2">{"★".repeat(5 - clamped)}</span>
    </span>
  );
}

function AvatarInitials({ name, className = "" }: { name: string; className?: string }) {
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
  return (
    <span className={`flex items-center justify-center rounded-full text-sm font-bold ${className}`}>
      {initials || "MM"}
    </span>
  );
}

/** Section wrapper with the semantic data-section hook. */
function Section({
  id,
  children,
  className = "",
}: {
  id: string;
  children?: ReactNode;
  className?: string;
}) {
  return (
    <section data-section={id} className={className}>
      {children}
    </section>
  );
}

function AllergenChipsPreset({ item, dark = false }: { item: PublicMenuItemWithAllergens; dark?: boolean }) {
  const display = allergenDisplay({ allergens: item.allergens, allergenConfirmedNone: item.allergenConfirmedNone });
  if (display.kind === "undisclosed") return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {display.kind === "none" ? (
        <span
          className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
            dark ? "bg-ink text-line-strong" : "bg-wash-2 text-ink-soft"
          }`}
        >
          No allergens
        </span>
      ) : (
        display.labels.map((label) => (
          <span
            key={label}
            title={`Contains ${label.toLowerCase()}`}
            className={`rounded-full px-2 py-0.5 text-[11px] font-medium ${
              dark ? "bg-amber-900/40 text-amber-200" : "bg-amber-50 text-amber-800"
            }`}
          >
            {label}
          </span>
        ))
      )}
      <PoweredBy className="mt-auto" />
    </div>
  );
}

function AiChip({ dark = false }: { dark?: boolean }) {
  return (
    <span
      title="This restaurant discloses AI-generated media"
      className={`rounded-full border px-2 py-0.5 text-[11px] font-bold ${
        dark ? "border-brand text-brand" : "border-brand bg-brand/10 text-brand-dark"
      }`}
    >
      AI
    </span>
  );
}

/** The open/closed badge — grey + "Closed" when the verdict is closed. */
function OpenBadgeChip({ status, dark = false }: { status: HoursStatusLike | null; dark?: boolean }) {
  if (!status) return null;
  const badge = openBadge(status);
  return (
    <span
      title={status.reason}
      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
        badge.grey
          ? dark
            ? "bg-ink-deep text-line-strong"
            : "bg-line-strong text-ink-deep"
          : "bg-brand text-brand-dark"
      }`}
    >
      {badge.label}
    </span>
  );
}

/** Today's special-hours banner (iteration 6 §B3) — all presets + checkout. */
export function SpecialTodayBanner({
  message,
  dark = false,
}: {
  message: string | null;
  dark?: boolean;
}) {
  if (!message) return null;
  return (
    <p
      data-special-today={message}
      className={`rounded-xl px-3 py-2 text-sm font-medium ${
        dark ? "bg-ink text-line" : "bg-brand-soft text-brand"
      }`}
    >
      {message}
    </p>
  );
}

function HeartButton({
  favourited,
  onToggle,
  label,
  dark = false,
}: {
  favourited: boolean;
  onToggle: () => void;
  label: string;
  dark?: boolean;
}) {
  return (
    <button
      type="button"
      onClick={onToggle}
      aria-pressed={favourited}
      aria-label={label}
      className={`text-xl leading-none transition ${
        favourited ? "text-red-500" : dark ? "text-ink-mute hover:text-white" : "text-ink-mute hover:text-red-500"
      }`}
    >
      <span aria-hidden={true}>{favourited ? "♥" : "♡"}</span>
    </button>
  );
}

// -------------------------------------------------------------- CTA cluster

/**
 * Adaptive CTA cluster — honours delivery_enabled / collection_enabled /
 * dine_in_enabled / group_order_enabled, NO reservation anywhere
 * (acceptsReservations: False), and every ordering CTA is disabled while
 * the kitchen is closed.
 */
function CtaCluster({ ctx, tone = "light" }: { ctx: PresetContext; tone?: "light" | "cream" | "dark" }) {
  const r = ctx.restaurant;
  const closed = ctx.closed;
  const base =
    "rounded-lg px-4 py-2 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-40";
  const styles = {
    light: {
      primary: `${base} bg-brand text-white hover:bg-brand-dark`,
      secondary: `${base} border border-line-strong bg-white text-ink-deep hover:bg-wash`,
      lime: `${base} bg-brand text-brand-dark hover:brightness-95`,
    },
    cream: {
      primary: `${base} bg-brand text-white hover:bg-brand-dark`,
      secondary: `${base} border border-brand-dark/25 bg-white text-brand-dark hover:bg-white/70`,
      lime: `${base} bg-brand text-white hover:bg-brand-dark`,
    },
    dark: {
      primary: `${base} bg-brand text-brand-dark hover:brightness-95`,
      secondary: `${base} border border-white/30 bg-transparent text-white hover:bg-white/10`,
      lime: `${base} bg-white text-brand-dark hover:bg-line`,
    },
  } as const;
  const s = styles[tone];

  return (
    <div className="flex flex-wrap items-center gap-2">
      {r.deliveryEnabled ? (
        <button
          type="button"
          disabled={closed}
          title={closed ? "Currently closed" : undefined}
          onClick={() => ctx.chooseFulfillment("delivery")}
          className={ctx.activeFulfillment === "delivery" ? s.primary : s.secondary}
        >
          Order delivery
        </button>
      ) : null}
      {r.collectionEnabled ? (
        <button
          type="button"
          disabled={closed}
          title={closed ? "Currently closed" : undefined}
          onClick={() => ctx.chooseFulfillment("collection")}
          className={ctx.activeFulfillment === "collection" ? s.primary : s.secondary}
        >
          Order collection
        </button>
      ) : null}
      {r.dineInEnabled ? (
        <span className={`${base} ${s.secondary}`}>Dine-in available</span>
      ) : null}
      {ctx.data.groupOrderEnabled ? (
        <button type="button" disabled={closed} title={closed ? "Currently closed" : undefined} onClick={ctx.startGroupOrder} className={s.lime}>
          Start a group order
        </button>
      ) : null}
      {closed ? (
        <span className="text-xs font-medium text-ink-soft" data-closed-note={true}>
          Closed right now — ordering opens during trading hours.
        </span>
      ) : null}
    </div>
  );
}

/** Promotions strip — the active deals the checkout can apply. */
function PromotionsSection({ ctx, dark = false }: { ctx: PresetContext; dark?: boolean }) {
  const promos = ctx.data.promotions;
  return (
    <Section id="promotions" className={dark ? "px-1 py-4" : "px-1 py-4"}>
      <h2 className={`text-sm font-bold uppercase tracking-widest ${dark ? "text-ink-mute" : "text-ink-mute"}`}>
        Deals & promotions
      </h2>
      {promos.length === 0 ? (
        <p className={`mt-2 text-sm ${dark ? "text-ink-soft" : "text-ink-soft"}`}>No active promotions right now.</p>
      ) : (
        <div className="mt-2 flex flex-wrap gap-2">
          {promos.map((p) => (
            <span
              key={p.code}
              className={`rounded-full border px-3 py-1 text-xs font-semibold ${
                dark ? "border-brand/50 text-brand" : "border-brand bg-brand/10 text-brand-dark"
              }`}
            >
              {p.code} — {p.label}
              {p.minFoodSubtotalCents > 0 ? ` (min ${formatZar(p.minFoodSubtotalCents)} food)` : ""}
            </span>
          ))}
        </div>
      )}
    </Section>
  );
}

/** Reviews list — per-review report button (iteration-4 Gap 2). */
function ReviewsSection({ ctx, dark = false }: { ctx: PresetContext; dark?: boolean }) {
  const reviews: PublicReviewRow[] = ctx.data.reviews;
  return (
    <Section id="reviews" className="px-1 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`font-serif text-xl font-bold ${dark ? "text-white" : "text-ink"}`}>Reviews</h2>
        <span className={`text-sm ${dark ? "text-ink-mute" : "text-ink-soft"}`}>
          {ctx.restaurant.reviewCount > 0
            ? `${ctx.restaurant.averageRating.toFixed(1)} from ${ctx.restaurant.reviewCount} reviews`
            : "No ratings yet"}
        </span>
      </div>
      {ctx.reviewGate}
      {reviews.length === 0 ? (
        <p className={`mt-2 text-sm ${dark ? "text-ink-mute" : "text-ink-soft"}`}>
          No published reviews yet — completed orders can rate this kitchen from “My orders”.
        </p>
      ) : (
        <ul className={`mt-2 flex flex-col divide-y ${dark ? "divide-ink" : "divide-wash-2"}`}>
          {reviews.map((review) => (
            <li key={review.id} className="flex flex-col gap-1 py-3">
              <div className="flex items-center justify-between gap-2">
                <Stars rating={review.rating} className="text-sm" />
                <span className="flex items-center gap-2">
                  <span className={`text-xs ${dark ? "text-ink-soft" : "text-ink-mute"}`}>
                    {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ""}
                  </span>
                  <ReportButton onClick={() => ctx.reportReview(review.id)} />
                </span>
              </div>
              {review.text ? (
                <p className={`text-sm ${dark ? "text-line-strong" : "text-ink-soft-2"}`}>{review.text}</p>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

/** Hours + location — live operational rows + special overrides. */
function HoursLocationSection({ ctx, dark = false }: { ctx: PresetContext; dark?: boolean }) {
  const hours = ctx.data.hours;
  if (!hours) return null;
  const rows = hoursRows(hours.days, hours.specialDays);
  return (
    <Section id="hours_location" className="px-1 py-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className={`font-serif text-xl font-bold ${dark ? "text-white" : "text-ink"}`}>Hours & location</h2>
        <OpenBadgeChip status={ctx.hoursStatus} dark={dark} />
      </div>
      <SpecialTodayBanner message={specialTodayMessage(hours.specialToday)} dark={dark} />
      {ctx.restaurant.city ? (
        <p className={`mt-2 text-sm ${dark ? "text-ink-mute" : "text-ink-soft"}`}>{ctx.restaurant.city}, South Africa</p>
      ) : null}
      <ul className={`mt-2 flex flex-col divide-y text-sm ${dark ? "divide-ink" : "divide-wash-2"}`}>
        {rows.regular.map((row) => (
          <li key={row.day} className="flex items-center justify-between py-1.5">
            <span className={dark ? "text-line-strong" : "text-ink-deep"}>{row.day}</span>
            <span className={row.closed ? "text-ink-soft" : dark ? "text-ink-mute" : "text-ink-soft-2"}>{row.window}</span>
          </li>
        ))}
      </ul>
      {rows.special.length > 0 ? (
        <div className="mt-3">
          <p className={`text-xs font-semibold uppercase tracking-wide ${dark ? "text-ink-soft" : "text-ink-mute"}`}>
            Special hours
          </p>
          <ul className={`mt-1 flex flex-col divide-y text-sm ${dark ? "divide-ink" : "divide-wash-2"}`}>
            {rows.special.map((row) => (
              <li key={`${row.day}-${row.window}`} className="flex items-center justify-between py-1.5">
                <span className={dark ? "text-line-strong" : "text-ink-deep"}>{row.day}</span>
                <span className={row.closed ? "text-ink-soft" : dark ? "text-ink-mute" : "text-ink-soft-2"}>{row.window}</span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </Section>
  );
}

/**
 * Contact + socials — thin and honest: the public DTO carries no phone/
 * email/social endpoint at launch, so the section says what the platform
 * actually has (matches the ContactChip disclosure).
 */
function ContactSocialsSection({ ctx, dark = false }: { ctx: PresetContext; dark?: boolean }) {
  return (
    <Section id="contact_socials" className="px-1 py-4">
      <h2 className={`font-serif text-xl font-bold ${dark ? "text-white" : "text-ink"}`}>Contact</h2>
      <p className={`mt-2 max-w-xl text-sm ${dark ? "text-ink-mute" : "text-ink-soft"}`}>
        {ctx.restaurant.name}
        {ctx.restaurant.city ? ` (${ctx.restaurant.city})` : ""} manages its own contact details. This
        launch ships without a public phone/email or social endpoint — use the order chat after
        checkout.
      </p>
    </Section>
  );
}

/** Story/description — the editor "story" copy or the record description. */
function StorySection({ ctx, display, dark = false, extra }: { ctx: PresetContext; display?: string; dark?: boolean; extra?: ReactNode }) {
  const story = ctx.data.profile.story || ctx.restaurant.description;
  return (
    <Section id="story" className="px-1 py-4">
      {extra}
      <h2 className={`${display ?? "font-serif"} text-xl font-bold ${dark ? "text-white" : "text-ink"}`}>
        Our story
      </h2>
      <p className={`mt-2 max-w-2xl whitespace-pre-line text-sm leading-relaxed ${dark ? "text-line-strong" : "text-ink-soft-2"}`}>
        {story || "This kitchen has not written its story yet."}
      </p>
    </Section>
  );
}

/** Featured dishes — is_featured items (or an honest note when none). */
function FeaturedDishesSection({
  ctx,
  renderItem,
  dark = false,
}: {
  ctx: PresetContext;
  renderItem: (item: PublicMenuItemWithAllergens) => ReactNode;
  dark?: boolean;
}) {
  const featured = ctx.groups.flatMap((g) => g.items).filter((i) => i.isFeatured).slice(0, 6);
  return (
    <Section id="featured_dishes" className="px-1 py-4">
      <h2 className={`font-serif text-xl font-bold ${dark ? "text-white" : "text-ink"}`}>
        Featured dishes
      </h2>
      {featured.length === 0 ? (
        <p className={`mt-2 text-sm ${dark ? "text-ink-mute" : "text-ink-soft"}`}>
          Chef's picks are being chosen — browse the full menu below.
        </p>
      ) : (
        <div className="mt-3 flex flex-col gap-2">{featured.map(renderItem)}</div>
      )}
    </Section>
  );
}

// ------------------------------------------------------------- lightboxes

/** Menu item detail lightbox — report + allergen chips + heart + AI badge. */
export function ItemDetailLightbox({
  item,
  restaurant,
  closed,
  aiBadge,
  favourited,
  onToggleFavourite,
  onReport,
  onClose,
  onAdd,
}: {
  item: PublicMenuItemWithAllergens;
  restaurant: PublicRestaurantDto;
  closed: boolean;
  aiBadge: boolean;
  favourited: boolean;
  onToggleFavourite: () => void;
  onReport: () => void;
  onClose: () => void;
  onAdd: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={item.name}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold text-ink">{item.name}</h3>
          <div className="flex items-center gap-2">
            {aiBadge && item.imageUrls.length > 0 ? <AiChip /> : null}
            <HeartButton
              favourited={favourited}
              onToggle={onToggleFavourite}
              label={`Save ${item.name} to favourites`}
            />
            <ReportButton onClick={onReport} />
            <button type="button" onClick={onClose} className="text-ink-mute hover:text-ink-soft-2">
              Close
            </button>
          </div>
        </div>
        {item.imageUrls[0] ? (
          <img src={item.imageUrls[0]!} alt={item.name} className="mt-3 max-h-96 w-full rounded-xl object-cover" />
        ) : (
          <p className="mt-3 text-sm text-ink-soft">No photo for this dish yet.</p>
        )}
        <p className="mt-3 text-sm text-ink-soft-2">{item.description}</p>
        {item.dietaryTags.length > 0 ? <p className="mt-1 text-xs text-ink-mute">{item.dietaryTags.join(", ")}</p> : null}
        <AllergenChipsPreset item={item} />
        <div className="mt-3 flex items-center justify-between">
          <Money cents={item.priceCents} className="text-lg font-semibold" />
          <button
            type="button"
            disabled={closed}
            title={closed ? "Currently closed" : undefined}
            onClick={onAdd}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
          >
            Add to cart
          </button>
        </div>
        {closed ? (
          <p className="mt-2 text-xs text-ink-soft">Currently closed — ordering opens during trading hours.</p>
        ) : (
          <p className="mt-2 text-xs text-ink-mute">
            Prices are re-computed server-side at checkout — you submit only item ids and quantities.
          </p>
        )}
      </div>
    </div>
  );
}

/** Gallery image lightbox — reports target the media asset. */
export function GalleryLightbox({
  image,
  onReport,
  onClose,
}: {
  image: PublicGalleryImage;
  onReport: () => void;
  onClose: () => void;
}) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4" role="dialog" aria-modal="true" aria-label={image.altText}>
      <div className="w-full max-w-lg rounded-2xl bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <h3 className="text-lg font-semibold text-ink">{image.altText || "Gallery image"}</h3>
          <div className="flex items-center gap-2">
            {image.isAiGenerated ? <AiChip /> : null}
            <ReportButton onClick={onReport} />
            <button type="button" onClick={onClose} className="text-ink-mute hover:text-ink-soft-2">
              Close
            </button>
          </div>
        </div>
        <img src={image.url} alt={image.altText} className="mt-3 max-h-96 w-full rounded-xl object-cover" />
      </div>
    </div>
  );
}

// =============================================================== EDITORIAL

/** Cuisine chip links for the editorial filter strip (taxonomy-backed). */
function cuisineHref(name: string): string {
  const slug = SA_CUISINES.find((c) => c.name.toLowerCase() === name.toLowerCase())?.slug;
  return slug ? `/discover?cuisineSlug=${encodeURIComponent(slug)}` : "/discover";
}

export function EditorialPreset({ ctx, orderPanel }: { ctx: PresetContext; orderPanel: ReactNode }) {
  const r = ctx.restaurant;
  const order = ctx.data.profile.sectionOrder;
  const has = (id: ProfileSection) => order.includes(id);
  const collage = [r.coverImageUrl ?? r.logoUrl, ...ctx.data.gallery.map((g) => g.url)].filter(Boolean).slice(0, 5);

  return (
    <div data-preset="editorial" className={`${presetRootClass("editorial")} mx-auto max-w-5xl px-4 pb-16`}>
      {/* HERO — asymmetric 2-col collage grid, lime chips, serif display */}
      {has("hero") ? (
        <Section id="hero" className="relative pt-6">
          <div className="preset-editorial-collage grid grid-cols-2 gap-3 md:grid-cols-[2fr_1fr]">
            <div className="relative col-span-2 overflow-hidden rounded-3xl bg-brand-soft md:col-span-1 md:row-span-2">
              {collage[0] ? (
                <img src={collage[0]!} alt={`${r.name} cover`} className="h-72 w-full object-cover md:h-full md:min-h-[420px]" />
              ) : (
                <div className="flex h-72 items-center justify-center bg-gradient-to-br from-brand-dark to-brand/50 text-4xl font-serif text-white md:h-full">
                  {r.name}
                </div>
              )}
            </div>
            {collage.slice(1, 4).map((url, i) => (
              <button
                key={url}
                type="button"
                onClick={() => ctx.openGalleryImage(ctx.data.gallery[i]!)}
                className={`overflow-hidden rounded-2xl ${i === 1 ? "hidden md:block" : ""}`}
                aria-label="Open gallery image"
              >
                <img src={url} alt={`${r.name} photo ${i + 2}`} className="h-40 w-full object-cover md:h-full" loading="lazy" />
              </button>
            ))}
          </div>

          <div className="mt-6 flex flex-wrap items-start justify-between gap-4">
            <div className="max-w-2xl">
              <div className="flex flex-wrap items-center gap-2">
                {r.cuisines.slice(0, 3).map((c) => (
                  <span key={c} className="rounded-full bg-brand px-2.5 py-0.5 text-xs font-bold text-brand-dark">
                    {c}
                  </span>
                ))}
                <OpenBadgeChip status={ctx.hoursStatus} />
                {ctx.aiBadge ? <AiChip /> : null}
              </div>
              <h1 className="mt-3 font-serif text-4xl font-bold text-ink">{r.name}</h1>
              <p className="mt-1 text-sm text-ink-soft">
                {r.city ? `${r.city} — ` : ""}destination dining, delivered.
              </p>
              {/* Dropdown filter chips inline near the top (cuisine). */}
              <div className="mt-3 flex flex-wrap gap-2">
                {r.cuisines.slice(0, 4).map((c) => (
                  <a
                    key={c}
                    href={cuisineHref(c)}
                    className="rounded-full border border-line-strong px-3 py-1 text-xs font-medium text-ink-soft-2 hover:border-brand hover:bg-brand/10"
                  >
                    {c} →
                  </a>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <ReportButton onClick={ctx.reportProfile} label="Report profile" />
            </div>
          </div>
          <div className="mt-4 border-b-2 border-brand pb-4">
            <CtaCluster ctx={ctx} />
          </div>
        </Section>
      ) : null}

      {has("story") ? <StorySection ctx={ctx} /> : null}

      {/* Editorial collection label strip — "Local Favourites" style tagline */}
      <div className="my-6 rounded-2xl bg-brand-soft px-6 py-5 text-center">
        <p className="text-xs font-bold uppercase tracking-[0.2em] text-brand">NUMO collection</p>
        <p className="mt-1 font-serif text-2xl italic text-ink">A local favourite worth the trip</p>
        <Link to="/discover/$collection" params={{ collection: "local_favourites" }} className="mt-2 inline-block text-sm font-medium text-brand underline underline-offset-4">
          See more Local Favourites →
        </Link>
      </div>

      {has("featured_dishes") ? (
        <FeaturedDishesSection
          ctx={ctx}
          renderItem={(item) => (
            <div key={item.id} className="flex items-start justify-between gap-4 rounded-2xl border border-line bg-white p-3">
              <div className="min-w-0">
                <button type="button" onClick={() => ctx.openItem(item)} className="font-serif text-base font-semibold text-ink hover:text-brand">
                  {item.name}
                </button>
                <p className="mt-0.5 text-sm text-ink-soft">{item.description}</p>
                <AllergenChipsPreset item={item} />
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <Money cents={item.priceCents} className="font-mono text-ink" />
                <button
                  type="button"
                  disabled={ctx.closed}
                  onClick={() => ctx.addItem(item)}
                  className="rounded-lg bg-brand px-3 py-1.5 text-sm font-semibold text-brand-dark hover:brightness-95 disabled:opacity-40"
                >
                  Add
                </button>
              </div>
            </div>
          )}
        />
      ) : null}

      {/* Menu — open list, hearts on items, generous whitespace */}
      {has("menu_categories") ? (
        <Section id="menu_categories" className="px-1 py-4">
          <h2 className="font-serif text-2xl font-bold text-ink">Menu</h2>
          {ctx.groups.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">The menu is not published yet.</p>
          ) : (
            ctx.groups.map((group) => (
              <div key={group.id} className="mt-4">
                <h3 className="font-serif text-lg font-semibold text-ink">{group.name}</h3>
                <ul className="mt-2 flex flex-col divide-y divide-wash-2">
                  {group.items.map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-4 py-3">
                      <div className="flex min-w-0 items-start gap-3">
                        {item.imageUrls[0] ? (
                          <button type="button" onClick={() => ctx.openItem(item)} className="shrink-0">
                            <img src={item.imageUrls[0]!} alt={item.name} className="h-16 w-16 rounded-xl object-cover" loading="lazy" />
                          </button>
                        ) : null}
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <button type="button" onClick={() => ctx.openItem(item)} className="text-left font-medium text-ink hover:text-brand">
                              {item.name}
                            </button>
                            {item.isFeatured ? (
                              <span className="rounded-full bg-brand px-2 py-0.5 text-[11px] font-bold text-brand-dark">Featured</span>
                            ) : null}
                          </div>
                          {item.description ? <p className="mt-0.5 text-sm text-ink-soft">{item.description}</p> : null}
                          <AllergenChipsPreset item={item} />
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-3">
                        <Money cents={item.priceCents} className="text-ink" />
                        <HeartButton
                          favourited={ctx.favouritedItemIds.has(item.id)}
                          onToggle={() => ctx.toggleItemFavourite(item)}
                          label={`Save ${item.name} to favourites`}
                        />
                        <button
                          type="button"
                          disabled={ctx.closed}
                          title={ctx.closed ? "Currently closed" : undefined}
                          onClick={() => ctx.addItem(item)}
                          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                        >
                          Add
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))
          )}
        </Section>
      ) : null}

      {/* Gallery — bordered photo wall */}
      {has("gallery") && ctx.data.gallery.length > 0 ? (
        <Section id="gallery" className="px-1 py-4">
          <h2 className="font-serif text-2xl font-bold text-ink">Gallery</h2>
          <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3">
            {ctx.data.gallery.map((image) => (
              <button key={image.id} type="button" onClick={() => ctx.openGalleryImage(image)} aria-label={`Open image: ${image.altText}`} className="overflow-hidden rounded-xl">
                <img src={image.url} alt={image.altText} className="h-36 w-full object-cover transition hover:scale-105" loading="lazy" />
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      {has("promotions") ? <PromotionsSection ctx={ctx} /> : null}
      {has("reviews") ? <ReviewsSection ctx={ctx} /> : null}
      {has("hours_location") ? <HoursLocationSection ctx={ctx} /> : null}
      {has("contact_socials") ? <ContactSocialsSection ctx={ctx} /> : null}

      {/* CTAs — one final cluster; individual section hooks preserved */}
      <Section id="delivery_cta" className="mt-2" />
      <Section id="collection_cta" className="mt-2" />
      <Section id="dine_in_cta" className="mt-2" />
      <Section id="group_order_cta" className="mt-2 pb-2" />
      <CtaCluster ctx={ctx} />

      {orderPanel ? <div className="mt-8">{orderPanel}</div> : null}
    </div>
  );
}

// ============================================================== MENU_FIRST

/**
 * The overlapping review-quote card copy: the TOP review's text when one
 * exists, else the aggregate rating summary (never a fabricated quote).
 */
export function menuFirstQuote(data: PublicRestaurantPageData): { text: string; attribution: string } {
  const top = data.reviews[0];
  if (top?.text) {
    return { text: top.text, attribution: "Diner review" };
  }
  const r = data.restaurant;
  return {
    text:
      r && r.reviewCount > 0
        ? `${r.reviewCount} diners rate this kitchen ${r.averageRating.toFixed(1)} out of 5.`
        : "Be the first to review this kitchen.",
    attribution: "Rating summary",
  };
}

export function MenuFirstPreset({ ctx, orderPanel }: { ctx: PresetContext; orderPanel: ReactNode }) {
  const r = ctx.restaurant;
  const order = ctx.data.profile.sectionOrder;
  const has = (id: ProfileSection) => order.includes(id);
  const quote = menuFirstQuote(ctx.data);
  const heroImage = r.coverImageUrl ?? r.logoUrl ?? ctx.data.gallery[0]?.url;

  return (
    <div data-preset="menu_first" className={`${presetRootClass("menu_first")} min-h-screen bg-cream pb-16`}>
      {/* HERO — cream, photo with OVERLAPPING review-quote card, CTAs on top */}
      {has("hero") ? (
        <Section id="hero" className="relative px-4 pt-6 sm:px-6">
          <div className="relative mx-auto max-w-4xl">
            <div className="relative h-72 overflow-hidden rounded-3xl bg-cream sm:h-80">
              {heroImage ? (
                <img src={heroImage} alt={r.name} className="h-full w-full object-cover" />
              ) : (
                <div className="flex h-full items-center justify-center font-serif text-4xl text-brand-dark">{r.name}</div>
              )}
              <div className="absolute left-4 top-4 flex items-center gap-2">
                <OpenBadgeChip status={ctx.hoursStatus} />
                {ctx.aiBadge ? <AiChip /> : null}
              </div>
              <div className="absolute right-4 top-4">
                <ReportButton onClick={ctx.reportProfile} label="Report profile" />
              </div>
            </div>

            {/* Overlapping quote card */}
            <figure className="preset-menufirst-quote relative z-10 mx-auto -mt-16 max-w-xl rounded-2xl border border-brand-dark/10 bg-white p-5 shadow-lg">
              <blockquote className="font-serif text-lg italic leading-snug text-ink">“{quote.text}”</blockquote>
              <figcaption className="mt-3 flex items-center gap-2">
                <AvatarInitials name={r.name} className="h-8 w-8 bg-brand text-brand-dark" />
                <span className="text-sm font-medium text-amber-600">★ {r.averageRating.toFixed(1)}</span>
                <span className="text-xs text-ink-soft">({r.reviewCount} reviews)</span>
                <span className="ml-auto text-[11px] font-semibold uppercase tracking-wide text-ink-mute">{quote.attribution}</span>
              </figcaption>
            </figure>

            <div className="mt-5 text-center">
              <h1 className="font-serif text-4xl font-bold text-ink">{r.name}</h1>
              <p className="mt-1 text-sm text-ink-soft-2">
                {r.cuisines.length > 0 ? r.cuisines.join(" · ") : "Takeaway"}
                {r.city ? ` — ${r.city}` : ""}
              </p>
              <SpecialTodayBanner message={specialTodayMessage(ctx.data.hours?.specialToday ?? null)} />
              {/* CTAs prominent at the top — NO reservation */}
              <div className="mt-4 flex justify-center">
                <CtaCluster ctx={ctx} tone="cream" />
              </div>
            </div>
          </div>
        </Section>
      ) : null}

      <div className="mx-auto mt-8 max-w-4xl px-4 sm:px-6">
        {/* MENU — serif heading, short intro, collapsible categories, dish rows */}
        {has("menu_categories") ? (
          <Section id="menu_categories" className="px-1">
            <h2 className="font-serif text-3xl font-bold text-ink">Menu</h2>
            <p className="mt-1 max-w-xl text-sm text-ink-soft-2">
              {r.description ? r.description.slice(0, 160) : "Classic takeaway, made to order."}
            </p>
            <div className="mt-4 flex flex-col gap-3">
              {ctx.groups.length === 0 ? <p className="text-sm text-ink-soft">The menu is not published yet.</p> : null}
              {ctx.groups.map((group) => (
                <MenuFirstCategory
                  key={group.id}
                  group={group}
                  ctx={ctx}
                />
              ))}
            </div>
          </Section>
        ) : null}

        {has("featured_dishes") ? (
          <FeaturedDishesSection
            ctx={ctx}
            renderItem={(item) => (
              <div key={item.id} className="flex items-center justify-between gap-4 rounded-xl border border-brand-dark/10 bg-white p-3">
                <div className="min-w-0">
                  <button type="button" onClick={() => ctx.openItem(item)} className="font-serif font-semibold text-ink hover:text-brand">
                    {item.name}
                  </button>
                  <p className="text-sm text-ink-soft">{item.description}</p>
                  <AllergenChipsPreset item={item} />
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Money cents={item.priceCents} />
                  <button
                    type="button"
                    disabled={ctx.closed}
                    onClick={() => ctx.addItem(item)}
                    className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          />
        ) : null}

        {has("promotions") ? <PromotionsSection ctx={ctx} /> : null}

        {has("gallery") && ctx.data.gallery.length > 0 ? (
          <Section id="gallery" className="px-1 py-4">
            <h2 className="font-serif text-xl font-bold text-ink">From the kitchen</h2>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {ctx.data.gallery.slice(0, 8).map((image) => (
                <button key={image.id} type="button" onClick={() => ctx.openGalleryImage(image)} aria-label={`Open image: ${image.altText}`}>
                  <img src={image.url} alt={image.altText} className="h-28 w-full rounded-xl object-cover" loading="lazy" />
                </button>
              ))}
            </div>
          </Section>
        ) : null}

        {has("reviews") ? <ReviewsSection ctx={ctx} /> : null}
        {has("hours_location") ? <HoursLocationSection ctx={ctx} /> : null}
        {has("contact_socials") ? <ContactSocialsSection ctx={ctx} /> : null}

        <Section id="delivery_cta" className="mt-2" />
        <Section id="collection_cta" className="mt-2" />
        <Section id="dine_in_cta" className="mt-2" />
        <Section id="group_order_cta" className="mt-2 pb-2" />
        <CtaCluster ctx={ctx} tone="cream" />

        {orderPanel ? <div className="mt-8">{orderPanel}</div> : null}
      </div>
    </div>
  );
}

/** Collapsible category with dish rows (thumbnail + name + description + price). */
function MenuFirstCategory({ group, ctx }: { group: MenuCategoryGroup; ctx: PresetContext }) {
  return (
    <details className="group overflow-hidden rounded-2xl border border-brand-dark/10 bg-white shadow-sm" open={true}>
      <summary className="flex cursor-pointer items-center justify-between px-4 py-3 font-serif text-lg font-semibold text-ink">
        {group.name}
        <span className="text-sm font-normal text-ink-mute group-open:hidden">Show ({group.items.length})</span>
        <span className="hidden text-sm font-normal text-ink-mute group-open:inline">Hide</span>
      </summary>
      <ul className="flex flex-col gap-3 px-4 pb-4">
        {group.items.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-3 border-t border-wash-2 pt-3">
            <div className="flex min-w-0 items-start gap-3">
              {item.imageUrls[0] ? (
                <button type="button" onClick={() => ctx.openItem(item)} className="shrink-0">
                  <img src={item.imageUrls[0]!} alt={item.name} className="h-14 w-14 rounded-lg object-cover" loading="lazy" />
                </button>
              ) : null}
              <div className="min-w-0">
                <button type="button" onClick={() => ctx.openItem(item)} className="text-left font-medium text-ink hover:text-brand">
                  {item.name}
                </button>
                {item.description ? <p className="text-sm text-ink-soft">{item.description}</p> : null}
                <AllergenChipsPreset item={item} />
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <Money cents={item.priceCents} />
              <HeartButton
                favourited={ctx.favouritedItemIds.has(item.id)}
                onToggle={() => ctx.toggleItemFavourite(item)}
                label={`Save ${item.name} to favourites`}
              />
              <button
                type="button"
                disabled={ctx.closed}
                title={ctx.closed ? "Currently closed" : undefined}
                onClick={() => ctx.addItem(item)}
                className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
              >
                Add
              </button>
            </div>
          </li>
        ))}
      </ul>
    </details>
  );
}

// ================================================================= GALLERY

export function GalleryPreset({ ctx, orderPanel }: { ctx: PresetContext; orderPanel: ReactNode }) {
  const r = ctx.restaurant;
  const order = ctx.data.profile.sectionOrder;
  const has = (id: ProfileSection) => order.includes(id);
  // Dense grid: up to 10 photos — 5 columns x 2 rows on desktop, 2-col mobile.
  const photos = [
    ...(r.coverImageUrl ? [{ id: "cover", url: r.coverImageUrl, altText: r.name, isAiGenerated: false }] : []),
    ...ctx.data.gallery,
  ].slice(0, 10);

  return (
    <div data-preset="gallery" className={`${presetRootClass("gallery")} bg-wash pb-16`}>
      {/* Dense photo grid fills the top */}
      {has("gallery") && photos.length > 0 ? (
        <Section id="gallery" className="px-0 pt-0">
          <div className="preset-gallery-grid grid grid-cols-2 gap-0.5 sm:grid-cols-5">
            {photos.map((image, i) => (
              <button
                key={`${image.id}-${i}`}
                type="button"
                onClick={() => (image.id === "cover" ? undefined : ctx.openGalleryImage(image))}
                className={`group relative overflow-hidden ${i === 0 ? "col-span-2 row-span-2 sm:col-span-2 sm:row-span-2" : ""}`}
                aria-label={`Open image: ${image.altText}`}
              >
                <img
                  src={image.url}
                  alt={image.altText}
                  className={`h-full w-full object-cover ${i === 0 ? "aspect-square sm:aspect-auto sm:h-full sm:min-h-full" : "aspect-square"}`}
                  loading="lazy"
                />
              </button>
            ))}
          </div>
        </Section>
      ) : null}

      {/* Name/logo + quick action buttons BELOW the grid */}
      {has("hero") ? (
        <Section id="hero" className="mx-auto max-w-5xl px-4 pt-6">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="flex items-center gap-4">
              {r.logoUrl ? (
                <img src={r.logoUrl} alt={`${r.name} logo`} className="h-16 w-16 rounded-2xl border border-line bg-white object-cover" />
              ) : (
                <AvatarInitials name={r.name} className="h-16 w-16 bg-brand text-lg text-white" />
              )}
              <div>
                <h1 className="text-3xl font-bold text-ink">{r.name}</h1>
                <p className="mt-0.5 text-sm text-ink-soft">
                  {r.cuisines.length > 0 ? r.cuisines.join(" · ") : "Café"}
                  {r.city ? ` — ${r.city}` : ""}
                </p>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <OpenBadgeChip status={ctx.hoursStatus} />
                  {ctx.aiBadge ? <AiChip /> : null}
                  <span className="text-sm font-medium text-amber-600">★ {r.averageRating.toFixed(1)}</span>
                  <span className="text-xs text-ink-mute">({r.reviewCount})</span>
                </div>
              </div>
            </div>
            <div className="flex flex-col items-end gap-2">
              <ReportButton onClick={ctx.reportProfile} label="Report profile" />
              <SpecialTodayBanner message={specialTodayMessage(ctx.data.hours?.specialToday ?? null)} />
            </div>
          </div>
          {/* Quick actions below the grid */}
          <div className="mt-4 border-b border-line pb-4">
            <CtaCluster ctx={ctx} />
          </div>
        </Section>
      ) : null}

      <div className="mx-auto max-w-5xl px-4">
        {has("story") ? <StorySection ctx={ctx} display="font-sans" /> : null}

        {has("featured_dishes") ? (
          <FeaturedDishesSection
            ctx={ctx}
            renderItem={(item) => (
              <div key={item.id} className="flex items-center justify-between gap-3 rounded-xl border border-line bg-white p-3">
                <div className="flex min-w-0 items-center gap-3">
                  {item.imageUrls[0] ? (
                    <button type="button" onClick={() => ctx.openItem(item)} className="shrink-0">
                      <img src={item.imageUrls[0]!} alt={item.name} className="h-12 w-12 rounded-lg object-cover" loading="lazy" />
                    </button>
                  ) : null}
                  <div className="min-w-0">
                    <button type="button" onClick={() => ctx.openItem(item)} className="text-left font-medium text-ink hover:text-brand">
                      {item.name}
                    </button>
                    <p className="truncate text-sm text-ink-soft">{item.description}</p>
                    <AllergenChipsPreset item={item} />
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Money cents={item.priceCents} />
                  <button
                    type="button"
                    disabled={ctx.closed}
                    onClick={() => ctx.addItem(item)}
                    className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          />
        ) : null}

        {/* Menu — light rows with thumbnails */}
        {has("menu_categories") ? (
          <Section id="menu_categories" className="px-1 py-4">
            <h2 className="font-sans text-xl font-bold text-ink">Menu</h2>
            {ctx.groups.length === 0 ? <p className="mt-2 text-sm text-ink-soft">The menu is not published yet.</p> : null}
            {ctx.groups.map((group) => (
              <div key={group.id} className="mt-3">
                <h3 className="text-base font-semibold text-ink-deep">{group.name}</h3>
                <ul className="mt-2 flex flex-col divide-y divide-wash-2 rounded-2xl border border-line bg-white">
                  {group.items.map((item) => (
                    <li key={item.id} className="flex items-center justify-between gap-3 px-3 py-2.5">
                      <div className="flex min-w-0 items-center gap-3">
                        {item.imageUrls[0] ? (
                          <button type="button" onClick={() => ctx.openItem(item)} className="shrink-0">
                            <img src={item.imageUrls[0]!} alt={item.name} className="h-12 w-12 rounded-lg object-cover" loading="lazy" />
                          </button>
                        ) : null}
                        <div className="min-w-0">
                          <button type="button" onClick={() => ctx.openItem(item)} className="text-left font-medium text-ink hover:text-brand">
                            {item.name}
                          </button>
                          {item.description ? <p className="truncate text-sm text-ink-soft">{item.description}</p> : null}
                          <AllergenChipsPreset item={item} />
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Money cents={item.priceCents} />
                        <HeartButton
                          favourited={ctx.favouritedItemIds.has(item.id)}
                          onToggle={() => ctx.toggleItemFavourite(item)}
                          label={`Save ${item.name} to favourites`}
                        />
                        <button
                          type="button"
                          disabled={ctx.closed}
                          title={ctx.closed ? "Currently closed" : undefined}
                          onClick={() => ctx.addItem(item)}
                          className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                        >
                          Add
                        </button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </Section>
        ) : null}

        {has("promotions") ? <PromotionsSection ctx={ctx} /> : null}
        {has("reviews") ? <ReviewsSection ctx={ctx} /> : null}
        {has("hours_location") ? <HoursLocationSection ctx={ctx} /> : null}
        {has("contact_socials") ? <ContactSocialsSection ctx={ctx} /> : null}

        <Section id="delivery_cta" className="mt-2" />
        <Section id="collection_cta" className="mt-2" />
        <Section id="dine_in_cta" className="mt-2" />
        <Section id="group_order_cta" className="mt-2 pb-2" />
        <CtaCluster ctx={ctx} />

        {orderPanel ? <div className="mt-8">{orderPanel}</div> : null}
      </div>
    </div>
  );
}

// ============================================================= CONTEMPORARY

export function ContemporaryPreset({ ctx, orderPanel }: { ctx: PresetContext; orderPanel: ReactNode }) {
  const r = ctx.restaurant;
  const order = ctx.data.profile.sectionOrder;
  const has = (id: ProfileSection) => order.includes(id);
  const galleryUrls = [r.coverImageUrl, ...ctx.data.gallery.map((g) => g.url)].filter(Boolean) as string[];
  const brandStatement =
    ctx.data.profile.story
      ? ctx.data.profile.story.slice(0, 90)
      : r.cuisines.length > 0
        ? `${r.cuisines[0]}. Done properly.`
        : "Fast. Fresh. Properly made.";

  return (
    <div data-preset="contemporary" className={`${presetRootClass("contemporary")} min-h-screen bg-brand-dark pb-16 text-wash-2`}>
      {/* Bold full-bleed DARK hero with big serif brand statement */}
      {has("hero") ? (
        <Section id="hero" className="preset-contemporary-hero relative">
          <div className="relative min-h-[420px] overflow-hidden bg-brand-dark">
            {r.coverImageUrl ? (
              <img src={r.coverImageUrl} alt={r.name} className="absolute inset-0 h-full w-full object-cover opacity-40" />
            ) : null}
            <div className="absolute inset-0 bg-gradient-to-t from-brand-dark via-brand-dark/60 to-transparent" />
            <div className="relative flex min-h-[420px] flex-col justify-end px-6 py-10 sm:px-10">
              <div className="flex flex-wrap items-center gap-2">
                <OpenBadgeChip status={ctx.hoursStatus} dark={true} />
                {ctx.aiBadge ? <AiChip dark={true} /> : null}
                {r.city ? <span className="text-xs font-semibold uppercase tracking-[0.25em] text-brand">{r.city}</span> : null}
              </div>
              <h1 className="mt-3 max-w-3xl font-serif text-5xl font-black leading-tight text-white sm:text-6xl">{r.name}</h1>
              <p className="mt-2 max-w-xl font-serif text-xl italic text-line">{brandStatement}</p>
              <div className="mt-6 flex flex-wrap items-center gap-3">
                <CtaCluster ctx={ctx} tone="dark" />
                <ReportButton onClick={ctx.reportProfile} label="Report profile" />
              </div>
            </div>
          </div>
        </Section>
      ) : null}

      <div className="mx-auto max-w-5xl px-4 sm:px-6">
        {/* Asymmetric arrangement: one large + two stacked */}
        {has("gallery") && galleryUrls.length > 0 ? (
          <Section id="gallery" className="px-1 py-8">
            <div className="grid grid-cols-1 gap-3 md:grid-cols-[2fr_1fr]">
              {/* The large tile shows the cover (not a media asset — no report
                  target), so it renders as an image rather than a button. */}
              <div className="overflow-hidden rounded-2xl">
                <img src={galleryUrls[0]!} alt={`${r.name} feature`} className="h-64 w-full object-cover md:h-80" loading="lazy" />
              </div>
              <div className="grid grid-rows-2 gap-3">
                {galleryUrls.slice(1, 3).map((url, i) => (
                  <button
                    key={url}
                    type="button"
                    onClick={() => ctx.openGalleryImage(ctx.data.gallery[i]!)}
                    className="overflow-hidden rounded-2xl"
                    aria-label="Open gallery image"
                  >
                    <img src={url} alt={`${r.name} detail ${i + 1}`} className="h-32 w-full object-cover md:h-[152px]" loading="lazy" />
                  </button>
                ))}
                {galleryUrls.length < 2 ? <div className="rounded-2xl border border-ink" /> : null}
              </div>
            </div>
          </Section>
        ) : null}

        {has("featured_dishes") ? (
          <FeaturedDishesSection
            ctx={ctx}
            dark={true}
            renderItem={(item) => (
              <div key={item.id} className="flex items-center justify-between gap-4 rounded-2xl bg-brand-dark p-4">
                <div className="min-w-0">
                  <button type="button" onClick={() => ctx.openItem(item)} className="font-serif text-lg font-bold text-white hover:text-brand">
                    {item.name}
                  </button>
                  <p className="text-sm text-ink-mute">{item.description}</p>
                  <AllergenChipsPreset item={item} dark={true} />
                </div>
                <div className="flex shrink-0 items-center gap-3">
                  <Money cents={item.priceCents} className="text-white" />
                  <button
                    type="button"
                    disabled={ctx.closed}
                    onClick={() => ctx.addItem(item)}
                    className="rounded-lg bg-brand px-4 py-2 text-sm font-bold text-brand-dark hover:brightness-95 disabled:opacity-40"
                  >
                    Add
                  </button>
                </div>
              </div>
            )}
          />
        ) : null}

        {/* Menu as bold cards on the dark surface */}
        {has("menu_categories") ? (
          <Section id="menu_categories" className="px-1 py-4">
            <h2 className="font-serif text-3xl font-black text-white">Menu</h2>
            {ctx.groups.length === 0 ? <p className="mt-2 text-sm text-ink-soft">The menu is not published yet.</p> : null}
            {ctx.groups.map((group) => (
              <div key={group.id} className="mt-5">
                <h3 className="text-xs font-bold uppercase tracking-[0.25em] text-brand">{group.name}</h3>
                <div className="mt-3 grid gap-3 sm:grid-cols-2">
                  {group.items.map((item) => (
                    <div key={item.id} className="flex flex-col gap-2 rounded-2xl bg-brand-dark p-4">
                      <div className="flex items-start justify-between gap-3">
                        <button type="button" onClick={() => ctx.openItem(item)} className="text-left font-serif text-lg font-bold text-white hover:text-brand">
                          {item.name}
                        </button>
                        <Money cents={item.priceCents} className="text-white" />
                      </div>
                      {item.imageUrls[0] ? (
                        <button type="button" onClick={() => ctx.openItem(item)} className="overflow-hidden rounded-xl">
                          <img src={item.imageUrls[0]!} alt={item.name} className="h-36 w-full object-cover" loading="lazy" />
                        </button>
                      ) : null}
                      {item.description ? <p className="text-sm text-ink-mute">{item.description}</p> : null}
                      <AllergenChipsPreset item={item} dark={true} />
                      <div className="mt-auto flex items-center justify-between">
                        <HeartButton
                          favourited={ctx.favouritedItemIds.has(item.id)}
                          onToggle={() => ctx.toggleItemFavourite(item)}
                          label={`Save ${item.name} to favourites`}
                          dark={true}
                        />
                        <button
                          type="button"
                          disabled={ctx.closed}
                          title={ctx.closed ? "Currently closed" : undefined}
                          onClick={() => ctx.addItem(item)}
                          className="rounded-lg bg-white px-4 py-2 text-sm font-bold text-brand-dark hover:bg-line disabled:opacity-40"
                        >
                          Add
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            ))}
          </Section>
        ) : null}

        {has("story") ? <StorySection ctx={ctx} dark={true} /> : null}
        {has("promotions") ? <PromotionsSection ctx={ctx} dark={true} /> : null}
        {has("reviews") ? <ReviewsSection ctx={ctx} dark={true} /> : null}
        {has("hours_location") ? <HoursLocationSection ctx={ctx} dark={true} /> : null}
        {has("contact_socials") ? <ContactSocialsSection ctx={ctx} dark={true} /> : null}

        <Section id="delivery_cta" className="mt-2" />
        <Section id="collection_cta" className="mt-2" />
        <Section id="dine_in_cta" className="mt-2" />
        <Section id="group_order_cta" className="mt-2 pb-2" />
        <CtaCluster ctx={ctx} tone="dark" />

        {orderPanel ? <div className="mt-8">{orderPanel}</div> : null}
      </div>
    </div>
  );
}

// ================================================================ RENDERER

/** Renders the SELECTED preset end-to-end. */
export function PresetRestaurantRenderer({
  preset,
  ctx,
  orderPanel,
}: {
  preset: LayoutPreset;
  ctx: PresetContext;
  orderPanel: ReactNode;
}) {
  // Mini-website chrome (iteration-12 §3.1 §1/§7): sticky header with the
  // restaurant logo + cart badge; Penn Blue footer with live hours,
  // navigation anchors and "Powered by NUMO".
  const hoursSummary = ctx.data.hours
    ? ctx.data.hours.days.map((d) => (d.isClosed ? "Closed" : `${d.openTime}–${d.closeTime}`)).filter(Boolean).slice(0, 7).join(" · ")
    : "Hours published at the counter";
  const body = (() => {
    switch (preset) {
      case "menu_first":
        return <MenuFirstPreset ctx={ctx} orderPanel={orderPanel} />;
      case "gallery":
        return <GalleryPreset ctx={ctx} orderPanel={orderPanel} />;
      case "contemporary":
        return <ContemporaryPreset ctx={ctx} orderPanel={orderPanel} />;
      case "editorial":
      default:
        return <EditorialPreset ctx={ctx} orderPanel={orderPanel} />;
    }
  })();
  return (
    <>
      <ListingHeader
        restaurantName={ctx.restaurant.name}
        logoUrl={ctx.restaurant.logoUrl ?? null}
        cartCount={ctx.cartCount}
        cartPulse={false}
        onOpenCart={ctx.openCart}
      />
      {body}
      <ListingFooter
        restaurantName={ctx.restaurant.name}
        hoursSummary={hoursSummary}
        area={ctx.restaurant.city || ""}
        phone={null}
      />
    </>
  );
}
