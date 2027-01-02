/**
 * Restaurant page (iteration 6 §A) — renders the restaurant's SELECTED
 * layout preset end-to-end. All ordering/cart/checkout state lives here and
 * flows into the preset components through the shared PresetContext
 * (components/presets.tsx); the presets render the semantic sections, this
 * file owns the interactive surface: cart + checkout panel, item/gallery
 * lightboxes (both with report), report dialog, favourites hearts, saved-
 * address prefill, and the cart-restored toast.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { useNavigate, useSearch } from "@tanstack/react-router";
import { Card, FeeLine, Field, Input, Money, formatZar } from "@numo/ui";
import type { PublicRestaurantDto } from "@numo/types";
import { createOrderFn, type CreateOrderOutcome } from "../server/create-order";
import type {
  PublicGalleryImage,
  PublicMenuItemWithAllergens,
  PublicRestaurantPageData,
} from "../server/public-restaurant";
import { fetchUberQuoteFn, type UberQuoteOutcome } from "../server/uber-quote";
import { initializeOrderPaymentFn } from "../server/payment";
import { createGroupOrderDraftFn } from "../server/group-orders";
import { PB_COLLECTIONS } from "@numo/types";
import {
  addOrIncrementLine,
  totalCartItemCount,
  cartItemCount,
  cartRestoreNotice,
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
import { hoursRows, openBadge, orderingDisabled, type HoursStatusLike } from "../lib/hours";
import { showAiBadge } from "../lib/ai-badge";
import { quoteExpired, quoteMinutesLeft } from "../lib/quote-expiry";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { toggleMealFavourite } from "../lib/favourites";
import {
  fetchSavedAddresses,
  addressToDeliveryDetails,
  type CustomerAddress,
} from "../lib/addresses";
import { specialTodayMessage, type LayoutPreset } from "../lib/preset-contract";
import {
  ItemDetailLightbox,
  GalleryLightbox,
  PresetRestaurantRenderer,
  SpecialTodayBanner,
  type MenuCategoryGroup,
  type PresetContext,
} from "../components/presets";
import { ReportButton, ReportDialog, type ReportTarget } from "../components/report-dialog";
import { CartDrawer } from "../components/cart-drawer";
import { CartToast } from "../components/add-to-cart";
import { ReviewGate } from "../components/review-gate";

export interface RestaurantLoaderData extends PublicRestaurantPageData {}

export function RestaurantPage({ data }: { data: RestaurantLoaderData }) {
  const navigate = useNavigate();
  const restaurant: PublicRestaurantDto | null = data.restaurant;
  const [lines, setLines] = useState<CartLine[]>([]);
  const [cartLoaded, setCartLoaded] = useState(false);
  const [cartRestoredToast, setCartRestoredToast] = useState<string | null>(null);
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
  const [savedAddresses, setSavedAddresses] = useState<CustomerAddress[]>([]);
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
  // Meal hearts for the preset menu lists (localStorage-backed; SSR-safe).
  const [favouritedItemIds, setFavouritedItemIds] = useState<ReadonlySet<string>>(new Set());
  // Multi-restaurant cart (iteration-12 §4): the header badge counts items
  // across ALL restaurant carts; the drawer checks out one at a time.
  const [cartDrawerOpen, setCartDrawerOpen] = useState(false);
  const [globalCartCount, setGlobalCartCount] = useState(0);
  const [cartPulse, setCartPulse] = useState(false);
  const [addedToast, setAddedToast] = useState<string | null>(null);

  const isDeliveryRoute = Boolean(restaurant && restaurant.deliveryEnabled);

  // Cart state lives in this component and mirrors sessionStorage keyed per
  // restaurant (ported from the source pattern — no global store). Iteration
  // 6 §B8: the cart already survives reloads; on mount a "cart restored"
  // toast announces it.
  useEffect(() => {
    if (!restaurant) return;
    const restored = loadCart(window.localStorage, restaurant.id);
    setLines(restored);
    setCartLoaded(true);
    setCartRestoredToast(cartRestoreNotice(restored));
    setDelivery((d) => ({ ...d, city: restaurant.city || d.city }));
  }, [restaurant?.id]);

  // ?checkout=1 — the cart drawer routed here to check THIS restaurant out.
  useEffect(() => {
    if (!restaurant || !cartLoaded) return;
    if (useCheckoutParam()) {
      setTimeout(() => {
        document.getElementById("order-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
      }, 400);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [restaurant?.id, cartLoaded]);

  const cartToast = cartRestoredToast;
  useEffect(() => {
    if (!cartToast) return;
    const t = setTimeout(() => setCartRestoredToast(null), 6000);
    return () => clearTimeout(t);
  }, [cartToast]);

  // Meal hearts — refresh the set from localStorage when the page mounts.
  useEffect(() => {
    if (!restaurant) return;
    try {
      const raw = window.localStorage.getItem("numo-favourites");
      const parsed: unknown = raw ? JSON.parse(raw) : [];
      const ids = new Set<string>(
        Array.isArray(parsed)
          ? parsed
              .filter(
                (e): e is { kind?: string; id?: string } =>
                  Boolean(e) && typeof e === "object" && (e as { kind?: string }).kind === "meal",
              )
              .map((e) => String(e.id))
          : [],
      );
      setFavouritedItemIds(ids);
    } catch {
      setFavouritedItemIds(new Set());
    }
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

  // Saved addresses for the delivery-details prefill (iteration 6 §B6).
  useEffect(() => {
    if (!currentCustomerToken()) return;
    void fetchSavedAddresses().then(setSavedAddresses);
  }, [currentCustomerToken()]);

  const updateLines = useCallback(
    (next: CartLine[]) => {
      setLines(next);
      if (cartLoaded && restaurant) saveCart(window.localStorage, restaurant.id, next);
    },
    [cartLoaded, restaurant?.id],
  );

  // Global badge + pulse (any cart change, this restaurant or others).
  useEffect(() => {
    const next = totalCartItemCount(window.localStorage);
    setGlobalCartCount((prev) => {
      if (next > prev) {
        setCartPulse(true);
        setTimeout(() => setCartPulse(false), 400);
      }
      return next;
    });
  }, [lines, cartDrawerOpen]);

  /** Reads ?checkout=1 from the current URL (drawer hand-off). */
function useCheckoutParam(): boolean {
  return typeof window !== "undefined" && new URLSearchParams(window.location.search).get("checkout") === "1";
}

function notifyAdded(itemName: string) {
    setAddedToast(`Added to cart — ${itemName}`);
    setTimeout(() => setAddedToast(null), 1800);
  }

  const groups: MenuCategoryGroup[] = useMemo(() => {
    if (!restaurant) return [];
    return data.categories
      .map((category) => ({
        id: category.id,
        name: category.name,
        items: data.items.filter((i) => i.categoryId === category.id),
      }))
      .filter((g) => g.items.length > 0);
  }, [data.categories, data.items, restaurant?.id]);

  const subtotal = foodSubtotalCents(lines);
  /** Opens the item lightbox and seeds the meal-favourite heart state. */
  function openLightbox(item: PublicMenuItemWithAllergens) {
    setLightboxItem(item);
    setMealFavourited(favouritedItemIds.has(item.id));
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
      void navigate({ to: "/sign-in", search: { returnTo: window.location.pathname } });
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
    // Deep links with unknown slugs never reach here (the route renders the
    // friendly 404 first) — this is a defensive fallback.
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card>
          <h1 className="font-semibold text-ink">Restaurant not found</h1>
          <p className="mt-1 text-sm text-ink-soft">This restaurant does not exist or is not live.</p>
        </Card>
      </main>
    );
  }

  const aiBadge = showAiBadge(data.aiDisclosure);
  const preset = data.profile.layoutPreset as LayoutPreset;
  const specialToday = specialTodayMessage(data.hours?.specialToday ?? null);

  const ctx: PresetContext = {
    data,
    restaurant,
    groups,
    closed: currentlyClosed,
    cartCount: globalCartCount,
    openCart: () => setCartDrawerOpen(true),
    quantityFor: (menuItemId: string) =>
      lines.filter((l) => l.menuItemId === menuItemId).reduce((s, l) => s + l.quantity, 0),
    reviewGate: <ReviewGate restaurantId={restaurant.id} restaurantName={restaurant.name} />,
    hoursStatus,
    aiBadge,
    favouritedItemIds,
    addItem: (item) => {
      updateLines(
        addOrIncrementLine(lines, {
          menuItemId: item.id,
          name: item.name,
          priceCents: item.priceCents,
        }),
      );
      notifyAdded(item.name);
    },
    openItem: openLightbox,
    openGalleryImage: (image) => setGalleryLightbox(image),
    toggleItemFavourite: (item) => {
      const nowFav = toggleMealFavourite(window.localStorage, {
        kind: "meal",
        id: item.id,
        restaurantId: restaurant.id,
        restaurantSlug: restaurant.slug,
        restaurantName: restaurant.name,
        name: item.name,
        priceCents: item.priceCents,
      });
      setFavouritedItemIds((prev) => {
        const next = new Set(prev);
        if (nowFav) next.add(item.id);
        else next.delete(item.id);
        return next;
      });
      if (lightboxItem?.id === item.id) setMealFavourited(nowFav);
    },
    reportProfile: () =>
      setReportTarget({ restaurantId: restaurant.id, restaurantName: restaurant.name, targetType: "profile_header" }),
    reportMenuItem: (menuItemId) =>
      setReportTarget({ restaurantId: restaurant.id, restaurantName: restaurant.name, targetType: "menu_item", menuItemId }),
    reportReview: (reviewId) =>
      setReportTarget({ restaurantId: restaurant.id, restaurantName: restaurant.name, targetType: "review", reviewId }),
    reportMedia: (mediaAssetId) =>
      setReportTarget({ restaurantId: restaurant.id, restaurantName: restaurant.name, targetType: "image_lightbox", mediaAssetId }),
    startGroupOrder: () => void startGroupOrder(),
    chooseFulfillment: (mode) => {
      setFulfillment(mode);
      setQuote(null);
      document.getElementById("order-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
    },
    activeFulfillment: fulfillment,
  };

  // The shared checkout/order panel — the presets place it after their
  // sections; pricing stays display-only with server-computed totals at
  // checkout.
  const orderPanel = (
    <div id="order-panel" className="grid gap-6 lg:grid-cols-[1fr_360px]">
      <div className="flex flex-col gap-4">
        <Card>
          <h2 className="font-serif text-xl font-bold text-ink">Your order</h2>
          <SpecialTodayBanner message={specialToday} />
          {currentlyClosed ? (
            <p className="mt-2 rounded-lg bg-line px-3 py-2 text-sm font-medium text-ink-deep" data-closed-panel={true}>
              Closed right now — ordering is disabled until the kitchen reopens{data.hours ? ` (hours below)` : ""}.
            </p>
          ) : null}
          <div className="mt-3 flex items-center justify-between">
            <span className="text-sm text-ink-soft">{cartItemCount(lines)} items</span>
            {cartRestoredToast ? (
              <span role="status" data-cart-restored={cartRestoredToast} className="rounded-full bg-brand-soft px-3 py-1 text-xs font-medium text-brand">
                {cartRestoredToast}
              </span>
            ) : null}
          </div>
          {lines.length === 0 ? (
            <p className="mt-2 text-sm text-ink-soft">Add items from the menu to start an order.</p>
          ) : (
            <div className="mt-3 flex flex-col gap-2">
              {lines.map((line) => (
                <div key={line.menuItemId} className="flex items-center justify-between gap-2 text-sm">
                  <div className="min-w-0">
                    <div className="truncate font-medium text-ink-deep">{line.name}</div>
                    <div className="text-xs text-ink-mute">
                      <Money cents={line.priceCents} /> each
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      aria-label={`Decrease ${line.name}`}
                      onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity - 1))}
                      className="rounded border border-line-strong px-2 py-0.5 hover:bg-wash"
                    >
                      −
                    </button>
                    <span className="w-6 text-center">{line.quantity}</span>
                    <button
                      type="button"
                      aria-label={`Increase ${line.name}`}
                      onClick={() => updateLines(setLineQuantity(lines, line.menuItemId, line.quantity + 1))}
                      className="rounded border border-line-strong px-2 py-0.5 hover:bg-wash"
                    >
                      +
                    </button>
                    <Money cents={line.priceCents * line.quantity} className="w-20 text-right" />
                    <button
                      type="button"
                      aria-label={`Remove ${line.name}`}
                      onClick={() => updateLines(removeLine(lines, line.menuItemId))}
                      className="ml-1 text-ink-mute hover:text-red-600"
                    >
                      ×
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}

          <div className="mt-4 border-t border-line pt-3">
            {/* Display-only subtotal of menu prices; fees are never computed here. */}
            <FeeLine label="Food subtotal (display only)" cents={subtotal} muted />
            <p className="mt-2 text-xs text-ink-soft">{FEE_NOTE}</p>
            {fulfillment === "delivery" && quote?.ok && quote.quote ? (
              <>
                <FeeLine label="Delivery (Uber Direct quote)" cents={quote.quote.fee_cents} muted />
                <p className="text-xs text-ink-mute">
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
              <div className="flex rounded-lg border border-line-strong p-1 text-sm">
                {(["delivery", "collection"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    onClick={() => {
                      setFulfillment(mode);
                      setQuote(null);
                    }}
                    className={`flex-1 rounded-md px-3 py-1.5 capitalize transition ${
                      fulfillment === mode ? "bg-brand text-white" : "text-ink-soft-2 hover:bg-wash-2"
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
              {savedAddresses.length > 0 ? (
                <Field label="Use a saved address" helper="From your account address book — edit them under Account → Addresses.">
                  <select
                    value=""
                    onChange={(e) => {
                      const picked = savedAddresses.find((a) => a.id === e.target.value);
                      if (!picked) return;
                      const prefill = addressToDeliveryDetails(picked);
                      setDelivery((d) => ({ ...d, ...prefill }));
                      setQuote(null);
                      setTimeout(() => void checkQuote(), 0);
                    }}
                    className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark"
                  >
                    <option value="">Choose a saved address…</option>
                    {savedAddresses.map((a) => (
                      <option key={a.id} value={a.id}>
                        {a.label} — {a.addressLine1}
                        {a.isDefault ? " (default)" : ""}
                      </option>
                    ))}
                  </select>
                </Field>
              ) : null}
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
                disabled={discount.source === "credits"}
              />
            </Field>
            {data.promotions.length > 0 ? (
              <div className="mt-2 flex flex-wrap gap-2">
                {data.promotions.slice(0, 4).map((p) => (
                  <button
                    key={p.code}
                    type="button"
                    disabled={discount.source === "credits"}
                    onClick={() => {
                      setCodeInput(p.code);
                      setDiscount(applyDiscountSelection(discount, { source: "code", code: p.code }));
                    }}
                    className="rounded-full border border-brand px-3 py-1 text-xs font-medium text-brand-dark hover:bg-brand/20 disabled:opacity-40"
                  >
                    {p.code} — {p.label}
                  </button>
                ))}
              </div>
            ) : null}
            {currentCustomerToken() ? (
              <label className="mt-3 flex items-center gap-2 text-sm text-ink-deep">
                <input
                  type="checkbox"
                  checked={discount.source === "credits"}
                  disabled={creditsBalance === null || creditsBalance <= 0 || discount.source === "code"}
                  onChange={(e) => {
                    const next = e.target.checked
                      ? applyDiscountSelection(discount, { source: "credits", creditsAppliedCents: creditsBalance ?? 0 })
                      : applyDiscountSelection(discount, { source: "none" });
                    setDiscount(next);
                  }}
                />
                Use Numo Credits
                {creditsBalance !== null ? (
                  <span className="text-ink-soft">
                    ({formatZar(creditsBalance)}
                    {creditsExpiry ? `, next batch expires ${new Date(creditsExpiry).toLocaleDateString()}` : ""})
                  </span>
                ) : (
                  <span className="text-ink-mute">(loading balance…)</span>
                )}
              </label>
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
            <p className="mt-2 text-xs text-ink-soft-2">
              Currently closed — ordering opens during trading hours{specialToday ? ` (${specialToday.toLowerCase()})` : ""}.
            </p>
          ) : fulfillment === "delivery" && !quote?.ok ? (
            <p className="mt-2 text-xs text-ink-soft">
              Get a delivery quote first — if delivery is unavailable, switch to collection.
            </p>
          ) : null}
          <p className="mt-2 text-xs text-ink-mute">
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
        {groupOrderError ? <Card className="border-red-200"><p className="text-sm text-red-600">{groupOrderError}</p></Card> : null}

        {/* Live hours sit beside checkout for every preset. */}
        {data.hours ? (
          <Card>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold text-ink">Hours</h2>
              {(() => {
                const badge = openBadge(hoursStatus!);
                return (
                  <span
                    title={data.hours!.openReason}
                    className={`rounded-full px-3 py-1 text-xs font-semibold ${
                      badge.grey ? "bg-line text-ink-soft-2" : "bg-brand text-brand-dark"
                    }`}
                  >
                    {badge.label}
                  </span>
                );
              })()}
            </div>
            {(() => {
              const rows = hoursRows(data.hours!.days, data.hours!.specialDays);
              return (
                <div className="mt-2">
                  <ul className="flex flex-col divide-y divide-wash-2 text-sm">
                    {rows.regular.map((row) => (
                      <li key={row.day} className="flex items-center justify-between py-1.5">
                        <span className="text-ink-deep">{row.day}</span>
                        <span className={row.closed ? "text-ink-mute" : "text-ink-soft-2"}>{row.window}</span>
                      </li>
                    ))}
                  </ul>
                  {rows.special.length > 0 ? (
                    <div className="mt-3">
                      <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">Special hours</p>
                      <ul className="mt-1 flex flex-col divide-y divide-wash-2 text-sm">
                        {rows.special.map((row) => (
                          <li key={`${row.day}-${row.window}`} className="flex items-center justify-between py-1.5">
                            <span className="text-ink-deep">{row.day}</span>
                            <span className={row.closed ? "text-ink-soft" : "text-ink-soft-2"}>{row.window}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                </div>
              );
            })()}
          </Card>
        ) : null}
      </div>
    </div>
  );

  return (
    <>
      {cartRestoredToast ? (
        <div className="pointer-events-none fixed inset-x-0 top-16 z-40 flex justify-center px-4">
          <span
            role="status"
            className="rounded-full bg-brand-dark px-4 py-2 text-sm font-medium text-white shadow-lg"
          >
            {cartRestoredToast}
          </span>
        </div>
      ) : null}
      <PresetRestaurantRenderer preset={preset} ctx={ctx} orderPanel={orderPanel} />

      {/* Multi-restaurant cart drawer (iteration-12 §4) — checkout targets
          exactly one restaurant; other carts stay saved for later. */}
      <CartDrawer
        open={cartDrawerOpen}
        onClose={() => setCartDrawerOpen(false)}
        onChange={() => setGlobalCartCount(totalCartItemCount(window.localStorage))}
        onCheckout={(restaurantId) => {
          setCartDrawerOpen(false);
          if (restaurantId === restaurant.id) {
            document.getElementById("order-panel")?.scrollIntoView({ behavior: "smooth", block: "start" });
          } else {
            // Another restaurant's cart — route to its listing with checkout open.
            void (async () => {
              const pb = getPb();
              const rec = await pb.collection("restaurants").getOne(restaurantId, { fields: "slug" }).catch(() => null);
              if (rec?.slug) window.location.assign(`/restaurant/${String(rec.slug)}?checkout=1`);
            })();
          }
        }}
      />
      <CartToast message={addedToast} />

      {/* Image lightbox (menu item detail) */}
      {lightboxItem ? (
        <ItemDetailLightbox
          item={lightboxItem}
          restaurant={restaurant}
          closed={currentlyClosed}
          aiBadge={aiBadge}
          favourited={mealFavourited}
          onToggleFavourite={() => ctx.toggleItemFavourite(lightboxItem)}
          onReport={() => ctx.reportMenuItem(lightboxItem.id)}
          onClose={() => setLightboxItem(null)}
          onAdd={() => {
            ctx.addItem(lightboxItem);
            setLightboxItem(null);
          }}
        />
      ) : null}

      {/* Gallery image lightbox — reports here target the media asset
          (content_reports.target_type = "image_lightbox" + media_asset). */}
      {galleryLightbox ? (
        <GalleryLightbox
          image={galleryLightbox}
          onReport={() => ctx.reportMedia(galleryLightbox.id)}
          onClose={() => setGalleryLightbox(null)}
        />
      ) : null}

      {reportTarget ? (
        <ReportDialog
          target={reportTarget}
          open={true}
          onClose={() => setReportTarget(null)}
        />
      ) : null}
    </>
  );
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
        <p className="mt-1 text-sm text-ink-soft-2">{result.message ?? result.code}</p>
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
          <p className="mt-1 text-sm text-ink-soft-2">
            Paystack is in mock mode — no live charge was made. Your order reference:
          </p>
        </>
      ) : (
        <>
          <h3 className="font-semibold text-ink">Order created — payment required</h3>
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
                : "bg-brand/30 text-brand-dark"
            }`}
          >
            {result.appliedDiscount.kind === "voucher" ? "Voucher" : "Promotion"}
          </span>
          <span className="font-mono font-semibold text-ink-deep">{result.appliedDiscount.code}</span>
          <span className="text-green-700">
            saved {formatZar(result.appliedDiscount.totalDiscountCents)}
          </span>
        </p>
      ) : null}
      {result.collectionReference ? (
        <p className="mt-2 text-sm text-ink-soft-2">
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
          <p className="mt-3 rounded-lg bg-wash-2 px-3 py-2 text-sm text-ink-soft-2">
            Sign in to pay — guest orders are charged after sign-in (card via Paystack).
          </p>
        )
      ) : (
        <p className="mt-2 text-xs text-ink-soft">{result.payRedirectNote}</p>
      )}

      <div className="mt-4 border-t border-line pt-3">
        <h4 className="mb-1 text-sm font-semibold text-ink-deep">Server-computed totals</h4>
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
                <p className="mt-1 text-xs text-ink-soft">{result.passThrough.disclosureText}</p>
              </>
            ) : null}
            {result.totals.creditsAppliedCents > 0 ? (
              <FeeLine label="Numo Credits applied" cents={-result.totals.creditsAppliedCents} />
            ) : null}
            <div className="mt-2 flex items-center justify-between border-t border-line pt-2 font-semibold">
              <span>Total</span>
              <Money cents={result.totals.orderTotalCents} className="text-brand" />
            </div>
            {result.paystackSplit ? (
              <p className="mt-2 text-xs text-ink-mute">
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
        <p className="mt-1 text-sm text-ink-soft-2">{result.message ?? "Could not initialize the charge."}</p>
      </Card>
    );
  }
  if (result.mock) {
    return (
      <Card className="border-green-200">
        <h3 className="font-semibold text-green-700">Paid (Paystack mock)</h3>
        <p className="mt-1 text-sm text-ink-soft-2">
          The mock charge.success webhook ran through the same pipeline as production — the order is marked paid.
        </p>
      </Card>
    );
  }
  return (
    <Card className="border-line">
      <h3 className="font-semibold text-ink">Redirecting to Paystack…</h3>
      {result.authorizationUrl ? (
        <a href={result.authorizationUrl} className="mt-1 block break-all text-sm text-brand underline">
          {result.authorizationUrl}
        </a>
      ) : null}
    </Card>
  );
}
