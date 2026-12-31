import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Card, FeeLine, Field, Input, Money, formatZar } from "@munchmap/ui";
import type { PublicMenuItemDto, PublicRestaurantDto } from "@munchmap/types";
import { createOrderFn, type CreateOrderOutcome } from "../server/create-order";
import type {
  PublicGalleryImage,
  PublicMenuItemWithAllergens,
  PublicRestaurantPageData,
} from "../server/public-restaurant";
import { fetchUberQuoteFn, PASS_THROUGH_LINE_LABEL, type UberQuoteOutcome } from "../server/uber-quote";
import { initializeOrderPaymentFn } from "../server/payment";
import { createGroupOrderDraftFn } from "../server/group-orders";
import { PB_COLLECTIONS } from "@munchmap/types";
import {
  addOrIncrementLine,
  cartItemCount,
  foodSubtotalCents,
  FEE_NOTE,
  isDeliveryDetailsComplete,
  loadCart,
  removeLine,
  saveCart,
  setLineQuantity,
  type CartLine,
  type DeliveryDetails,
  type Fulfillment,
} from "../lib/cart";
import { applyDiscountSelection, toOrderDiscountInputs, type DiscountSelection } from "../lib/discounts";
import { allergenDisplay } from "../lib/allergens";
import { hoursRows, openBadge, orderingDisabled, type HoursStatusLike } from "../lib/hours";
import { isReviewableStatus } from "../lib/review-form";
import { showAiBadge } from "../lib/ai-badge";
import { quoteExpired, quoteMinutesLeft } from "../lib/quote-expiry";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { toggleMealFavourite } from "../lib/favourites";
import { ReportButton, ReportDialog, type ReportTarget } from "../components/report-dialog";

export interface RestaurantLoaderData extends PublicRestaurantPageData {}

interface MenuCategoryGroup {
  id: string;
  name: string;
  items: PublicMenuItemWithAllergens[];
}

export function RestaurantPage({ data }: { data: RestaurantLoaderData }) {
  const navigate = useNavigate();
  const restaurant: PublicRestaurantDto | null = data.restaurant;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [openCategories, setOpenCategories] = useState<Set<string>>(new Set());
  const [lightboxItem, setLightboxItem] = useState<PublicMenuItemWithAllergens | null>(null);
  const [galleryLightbox, setGalleryLightbox] = useState<PublicGalleryImage | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("collection");
  const [delivery, setDelivery] = useState<DeliveryDetails>({
    contactName: "",
    contactPhone: "",
    addressLine1: "",
    city: "",
  });
  // One-discount state (see lib/discounts.ts): a code OR credits, never both.
  const [discount, setDiscount] = useState<DiscountSelection>({ source: "none" });
  const [codeInput, setCodeInput] = useState("");
  // Uber Direct quote for this restaurant + address.
  const [quote, setQuote] = useState<UberQuoteOutcome | null>(null);
  const [quoteLoading, setQuoteLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [paying, setPaying] = useState(false);
  const [result, setResult] = useState<CreateOrderOutcome | null>(null);
  const [paymentResult, setPaymentResult] = useState<{ ok: boolean; mock?: boolean; message?: string; authorizationUrl?: string | null } | null>(null);
  const [groupOrderError, setGroupOrderError] = useState<string | null>(null);
  const [mealFavourited, setMealFavourited] = useState(false);
  const [creditsBalance, setCreditsBalance] = useState<number | null>(null);
  const [creditsExpiry, setCreditsExpiry] = useState<string | null>(null);

  const isDeliveryRoute = Boolean(restaurant && restaurant.deliveryEnabled);

  // Cart state lives in this component and mirrors sessionStorage keyed per
  // restaurant (ported from the source pattern — no global store).
  useEffect(() => {
    if (!restaurant) return;
    setLines(loadCart(window.sessionStorage, restaurant.id));
    setCartLoaded(true);
    setDelivery((d) => ({ ...d, city: restaurant.city || d.city }));
  }, [restaurant?.id]);

  // Credits balance + next expiry (credits_ledger is readable by the user;
  // the running balance is the signed sum, expiry is the next positive entry).
  useEffect(() => {
    const token = currentCustomerToken();
    if (!token) return;
    const pb = getPb();
    void pb
      .collection(PB_COLLECTIONS.creditsLedger)
      .getFullList({ filter: `user != ""`, requestKey: null })
      .then((rows) => {
        // The list rule already scopes to the signed-in user; sum the ledger.
        let balance = 0;
        const expiries: string[] = [];
        for (const row of rows) {
          balance += Number(row.amount_cents ?? 0);
          const expires = row.expires_at ? String(row.expires_at) : "";
          if (Number(row.amount_cents ?? 0) > 0 && expires) expiries.push(expires);
        }
        setCreditsBalance(balance);
        setCreditsExpiry(expiries.sort()[0] ?? null);
      })
      .catch(() => setCreditsBalance(0));
  }, [currentCustomerToken()]);

  const updateLines = useCallback(
    (next: CartLine[]) => {
      setLines(next);
      if (cartLoaded && restaurant) saveCart(window.sessionStorage, restaurant.id, next);
    },
    [cartLoaded, restaurant?.id],
  );

  const groups: MenuCategoryGroup[] = useMemo(() => {
    if (!restaurant) return [];
    return data.categories
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: data.items.filter((i) => i.categoryId === category.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [data.categories, data.items]);

  const subtotal = foodSubtotalCents(lines);
  /** Opens the item lightbox and seeds the meal-favourite heart state. */
  function openLightbox(item: PublicMenuItemWithAllergens) {
    setLightboxItem(item);
    try {
      const raw = window.localStorage.getItem("munchmap-favourites");
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      setMealFavourited(
        Array.isArray(parsed) &&
          parsed.some(
            (e) =>
              e &&
              typeof e === "object" &&
              (e as { kind?: string; id?: string }).kind === "meal" &&
              (e as { id?: string }).id === item.id,
          ),
      );
    } catch {
      setMealFavourited(false);
    }
  }
  const deliveryReady = fulfillment === "collection" || isDeliveryDetailsComplete(delivery);
  // Gap 4: live open/closed verdict computed server-side from operating_hours
  // + special_hours (never a publish snapshot).
  const hoursStatus: HoursStatusLike | null = data.hours
    ? { open: data.hours.openNow, source: data.hours.openSource, reason: data.hours.openReason }
    : null;
  const currentlyClosed = hoursStatus ? orderingDisabled(hoursStatus) : false;
  const canCheckout =
    lines.length > 0 &&
    deliveryReady &&
    !submitting &&
    !currentlyClosed &&
    (fulfillment === "collection" || (quote?.ok && quote.quote && !quoteExpired(quote.quote)));

  async function checkQuote(): Promise<UberQuoteOutcome | null> {
    if (!restaurant || !delivery.addressLine1.trim() || !delivery.city.trim()) return null;
    setQuoteLoading(true);
    try {
      const outcome = await fetchUberQuoteFn({
        data: {
          restaurantId: restaurant.id,
          addressLine1: delivery.addressLine1.trim(),
          city: delivery.city.trim(),
        },
      });
      setQuote(outcome);
      return outcome;
    } finally {
      setQuoteLoading(false);
    }
  }

  async function checkout() {
    if (!restaurant) return;
    setSubmitting(true);
    setResult(null);
    try {
      let activeQuote = quote?.quote ?? undefined;
      // Re-quote when the quote expired between fetching and submitting.
      if (fulfillment === "delivery" && restaurant.deliveryMode !== "restaurant_courier") {
        if (!activeQuote || quoteExpired(activeQuote)) {
          const fresh = await checkQuote();
          activeQuote = fresh?.ok ? fresh.quote : undefined;
        }
      }
      const outcome = await createOrderFn({
        data: {
          restaurantId: restaurant.id,
          fulfillment,
          items: lines.map((l) => ({
            menuItemId: l.menuItemId,
            quantity: l.quantity,
            ...(l.notes ? { notes: l.notes } : {}),
          })),
          ...(fulfillment === "delivery"
            ? {
                delivery: {
                  contactName: delivery.contactName.trim(),
                  contactPhone: delivery.contactPhone.trim(),
                  addressLine1: delivery.addressLine1.trim(),
                  city: delivery.city.trim(),
                },
              }
            : {}),
          ...toOrderDiscountInputs(discount),
          ...(fulfillment === "delivery" && restaurant.deliveryMode !== "restaurant_courier" && activeQuote
            ? { deliveryQuote: activeQuote }
            : {}),
          ...(currentCustomerToken() ? { token: currentCustomerToken()! } : {}),
        },
      });
      setResult(outcome);
      if (outcome.ok) {
        updateLines([]);
        setCodeInput("");
        setDiscount({ source: "none" });
      }
    } finally {
      setSubmitting(false);
    }
  }

  async function payWithCard(orderId: string) {
    const token = currentCustomerToken();
    if (!token) return;
    setPaying(true);
    try {
      const outcome = await initializeOrderPaymentFn({ data: { orderId, token, method: "card" } });
      setPaymentResult(outcome);
    } finally {
      setPaying(false);
    }
  }

  async function startGroupOrder() {
    const token = currentCustomerToken();
    if (!restaurant) return;
    if (!token) {
      void navigate({ to: "/sign-in" });
      return;
    }
    setGroupOrderError(null);
    const outcome = await createGroupOrderDraftFn({
      data: {
        restaurantId: restaurant.id,
        token,
        displayName: currentCustomerName() || "Organiser",
      },
    });
    if (outcome.ok && outcome.orderId) {
      void navigate({ to: "/group/$orderId", params: { orderId: outcome.orderId } });
    } else {
      setGroupOrderError(outcome.message ?? outcome.code ?? "Could not start a group order.");
    }
  }

  if (!restaurant) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card>
          <h1 className="font-semibold text-stone-800">Restaurant not found</h1>
          <p className="mt-1 text-sm text-stone-500">This restaurant does not exist or is not live.</p>
        </Card>
      </main>
    );
  }

  const heroImage = restaurant.coverImageUrl ?? restaurant.logoUrl;
  const aiBadge = showAiBadge(data.aiDisclosure);
  const initials = avatarInitials(restaurant.name);
  const codeSelectionActive = discount.source === "code";
  const creditsSelectionActive = discount.source === "credits";

  return (
    <main className="mx-auto max-w-5xl px-4 pb-16">
      {/* HERO with review overlay + report */}
      <section className="relative overflow-hidden rounded-b-3xl bg-gradient-to-br from-[#0C453C] to-[#0a5a4b] text-white">
        {heroImage ? (
          <img src={heroImage} alt={restaurant.name} className="absolute inset-0 h-full w-full object-cover opacity-70" />
        ) : null}
        <div className="relative flex min-h-72 flex-col justify-end bg-gradient-to-t from-black/70 via-black/25 to-transparent p-6">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <h1 className="text-3xl font-bold">{restaurant.name}</h1>
              <p className="mt-1 text-sm text-white/85">
                {restaurant.cuisines.length > 0 ? restaurant.cuisines.join(" · ") : "Restaurant"}
                {restaurant.city ? ` — ${restaurant.city}` : ""}
              </p>
            </div>
            <div className="flex items-center gap-2">
              {hoursStatus ? (
                (() => {
                  const badge = openBadge(hoursStatus);
                  return (
                    <span
                      title={hoursStatus.reason}
                      className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                        badge.grey ? "bg-stone-300/90 text-stone-700" : "bg-[#B8E62E] text-[#0C453C]"
                      }`}
                    >
                      {badge.label}
                    </span>
                  );
                })()
              ) : null}
              {aiBadge ? (
                <span
                  title="This restaurant discloses AI-generated media"
                  className="rounded-full border border-[#B8E62E] px-2.5 py-1 text-xs font-bold text-[#B8E62E]"
                >
                  AI
                </span>
              ) : null}
              <ReportButton
                onClick={() =>
                  setReportTarget({
                    restaurantId: restaurant.id,
                    restaurantName: restaurant.name,
                    targetType: "profile_header",
                  })
                }
              />
            </div>
          </div>
          {/* Review quote overlay: serif quote when one exists (no reviews
              collection yet — aggregate only, see README deviation note). */}
          <blockquote className="mt-4 max-w-2xl font-serif text-lg italic leading-snug text-white/90">
            {restaurant.reviewCount > 0
              ? `${restaurant.reviewCount} diners rate this kitchen ${restaurant.averageRating.toFixed(1)} out of 5.`
              : "Be the first to review this kitchen."}
            <span className="mt-2 flex items-center gap-2 not-italic">
              <span className="flex h-8 w-8 items-center justify-center rounded-full bg-[#B8E62E] text-sm font-bold text-[#0C453C]">
                {initials}
              </span>
              <span className="text-sm font-medium text-amber-300">★ {restaurant.averageRating.toFixed(1)}</span>
              <span className="text-xs text-white/70">({restaurant.reviewCount} reviews)</span>
            </span>
          </blockquote>
        </div>
      </section>

      {/* Intro + CTAs */}
      <section className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <p className="max-w-2xl text-sm text-stone-600">{restaurant.description}</p>
        <div className="flex flex-wrap gap-2">
          {restaurant.deliveryEnabled ? (
            <button
              type="button"
              onClick={() => setFulfillment("delivery")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                fulfillment === "delivery" ? "bg-brand text-white" : "border border-stone-300 bg-white text-stone-700"
              }`}
            >
              Delivery
            </button>
          ) : null}
          {restaurant.collectionEnabled ? (
            <button
              type="button"
              onClick={() => setFulfillment("collection")}
              className={`rounded-lg px-4 py-2 text-sm font-semibold ${
                fulfillment === "collection" ? "bg-brand text-white" : "border border-stone-300 bg-white text-stone-700"
              }`}
            >
              Collection
            </button>
          ) : null}
          {restaurant.dineInEnabled ? (
            <span className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700">
              Dine-in
            </span>
          ) : null}
          {data.groupOrderEnabled ? (
            <button
              type="button"
              onClick={() => void startGroupOrder()}
              className="rounded-lg bg-[#B8E62E] px-4 py-2 text-sm font-semibold text-[#0C453C] hover:brightness-95"
            >
              Start a group order
            </button>
          ) : null}
          <ContactChip restaurantName={restaurant.name} city={restaurant.city} />
          {groupOrderError ? <p className="w-full text-sm text-red-600">{groupOrderError}</p> : null}
        </div>
      </section>

      <div className="mt-8 grid gap-6 lg:grid-cols-[1fr_360px]">
        <section className="flex flex-col gap-6">
          <h2 className="font-serif text-2xl font-bold text-stone-800">Menu</h2>
          {groups.map((group) => {
            const isOpen = openCategories.has(group.id) || openCategories.size === 0;
            return (
              <div key={group.id} className="rounded-xl border border-stone-200 bg-white shadow-sm">
                <button
                  type="button"
                  onClick={() =>
                    setOpenCategories((prev) => {
                      const next = new Set(prev);
                      if (next.has(group.id)) next.delete(group.id);
                      else next.add(group.id);
                      return next;
                    })
                  }
                  className="flex w-full items-center justify-between px-4 py-3 text-left"
                >
                  <span className="text-lg font-semibold text-stone-800">{group.name}</span>
                  <span className="text-sm text-stone-400">{isOpen ? "Hide" : `Show (${group.items.length})`}</span>
                </button>
                {isOpen ? (
                  <div className="flex flex-col gap-2 px-4 pb-4">
                    {group.items.map((item) => (
                      <div key={item.id} className="flex items-start justify-between gap-4 border-t border-stone-100 py-3 first:border-t-0">
                        <div className="flex min-w-0 items-start gap-3">
                          {item.imageUrls[0] ? (
                            <button type="button" onClick={() => openLightbox(item)} className="shrink-0">
                              <img src={item.imageUrls[0]!} alt={item.name} className="h-16 w-16 rounded-lg object-cover" loading="lazy" />
                            </button>
                          ) : null}
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <button
                                type="button"
                                onClick={() => openLightbox(item)}
                                className="font-medium text-stone-800 hover:text-brand"
                              >
                                {item.name}
                              </button>
                              {item.isFeatured ? (
                                <span className="rounded-full bg-brand-soft px-2 py-0.5 text-xs font-medium text-brand">
                                  Featured
                                </span>
                              ) : null}
                            </div>
                            {item.description ? (
                              <p className="mt-0.5 text-sm text-stone-500">{item.description}</p>
                            ) : null}
                            {item.dietaryTags.length > 0 ? (
                              <p className="mt-1 text-xs text-stone-400">{item.dietaryTags.join(", ")}</p>
                            ) : null}
                            <AllergenChips allergens={item.allergens} confirmedNone={item.allergenConfirmedNone} />
                          </div>
                        </div>
                        <div className="flex shrink-0 items-center gap-3">
                          <Money cents={item.priceCents} className="text-stone-800" />
                          <button
                            type="button"
                            disabled={currentlyClosed}
                            title={currentlyClosed ? "Currently closed" : undefined}
                            onClick={() =>
                              updateLines(
                                addOrIncrementLine(lines, {
                                  menuItemId: item.id,
                                  name: item.name,
                                  priceCents: item.priceCents,
                                }),
                              )
                            }
                            className="rounded-lg bg-brand px-3 py-1.5 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-40"
                          >
                            Add
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                ) : null}
              </div>
            );
          })}
          {groups.length === 0 ? (
            <Card>
              <p className="text-sm text-stone-500">The menu is not published yet.</p>
            </Card>
          ) : null}

          {/* Trading hours — live operational rows + special-day overrides
              (iteration-4 Gap 4). Rendered identically on SSR and client. */}
          {data.hours ? (
            <div className="rounded-xl border border-stone-200 bg-white shadow-sm">
              <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
                <h2 className="text-lg font-semibold text-stone-800">Hours</h2>
                {(() => {
                  const badge = openBadge(hoursStatus!);
                  return (
                    <span
                      title={data.hours.openReason}
                      className={`rounded-full px-3 py-1 text-xs font-semibold ${
                        badge.grey ? "bg-stone-200 text-stone-600" : "bg-[#B8E62E] text-[#0C453C]"
                      }`}
                    >
                      {badge.label}
                    </span>
                  );
                })()}
              </div>
              {(() => {
                const rows = hoursRows(data.hours.days, data.hours.specialDays);
                return (
                  <div className="px-4 pb-4">
                    <ul className="flex flex-col divide-y divide-stone-100 text-sm">
                      {rows.regular.map((row) => (
                        <li key={row.day} className="flex items-center justify-between py-1.5">
                          <span className="text-stone-700">{row.day}</span>
                          <span className={row.closed ? "text-stone-400" : "text-stone-600"}>{row.window}</span>
                        </li>
                      ))}
                    </ul>
                    {rows.special.length > 0 ? (
                      <div className="mt-3">
                        <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Special hours</p>
                        <ul className="mt-1 flex flex-col divide-y divide-stone-100 text-sm">
                          {rows.special.map((row) => (
                            <li key={`${row.day}-${row.window}`} className="flex items-center justify-between py-1.5">
                              <span className="text-stone-700">{row.day}</span>
                              <span className={row.closed ? "text-stone-500" : "text-stone-600"}>{row.window}</span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    ) : null}
                  </div>
                );
              })()}
            </div>
          ) : null}

          {/* Gallery from media_assets — moderation-filtered server-side
              (hidden/removed excluded, reported stays visible). */}
          {data.gallery.length > 0 ? (
            <div className="rounded-xl border border-stone-200 bg-white shadow-sm">
              <h2 className="px-4 py-3 text-lg font-semibold text-stone-800">Gallery</h2>
              <div className="flex gap-2 overflow-x-auto px-4 pb-4">
                {data.gallery.map((image) => (
                  <button
                    key={image.id}
                    type="button"
                    onClick={() => setGalleryLightbox(image)}
                    className="shrink-0"
                    aria-label={`Open image: ${image.altText}`}
                  >
                    <img
                      src={image.url}
                      alt={image.altText}
                      className="h-32 w-48 rounded-lg object-cover"
                      loading="lazy"
                    />
                  </button>
                ))}
              </div>
            </div>
          ) : null}

          {/* Reviews (iteration-4 Gap 2) — published reviews for this
              restaurant; the aggregate in the hero is the real
              restaurants.average_rating the review service maintains. */}
          <div className="rounded-xl border border-stone-200 bg-white shadow-sm">
            <h2 className="px-4 py-3 text-lg font-semibold text-stone-800">Reviews</h2>
            {data.reviews.length === 0 ? (
              <p className="px-4 pb-4 text-sm text-stone-500">
                No published reviews yet — completed orders can rate this kitchen from “My orders”.
              </p>
            ) : (
              <ul className="flex flex-col divide-y divide-stone-100 px-4 pb-4">
                {data.reviews.map((review) => (
                  <li key={review.id} className="flex flex-col gap-1 py-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-amber-600">
                        {"★".repeat(review.rating)}
                        <span className="text-stone-300">{"★".repeat(5 - review.rating)}</span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="text-xs text-stone-400">
                          {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ""}
                        </span>
                        <ReportButton
                          label="Report"
                          onClick={() =>
                            setReportTarget({
                              restaurantId: restaurant.id,
                              restaurantName: restaurant.name,
                              targetType: "review",
                              reviewId: review.id,
                            })
                          }
                        />
                      </span>
                    </div>
                    {review.text ? <p className="text-sm text-stone-600">{review.text}</p> : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <aside className="flex flex-col gap-4">
          <Card>
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-stone-800">Your cart</h2>
              <span className="text-sm text-stone-500">{cartItemCount(lines)} items</span>
            </div>
            {lines.length === 0 ? (
              <p className="mt-3 text-sm text-stone-500">Add items from the menu to start an order.</p>
            ) : (
              <div className="mt-3 flex flex-col gap-2">
                {lines.map((line) => (
                  <div key={line.menuItemId} className="flex items-center justify-between gap-2 text-sm">
                    <div className="min-w-0">
                      <div className="truncate font-medium text-stone-700">{line.name}</div>
                      <div className="text-xs text-stone-400">
                        <Money cents={line.priceCents} /> each
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <button
                        type="button"
                        aria-label={`Decrease ${line.name}`}
                        onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity - 1))}
                        className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-50"
                      >
                        −
                      </button>
                      <span className="w-6 text-center">{line.quantity}</span>
                      <button
                        type="button"
                        aria-label={`Increase ${line.name}`}
                        onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity + 1))}
                        className="rounded border border-stone-300 px-2 py-0.5 hover:bg-stone-50"
                      >
                        +
                      </button>
                      <Money cents={line.priceCents * line.quantity} className="w-20 text-right" />
                      <button
                        type="button"
                        aria-label={`Remove ${line.name}`}
                        onClick={() => updateLines(removeLine(lines, line.menuItemId))}
                        className="ml-1 text-stone-400 hover:text-red-600"
                      >
                        ×
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <div className="mt-4 border-t border-stone-200 pt-3">
              {/* Display-only subtotal of menu prices; fees are never computed here. */}
              <FeeLine label="Food subtotal (display only)" cents={subtotal} muted />
              <p className="mt-2 text-xs text-stone-500">{FEE_NOTE}</p>
              {fulfillment === "delivery" && quote?.ok && quote.quote ? (
                <>
                  <FeeLine label="Delivery (Uber Direct quote)" cents={quote.quote.fee_cents} muted />
                  <p className="text-xs text-stone-400">
                    ETA ~{quote.quote.eta_minutes} min · quote held {quoteMinutesLeft(quote.quote)} min
                  </p>
                </>
              ) : null}
              {fulfillment === "delivery" && quote && !quote.ok ? (
                <p className="mt-1 text-xs text-red-600">{quote.message ?? "Delivery unavailable — try collection."}</p>
              ) : null}
            </div>

            {isDeliveryRoute && restaurant.collectionEnabled ? (
              <div className="mt-4">
                <div className="flex rounded-lg border border-stone-300 p-1 text-sm">
                  {(["delivery", "collection"] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() => setFulfillment(mode)}
                      className={`flex-1 rounded-md px-3 py-1.5 capitalize transition ${
                        fulfillment === mode ? "bg-brand text-white" : "text-stone-600 hover:bg-stone-100"
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            {fulfillment === "delivery" ? (
              <div className="mt-4 flex flex-col gap-3">
                <Field label="Contact name">
                  <Input
                    value={delivery.contactName}
                    onChange={(e) => setDelivery({ ...delivery, contactName: e.target.value })}
                  />
                </Field>
                <Field label="Contact phone">
                  <Input
                    value={delivery.contactPhone}
                    onChange={(e) => setDelivery({ ...delivery, contactPhone: e.target.value })}
                  />
                </Field>
                <Field label="Address line 1">
                  <Input
                    value={delivery.addressLine1}
                    onChange={(e) => {
                      setDelivery({ ...delivery, addressLine1: e.target.value });
                      setQuote(null);
                    }}
                    onBlur={() => void checkQuote()}
                  />
                </Field>
                <Field label="City">
                  <Input
                    value={delivery.city}
                    onChange={(e) => {
                      setDelivery({ ...delivery, city: e.target.value });
                      setQuote(null);
                    }}
                    onBlur={() => void checkQuote()}
                  />
                </Field>
                <button
                  type="button"
                  onClick={() => void checkQuote()}
                  disabled={quoteLoading || !delivery.addressLine1.trim() || !delivery.city.trim()}
                  className="rounded-lg border border-brand px-3 py-1.5 text-sm font-medium text-brand hover:bg-brand-soft disabled:opacity-50"
                >
                  {quoteLoading ? "Getting quote…" : quote?.ok ? "Refresh delivery quote" : "Check delivery availability"}
                </button>
              </div>
            ) : null}

            {/* ONE-DISCOUNT RULE: a code OR credits — never both. */}
            <div className="mt-4">
              <Field label="Discount code (restaurant promotion or voucher)">
                <Input
                  value={codeInput}
                  onChange={(e) => {
                    setCodeInput(e.target.value);
                    const next = applyDiscountSelection(discount, { source: "code", code: e.target.value });
                    setDiscount(next);
                  }}
                  placeholder="One discount per order"
                  disabled={creditsSelectionActive}
                />
              </Field>
              {data.promotions.length > 0 ? (
                <div className="mt-2 flex flex-wrap gap-2">
                  {data.promotions.slice(0, 4).map((p) => (
                    <button
                      key={p.code}
                      type="button"
                      disabled={creditsSelectionActive}
                      onClick={() => {
                        setCodeInput(p.code);
                        setDiscount(applyDiscountSelection(discount, { source: "code", code: p.code }));
                      }}
                      className="rounded-full border border-[#B8E62E] px-3 py-1 text-xs font-medium text-[#0C453C] hover:bg-[#B8E62E]/20 disabled:opacity-40"
                    >
                      {p.code} — {p.label}
                    </button>
                  ))}
                </div>
              ) : null}
              {currentCustomerToken() ? (
                <label className="mt-3 flex items-center gap-2 text-sm text-stone-700">
                  <input
                    type="checkbox"
                    checked={creditsSelectionActive}
                    disabled={creditsBalance === null || creditsBalance <= 0 || codeSelectionActive}
                    onChange={(e) => {
                      const next = e.target.checked
                        ? applyDiscountSelection(discount, { source: "credits", creditsAppliedCents: creditsBalance ?? 0 })
                        : applyDiscountSelection(discount, { source: "none" });
                      setDiscount(next);
                    }}
                  />
                  Use Munch Credits
                  {creditsBalance !== null ? (
                    <span className="text-stone-500">
                      ({formatZar(creditsBalance)}
                      {creditsExpiry ? `, next batch expires ${new Date(creditsExpiry).toLocaleDateString()}` : ""})
                    </span>
                  ) : (
                    <span className="text-stone-400">(loading balance…)</span>
                  )}
                </label>
              ) : null}
              {codeSelectionActive && creditsSelectionActive ? (
                <p className="mt-1 text-xs text-red-600">Only one discount per order — pick the code or credits.</p>
              ) : null}
            </div>

            <button
              type="button"
              onClick={() => void checkout()}
              disabled={!canCheckout}
              className="mt-4 w-full rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
            >
              {submitting ? "Placing order…" : "Checkout"}
            </button>
            {!deliveryReady ? (
              <p className="mt-2 text-xs text-red-600">Complete the delivery address to check out.</p>
            ) : currentlyClosed ? (
              <p className="mt-2 text-xs text-stone-600">
                Currently closed — ordering opens during trading hours (see the hours below the menu).
              </p>
            ) : fulfillment === "delivery" && !quote?.ok ? (
              <p className="mt-2 text-xs text-stone-500">
                Get a delivery quote first — if delivery is unavailable, switch to collection.
              </p>
            ) : null}
            <p className="mt-2 text-xs text-stone-400">
              Items are priced server-side at checkout; you only submit item ids and quantities.
            </p>
          </Card>

          {result ? (
            <CheckoutResult
              result={result}
              paying={paying}
              onPay={() => {
                if (result.ok && result.orderId) void payWithCard(result.orderId);
              }}
            />
          ) : null}
          {paymentResult ? <PaymentResultCard result={paymentResult} /> : null}
        </aside>
      </div>

      {/* Image lightbox (menu item detail) */}
      {lightboxItem ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={lightboxItem.name}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold text-stone-800">{lightboxItem.name}</h3>
              <div className="flex items-center gap-2">
                {aiBadge && lightboxItem.imageUrls.length > 0 ? (
                  <span title="AI-generated media" className="rounded-full border border-[#B8E62E] px-2 py-0.5 text-xs font-bold text-[#0C453C]">
                    AI
                  </span>
                ) : null}
                <button
                  type="button"
                  aria-label={`Save ${lightboxItem.name} to favourites`}
                  onClick={() => {
                    const nowFav = toggleMealFavourite(window.localStorage, {
                      kind: "meal",
                      id: lightboxItem.id,
                      restaurantId: restaurant.id,
                      restaurantSlug: restaurant.slug,
                      restaurantName: restaurant.name,
                      name: lightboxItem.name,
                      priceCents: lightboxItem.priceCents,
                    });
                    setMealFavourited(nowFav);
                  }}
                  className="text-xl leading-none text-stone-500 hover:text-red-500"
                >
                  {mealFavourited ? "♥" : "♡"}
                </button>
                <ReportButton
                  onClick={() =>
                    setReportTarget({
                      restaurantId: restaurant.id,
                      restaurantName: restaurant.name,
                      targetType: "menu_item",
                      menuItemId: lightboxItem.id,
                    })
                  }
                />
                <button type="button" onClick={() => setLightboxItem(null)} className="text-stone-400 hover:text-stone-600">
                  Close
                </button>
              </div>
            </div>
            {lightboxItem.imageUrls[0] ? (
              <img src={lightboxItem.imageUrls[0]!} alt={lightboxItem.name} className="mt-3 max-h-96 w-full rounded-xl object-cover" />
            ) : (
              <p className="mt-3 text-sm text-stone-500">No photo for this dish yet.</p>
            )}
            <p className="mt-3 text-sm text-stone-600">{lightboxItem.description}</p>
            <AllergenChips allergens={lightboxItem.allergens} confirmedNone={lightboxItem.allergenConfirmedNone} />
            <div className="mt-3 flex items-center justify-between">
              <Money cents={lightboxItem.priceCents} className="text-lg font-semibold" />
              <button
                type="button"
                disabled={currentlyClosed}
                title={currentlyClosed ? "Currently closed" : undefined}
                onClick={() => {
                  updateLines(
                    addOrIncrementLine(lines, {
                      menuItemId: lightboxItem.id,
                      name: lightboxItem.name,
                      priceCents: lightboxItem.priceCents,
                    }),
                  );
                  setLightboxItem(null);
                }}
                className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-40"
              >
                Add to cart
              </button>
            </div>
          </div>
        </div>
      ) : null}

      {/* Gallery image lightbox — reports here target the media asset
          (content_reports.target_type = "image_lightbox" + media_asset). */}
      {galleryLightbox ? (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={galleryLightbox.altText}
        >
          <div className="w-full max-w-lg rounded-2xl bg-white p-4">
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-lg font-semibold text-stone-800">{galleryLightbox.altText || "Gallery image"}</h3>
              <div className="flex items-center gap-2">
                {galleryLightbox.isAiGenerated ? (
                  <span title="AI-generated media" className="rounded-full border border-[#B8E62E] px-2 py-0.5 text-xs font-bold text-[#0C453C]">
                    AI
                  </span>
                ) : null}
                <ReportButton
                  onClick={() =>
                    setReportTarget({
                      restaurantId: restaurant.id,
                      restaurantName: restaurant.name,
                      targetType: "image_lightbox",
                      mediaAssetId: galleryLightbox.id,
                    })
                  }
                />
                <button type="button" onClick={() => setGalleryLightbox(null)} className="text-stone-400 hover:text-stone-600">
                  Close
                </button>
              </div>
            </div>
            <img
              src={galleryLightbox.url}
              alt={galleryLightbox.altText}
              className="mt-3 max-h-96 w-full rounded-xl object-cover"
            />
          </div>
        </div>
      ) : null}

      {reportTarget ? (
        <ReportDialog
          target={reportTarget}
          open={true}
          onClose={() => setReportTarget(null)}
        />
      ) : null}
    </main>
  );
}

/**
 * Allergen chips (iteration-4 Gap 3): one chip per disclosed allergen, a
 * single "No allergens" chip when the restaurant confirmed none, and nothing
 * at all when the item is undisclosed (no claim is made).
 */
function AllergenChips({ allergens, confirmedNone }: { allergens: string[]; confirmedNone: boolean }) {
  const display = allergenDisplay({ allergens, allergenConfirmedNone: confirmedNone });
  if (display.kind === "undisclosed") return null;
  return (
    <div className="mt-1 flex flex-wrap gap-1">
      {display.kind === "none" ? (
        <span className="rounded-full bg-stone-100 px-2 py-0.5 text-xs font-medium text-stone-500">No allergens</span>
      ) : (
        display.labels.map((label) => (
          <span
            key={label}
            title={`Contains ${label.toLowerCase()}`}
            className="rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800"
          >
            {label}
          </span>
        ))
      )}
    </div>
  );
}

/**
 * Contact CTA — thin, honest: the public DTO carries no phone/email, so the
 * chip reveals the details the platform actually has.
 */
function ContactChip({ restaurantName, city }: { restaurantName: string; city: string }) {
  const [open, setOpen] = useState(false);
  return (
    <span className="relative">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-semibold text-stone-700"
      >
        Contact
      </button>
      {open ? (
        <span className="absolute right-0 z-20 mt-2 block w-64 rounded-xl border border-stone-200 bg-white p-3 text-sm text-stone-600 shadow-lg">
          {restaurantName}
          {city ? ` (${city})` : ""} manages its own contact details. This launch ships without a
          public phone/email endpoint — use the order chat after checkout.
        </span>
      ) : null}
    </span>
  );
}

function avatarInitials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]!.toUpperCase())
    .join("");
}

function currentCustomerName(): string {
  try {
    const record = getPb().authStore.record;
    return String(record?.name ?? "Organiser");
  } catch {
    return "Organiser";
  }
}

function CheckoutResult({
  result,
  paying,
  onPay,
}: {
  result: CreateOrderOutcome;
  paying: boolean;
  onPay: () => void;
}) {
  if (!result.ok) {
    return (
      <Card className="border-red-200">
        <h3 className="font-semibold text-red-700">Order could not be placed</h3>
        <p className="mt-1 text-sm text-stone-600">{result.message ?? result.code}</p>
        {result.fieldErrors ? (
          <ul className="mt-2 list-disc pl-5 text-xs text-red-600">
            {Object.entries(result.fieldErrors).map(([field, message]) => (
              <li key={field}>
                {field}: {message}
              </li>
            ))}
          </ul>
        ) : null}
      </Card>
    );
  }

  return (
    <Card className="border-green-200">
      {result.mockPayment ? (
        <>
          <h3 className="font-semibold text-green-700">Mock payment: order created</h3>
          <p className="mt-1 text-sm text-stone-600">
            Paystack is in mock mode — no live charge was made. Your order reference:
          </p>
        </>
      ) : (
        <>
          <h3 className="font-semibold text-stone-800">Order created — payment required</h3>
        </>
      )}
      <p className="mt-1 font-mono text-lg font-bold text-brand">{result.orderReference}</p>
      {/* Gap 1: what the server actually applied — kind badge + saving. */}
      {result.appliedDiscount ? (
        <p className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-bold ${
              result.appliedDiscount.kind === "voucher"
                ? "bg-indigo-100 text-indigo-800"
                : "bg-[#B8E62E]/30 text-[#0C453C]"
            }`}
          >
            {result.appliedDiscount.kind === "voucher" ? "Voucher" : "Promotion"}
          </span>
          <span className="font-mono font-semibold text-stone-700">{result.appliedDiscount.code}</span>
          <span className="text-green-700">
            saved {formatZar(result.appliedDiscount.totalDiscountCents)}
          </span>
        </p>
      ) : null}
      {result.collectionReference ? (
        <p className="mt-2 text-sm text-stone-600">
          Show this collection reference at the counter:{" "}
          <span className="font-mono font-semibold">{result.collectionReference}</span>
        </p>
      ) : null}
      {result.mockPayment ? (
        currentCustomerToken() ? (
          <button
            type="button"
            onClick={onPay}
            disabled={paying}
            className="mt-3 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
          >
            {paying ? "Charging (mock)…" : "Pay now — card via Paystack (mock)"}
          </button>
        ) : (
          <p className="mt-3 rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-600">
            Sign in to pay — guest orders are charged after sign-in (card via Paystack).
          </p>
        )
      ) : (
        <p className="mt-2 text-xs text-stone-500">{result.payRedirectNote}</p>
      )}

      <div className="mt-4 border-t border-stone-200 pt-3">
        <h4 className="mb-1 text-sm font-semibold text-stone-700">Server-computed totals</h4>
        {result.totals ? (
          <>
            <FeeLine label="Food subtotal" cents={result.totals.foodSubtotalPreDiscountCents} />
            {result.totals.discountTotalCents > 0 ? (
              <FeeLine label="Discount" cents={-result.totals.discountTotalCents} />
            ) : null}
            <FeeLine label="Delivery" cents={result.totals.deliveryCents} />
            <FeeLine label="Low-order fee" cents={result.totals.lowOrderFeeCents} />
            <FeeLine label="Coordination fees" cents={result.totals.coordinationFeeTotalCents} />
            {result.totals.deliveryProcessingFeeCents > 0 && result.passThrough ? (
              <>
                <FeeLine label={result.passThrough.checkoutLineLabel} cents={result.totals.deliveryProcessingFeeCents} />
                <p className="mt-1 text-xs text-stone-500">{result.passThrough.disclosureText}</p>
              </>
            ) : null}
            {result.totals.creditsAppliedCents > 0 ? (
              <FeeLine label="Munch Credits applied" cents={-result.totals.creditsAppliedCents} />
            ) : null}
            <div className="mt-2 flex items-center justify-between border-t border-stone-200 pt-2 font-semibold">
              <span>Total</span>
              <Money cents={result.totals.orderTotalCents} className="text-brand" />
            </div>
            {result.paystackSplit ? (
              <p className="mt-2 text-xs text-stone-400">
                Paystack split — restaurant {formatZar(result.paystackSplit.subaccountAmountCents)}, platform{" "}
                {formatZar(result.paystackSplit.mainAccountAmountCents)}, processing{" "}
                {formatZar(result.paystackSplit.chargeCents)}.
              </p>
            ) : null}
          </>
        ) : null}
      </div>
    </Card>
  );
}

function PaymentResultCard({
  result,
}: {
  result: { ok: boolean; mock?: boolean; message?: string; authorizationUrl?: string | null };
}) {
  if (!result.ok) {
    return (
      <Card className="border-red-200">
        <h3 className="font-semibold text-red-700">Payment failed</h3>
        <p className="mt-1 text-sm text-stone-600">{result.message ?? "Could not initialize the charge."}</p>
      </Card>
    );
  }
  if (result.mock) {
    return (
      <Card className="border-green-200">
        <h3 className="font-semibold text-green-700">Paid (Paystack mock)</h3>
        <p className="mt-1 text-sm text-stone-600">
          The mock charge.success webhook ran through the same pipeline as production — the order is marked paid.
        </p>
      </Card>
    );
  }
  return (
    <Card className="border-stone-200">
      <h3 className="font-semibold text-stone-800">Redirecting to Paystack…</h3>
      {result.authorizationUrl ? (
        <a href={result.authorizationUrl} className="mt-1 block break-all text-sm text-brand underline">
          {result.authorizationUrl}
        </a>
      ) : null}
    </Card>
  );
}
