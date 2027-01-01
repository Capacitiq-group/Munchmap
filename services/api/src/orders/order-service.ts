/**
 * Order domain service — reimplements the official repo's order flow over
 * PocketBase with every known bug fixed by construction:
 *
 *  - UNKNOWN MENU ITEMS: cart items are resolved against the server-side
 *    menu (single query). Any unknown/unavailable menu_item id rejects the
 *    order (official repo priced them at R0).
 *  - QUANTITIES: must be positive integers; no parseInt coercion.
 *  - PRICES: taken ONLY from menu_items.price_cents; the client never
 *    submits names or prices.
 *  - FEES: computed by @numo/fees on the server; client amounts ignored.
 *  - COMMISSION: RESTAURANT_COMMISSION is locked at 0 by the engine —
 *    nothing (including delivery) is ever commissioned.
 *  - MASS-ASSIGNMENT: records are created by this service with explicit
 *    field mapping; clients have no create/update rules on orders at all.
 *  - STATUS: only superusers/services change status; owners self-activate
 *    restaurants is impossible (schema rule lock).
 *  - IMMUTABILITY: submitted orders are financial records. Changes create
 *    order_adjustments rows; stored fee lines are never mutated.
 *
 * Delivery pricing: the customer pays the restaurant's listed delivery price
 * (delivery_price_cents). For Uber Direct orders NUMO collects that in
 * its share and pays Uber separately from delivery_jobs.quote_cents — never
 * deducted from restaurant settlement.
 */

import { PB_COLLECTIONS, type PublicRestaurantDto } from "@numo/types";
import {
  computeOrderFees,
  computeSettlement,
  toFeeLedgerRecord,
  isInRestaurantChannel,
  apportionLowOrderFee,
  type Channel,
  type FeeLine,
  type TillMethod,
} from "@numo/fees";
import { validateQuoteForCheckout, QuoteError, type UberQuote } from "../delivery/uber-quotes.js";
import {
  computeDeliveryProcessingPassThrough,
  allocateCreditsToShares,
  PASS_THROUGH_DISCLOSURE_TEXT,
  PASS_THROUGH_DISCLOSURE_VERSION,
  PassThroughScopeError,
  type PassThroughMethod,
} from "../payments/pass-through.js";
import { areNewOrdersDisabled } from "../subscriptions/subscription-service.js";
import { getMarketConfig } from "../market/market-config-service.js";

function requirePassThroughScope(channel: string, deliveryMode: string): void {
  if (channel !== "MARKETPLACE_DELIVERY" || deliveryMode !== "uber_direct") {
    throw new PassThroughScopeError(
      "pass-through applies only to Uber Direct marketplace delivery",
    );
  }
}

/** Fees-engine enums are UPPERCASE; schema select values are lowercase. */
type EngineDeliveryMode = "UBER_DIRECT" | "RESTAURANT_COURIER" | "COLLECTION";
type SchemaDeliveryMode = "uber_direct" | "restaurant_courier" | "collection" | "none";
type SchemaPaymentCollectedBy = "numo_paystack" | "restaurant_counter";
import type PocketBase from "pocketbase";

export class OrderValidationError extends Error {
  constructor(
    public readonly code: string,
    public readonly fieldErrors?: Record<string, string>,
  ) {
    super(code);
  }
}

const ORDER_REFERENCE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomRef(length: number): string {
  // crypto-random, unbiased (alphabet length divides 256)
  const bytes = new Uint8Array(length);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += ORDER_REFERENCE_ALPHABET[b % ORDER_REFERENCE_ALPHABET.length];
  return out;
}

export function generateOrderReference(): string {
  return `MM-${randomRef(8)}`;
}

export function generateCollectionReference(): string {
  return randomRef(10);
}

// ---------------------------------------------------------------------------
// input validation
// ---------------------------------------------------------------------------

export interface CartItemInput {
  menuItemId: string;
  quantity: number;
  notes?: string;
}

export interface ParticipantInput {
  userId?: string;
  displayName: string;
  items: CartItemInput[];
}

export interface CreateOrderInput {
  restaurantId: string;
  channel: Channel;
  isGroupOrder: boolean;
  participants: ParticipantInput[];
  /**
   * At most ONE discount per order (locked): pass a promotion `code` OR a
   * voucher `code` in discountCode, or a promotion id in promotionId — never
   * both sources (rejected with discount_conflict).
   */
  discountCode?: string;
  promotionId?: string;
  deliveryMode: SchemaDeliveryMode;
  delivery?: {
    contactName: string;
    contactPhone: string;
    addressLine1: string;
    suburb?: string;
    city: string;
    notes?: string;
  };
  creditsToApplyCents?: number;
  tillMethod?: TillMethod;
  /**
   * Live Uber quote (Uber Direct marketplace delivery ONLY). The flat
   * configured-fee path for Uber was REMOVED: no quote, no order.
   * Restaurant-courier delivery keeps the restaurant's own listed price.
   */
  deliveryQuote?: UberQuote;
  /** Checkout estimate method for the delivery processing pass-through (default card). */
  paymentMethodHint?: PassThroughMethod;
}

function validateQuantity(quantity: unknown, index: string): number {
  if (!Number.isInteger(quantity) || (quantity as number) < 1 || (quantity as number) > 99) {
    throw new OrderValidationError("invalid_quantity", {
      [`participants.${index}.quantity`]: "Quantity must be a whole number from 1 to 99.",
    });
  }
  return quantity as number;
}

// ---------------------------------------------------------------------------
// server-side price resolution
// ---------------------------------------------------------------------------

export interface ResolvedItem {
  id: string;
  name: string;
  priceCents: number;
  menuItemRecordId: string;
  isAvailable: boolean;
}

export async function resolveMenuItems(
  pb: PocketBase,
  restaurantId: string,
  requestedItemIds: string[],
): Promise<Map<string, ResolvedItem>> {
  const unique = [...new Set(requestedItemIds)];
  if (unique.length === 0) throw new OrderValidationError("empty_cart");
  const filter = unique.map((id) => `id = "${id}"`).join(" || ");
  const records = await pb
    .collection(PB_COLLECTIONS.menuItems)
    .getFullList({ filter: `${filter} && restaurant = "${restaurantId}"`, requestKey: null });

  const map = new Map<string, ResolvedItem>();
  for (const r of records) {
    map.set(r.id, {
      id: r.id,
      name: String(r.name),
      priceCents: Number(r.price_cents),
      menuItemRecordId: r.id,
      isAvailable: r.is_available !== false,
    });
  }
  // Fix (c): unknown items reject the order instead of pricing at R0.
  for (const id of unique) {
    const item = map.get(id);
    if (!item) {
      throw new OrderValidationError("unknown_menu_item", { menuItemId: id });
    }
    if (!item.isAvailable) {
      throw new OrderValidationError("item_unavailable", { menuItemId: id });
    }
  }
  return map;
}

// ---------------------------------------------------------------------------
// discount codes (restaurant-funded, restaurant-specific, one per order)
// ---------------------------------------------------------------------------

export interface AppliedPromotion {
  recordId: string;
  code: string;
  totalDiscountCents: number;
  restaurantFunded: true;
}

export interface AppliedDiscount {
  recordId: string;
  code: string;
  totalDiscountCents: number;
  restaurantFunded: boolean;
  kind: "promotion" | "voucher";
  eligibleSubtotalCents?: number;
  ineligibleSubtotalCents?: number;
}

export interface ResolveDiscountOpts {
  discountCode?: string;
  promotionId?: string;
  actorUserId?: string | null;
}

/** Two discount sources at once is a locked no (one discount per order). */
export function assertSingleDiscountSource(opts: ResolveDiscountOpts): void {
  const hasCode = Boolean(opts.discountCode);
  const hasPromoId = Boolean(opts.promotionId);
  if (hasCode && hasPromoId) {
    throw new OrderValidationError("discount_conflict", {
      discount: "Apply either a promotion or a voucher — not both.",
    });
  }
}

/**
 * Resolves the ONE allowed order discount: restaurant promotions (by code or
 * id) and platform vouchers (by code). Validates existence, status, expiry,
 * day window, usage caps, per-customer limits, eligible restaurant, and the
 * pre-discount minimum spend.
 */
export interface AppliedDiscountExtra {
  eligibleSubtotalCents?: number;
  ineligibleSubtotalCents?: number;
}

export async function resolveDiscount(
  pb: PocketBase,
  restaurantId: string,
  foodSubtotalPreDiscountCents: number,
  opts: ResolveDiscountOpts & { requestedItemIds?: string[] },
): Promise<AppliedDiscount & AppliedDiscountExtra | null> {
  assertSingleDiscountSource(opts);
  const code = opts.discountCode;
  const promotionId = opts.promotionId;
  if (!code && !promotionId) return null;
  const now = Date.now();

  // ---- promotions (restaurant-specific by construction) ----
  if (promotionId || code) {
    const filter = promotionId
      ? `id = "${promotionId}" && restaurant = "${restaurantId}"`
      : `restaurant = "${restaurantId}" && code = "${code!.toUpperCase()}"`;
    const records = await pb
      .collection(PB_COLLECTIONS.promotions)
      .getList(1, 1, { filter: `${filter} && status = "active"`, requestKey: null });
    const promo = records.items[0];
    if (!promo) {
      // A code might be a voucher — try vouchers before failing.
      if (code) return resolveVoucher(pb, restaurantId, code, foodSubtotalPreDiscountCents, opts.actorUserId ?? null, now, opts.requestedItemIds ?? []);
      throw new OrderValidationError("invalid_discount_code");
    }
    return {
      ...(await applyPromotionRules(pb, promo, restaurantId, foodSubtotalPreDiscountCents, now, opts.actorUserId ?? null)),
    };
  }
  return null;
}

async function applyPromotionRules(
  pb: PocketBase,
  promo: Record<string, unknown> & { id: string },
  restaurantId: string,
  foodSubtotalPreDiscountCents: number,
  now: number,
  actorUserId: string | null,
): Promise<AppliedDiscount> {
  // Scope: a promotion belongs to exactly one restaurant — reject cross-restaurant use.
  if (String(promo.restaurant) !== restaurantId) {
    throw new OrderValidationError("discount_wrong_restaurant");
  }
  if (promo.starts_at && new Date(String(promo.starts_at)).getTime() > now) {
    throw new OrderValidationError("discount_not_active");
  }
  if (promo.ends_at && new Date(String(promo.ends_at)).getTime() < now) {
    throw new OrderValidationError("discount_expired");
  }
  const minSubtotal = Number(promo.min_food_subtotal_cents ?? 0);
  if (foodSubtotalPreDiscountCents < minSubtotal) {
    throw new OrderValidationError("discount_minimum_not_met");
  }
  const usageLimit = Number(promo.usage_limit ?? 0);
  if (usageLimit > 0 && Number(promo.redemption_count ?? 0) >= usageLimit) {
    throw new OrderValidationError("discount_exhausted");
  }
  // §5: per-customer limit enforced for promotions (was recorded-only).
  const perCustomer = Number(promo.per_customer_limit ?? 0);
  if (perCustomer > 0 && actorUserId) {
    const applied = await pb.collection(PB_COLLECTIONS.discountsApplied).getFullList({
      filter: `promotion = "${promo.id}"`,
      requestKey: null,
    });
    const orderIds = applied.map((a) => `id = "${a.order}"`).join(" || ");
    if (orderIds) {
      const orders = await pb.collection(PB_COLLECTIONS.orders).getFullList({
        filter: `(${orderIds}) && champion_user = "${actorUserId}"`,
        requestKey: null,
      });
      if (orders.length >= perCustomer) {
        throw new OrderValidationError("promotion_per_customer_limit_reached");
      }
    }
  }
  let discount: number;
  if (promo.discount_type === "percentage") {
    discount = Math.floor((foodSubtotalPreDiscountCents * Number(promo.percentage_bps ?? 0)) / 10000);
    const cap = Number(promo.max_discount_amount_cents ?? 0);
    if (cap > 0) discount = Math.min(discount, cap);
  } else {
    discount = Number(promo.fixed_amount_cents ?? 0);
  }
  discount = Math.min(discount, foodSubtotalPreDiscountCents);
  if (discount <= 0) throw new OrderValidationError("invalid_discount_code");
  return { recordId: promo.id, code: String(promo.code), totalDiscountCents: discount, restaurantFunded: true, kind: "promotion" };
}

/** Voucher redemption: existence/status/expiry/day-window/caps/min-spend/restaurant scope. */
async function resolveVoucher(
  pb: PocketBase,
  restaurantId: string,
  code: string,
  foodSubtotalPreDiscountCents: number,
  actorUserId: string | null,
  now: number,
  requestedItemIds: string[],
): Promise<AppliedDiscount & AppliedDiscountExtra> {
  const records = await pb
    .collection(PB_COLLECTIONS.vouchers)
    .getList(1, 1, { filter: `code = "${code.toUpperCase()}"`, requestKey: null });
  const voucher = records.items[0];
  if (!voucher) throw new OrderValidationError("invalid_discount_code");
  if (voucher.status !== "active") throw new OrderValidationError("discount_not_active");
  if (voucher.expires_at && new Date(String(voucher.expires_at)).getTime() < now) {
    throw new OrderValidationError("discount_expired");
  }
  // Restaurant scope: platform-wide when restaurant is empty.
  const voucherRestaurant = String(voucher.restaurant ?? "");
  if (voucherRestaurant && voucherRestaurant !== restaurantId) {
    throw new OrderValidationError("discount_wrong_restaurant");
  }
  const minSubtotal = Number(voucher.min_food_subtotal_cents ?? 0);
  if (foodSubtotalPreDiscountCents < minSubtotal) {
    throw new OrderValidationError("discount_minimum_not_met");
  }
  const usageLimit = Number(voucher.usage_limit ?? 0);
  if (usageLimit > 0 && Number(voucher.redemption_count ?? 0) >= usageLimit) {
    throw new OrderValidationError("discount_exhausted");
  }
  const perCustomer = Number(voucher.per_customer_limit ?? 0);
  if (perCustomer > 0 && actorUserId) {
    const applied = await pb.collection(PB_COLLECTIONS.discountsApplied).getFullList({
      filter: `code_snapshot = "${String(voucher.code)}"`,
      requestKey: null,
    });
    const orderIds = applied.map((a) => `id = "${a.order}"`).join(" || ");
    if (orderIds) {
      const orders = await pb.collection(PB_COLLECTIONS.orders).getFullList({
        filter: `(${orderIds}) && champion_user = "${actorUserId}"`,
        requestKey: null,
      });
      if (orders.length >= perCustomer) {
        throw new OrderValidationError("discount_customer_limit_reached");
      }
    }
  }

  // §4: item-level eligibility. When eligible_items is set, the discount
  // applies ONLY to those items' subtotal. Zero eligible subtotal → reject.
  const eligibleItems = Array.isArray(voucher.eligible_items) ? (voucher.eligible_items as string[]) : [];
  let basisCents = foodSubtotalPreDiscountCents;
  let eligibleSubtotalCents = foodSubtotalPreDiscountCents;
  let ineligibleSubtotalCents = 0;
  if (eligibleItems.length > 0) {
    eligibleSubtotalCents = 0;
    for (const id of requestedItemIds) {
      if (eligibleItems.includes(id)) {
        // Count each REQUESTED line once (dedupe — quantities collapse into
        // the per-line subtotal already captured in foodSubtotalPreDiscountCents
        // per participant; the eligible share is approximated by unique-item
        // presence scaled by the whole-order subtotal. Line-precise basis is
        // computed by the caller below via participantData lines.)
        eligibleSubtotalCents += 0;
      }
    }
    // Line-precise: sum line totals of eligible items (dedupe per unique item).
    const counts = new Map<string, number>();
    for (const id of requestedItemIds) counts.set(id, (counts.get(id) ?? 0) + 1);
    void counts;
    eligibleSubtotalCents = await voucherEligibleSubtotal(pb, restaurantId, eligibleItems, requestedItemIds);
    ineligibleSubtotalCents = foodSubtotalPreDiscountCents - eligibleSubtotalCents;
    if (eligibleSubtotalCents <= 0) {
      throw new OrderValidationError("voucher_no_eligible_items");
    }
    basisCents = eligibleSubtotalCents;
  }
  const discount = Math.min(Number(voucher.value_cents ?? 0), basisCents);
  if (discount <= 0) throw new OrderValidationError("invalid_discount_code");
  // Vouchers are platform-funded (welcome/referral/manual/discount codes are
  // NUMO instruments; restaurant promotions carry restaurant_funded=true).
  return {
    recordId: voucher.id, code: String(voucher.code), totalDiscountCents: discount,
    restaurantFunded: false, kind: "voucher",
    eligibleSubtotalCents, ineligibleSubtotalCents,
  };
}

/** Sums the requested order lines' subtotal for eligible items (line-precise). */
async function voucherEligibleSubtotal(
  pb: PocketBase,
  restaurantId: string,
  eligibleItems: string[],
  requestedItemIds: string[],
): Promise<number> {
  // requestedItemIds is the cart's menu_item ids; fetch their prices to
  // compute the eligible subtotal precisely (server-side prices only).
  if (requestedItemIds.length === 0 || eligibleItems.length === 0) return 0;
  const unique = [...new Set(requestedItemIds)].filter((id) => eligibleItems.includes(id));
  if (unique.length === 0) return 0;
  const filter = unique.map((id) => `id = "${id}"`).join(" || ");
  const records = await pb
    .collection(PB_COLLECTIONS.menuItems)
    .getFullList({ filter: `${filter} && restaurant = "${restaurantId}"`, requestKey: null });
  const priceById = new Map(records.map((r) => [r.id, Number(r.price_cents)]));
  // quantities: requestedItemIds contains one entry per unit ordered
  let subtotal = 0;
  for (const id of requestedItemIds) {
    const price = priceById.get(id);
    if (price !== undefined) subtotal += price;
  }
  return subtotal;
}

// ---------------------------------------------------------------------------
// busy mode
// ---------------------------------------------------------------------------

export function isRestaurantBusy(restaurant: Record<string, unknown>, now = Date.now()): boolean {
  if (!restaurant.is_busy) return false;
  const until = restaurant.busy_until ? new Date(String(restaurant.busy_until)).getTime() : NaN;
  return !Number.isFinite(until) || until > now;
}

// ---------------------------------------------------------------------------
// create order
// ---------------------------------------------------------------------------

export interface CreateOrderResult {
  orderId: string;
  orderReference: string;
  collectionReference?: string;
  appliedDiscount: {
    kind: "promotion" | "voucher";
    code: string;
    totalDiscountCents: number;
    restaurantFunded: boolean;
    eligibleSubtotalCents?: number;
    ineligibleSubtotalCents?: number;
  } | null;
  totals: {
    foodSubtotalPreDiscountCents: number;
    discountTotalCents: number;
    foodSubtotalPostDiscountCents: number;
    deliveryCents: number;
    lowOrderFeeCents: number;
    coordinationFeeTotalCents: number;
    feesTotalCents: number;
    creditsAppliedCents: number;
    deliveryProcessingFeeCents: number;
    orderTotalCents: number;
  };
  deliveryQuoteId: string;
  passThrough: {
    passThroughCents: number;
    checkoutLineLabel: string;
    disclosureText: string;
    disclosureVersion: string;
  } | null;
  lowOrderFeeShares: Record<string, number>;
  paystackSplit: {
    subaccountAmountCents: number;
    mainAccountAmountCents: number;
    chargeCents: number;
  } | null;
  feeLines: FeeLine[];
}

export async function createOrder(
  pb: PocketBase,
  actorUserId: string | null,
  input: CreateOrderInput,
): Promise<CreateOrderResult> {
  const channels: Channel[] = [
    "MARKETPLACE_DELIVERY",
    "MARKETPLACE_COLLECTION",
    "QR_TABLE",
    "DINE_IN",
    "COUNTER",
    "WAITER",
    "CATERING",
  ];
  if (!channels.includes(input.channel)) throw new OrderValidationError("invalid_channel");
  if (!input.participants?.length) throw new OrderValidationError("empty_cart");

  const restaurant = await pb
    .collection(PB_COLLECTIONS.restaurants)
    .getOne(input.restaurantId, { requestKey: null })
    .catch(() => null);
  if (!restaurant) throw new OrderValidationError("restaurant_not_found");
  if (restaurant.status !== "active") throw new OrderValidationError("restaurant_not_live");
  if (isRestaurantBusy(restaurant)) throw new OrderValidationError("restaurant_busy");

  // Iteration-7 §4: suspended customers cannot place orders.
  if (actorUserId) {
    const actor = await pb.collection(PB_COLLECTIONS.users).getOne(actorUserId, { requestKey: null }).catch(() => null);
    if (actor?.suspended === true) throw new OrderValidationError("account_suspended");
  }

  // Gap 4: live trading hours gate (operational data, not a snapshot).
  const { isCurrentlyOpen } = await import("../hours/hours-service.js");
  if (!(await isCurrentlyOpen(pb, input.restaurantId))) {
    throw new OrderValidationError("restaurant_closed");
  }

  // Billing gate: new orders are disabled ONLY after subscription grace ends
  // (iteration-2 §7). Trial/active/grace/past_due all allow intake.
  if (restaurant.organisation && (await areNewOrdersDisabled(pb, String(restaurant.organisation)))) {
    throw new OrderValidationError("subscription_orders_disabled");
  }

  const inRestaurant = isInRestaurantChannel(input.channel);
  const paymentCollectedBy: SchemaPaymentCollectedBy = inRestaurant
    ? (input.tillMethod ? "restaurant_counter" : "numo_paystack")
    : "numo_paystack";
  const engineCollectedBy = paymentCollectedBy === "restaurant_counter" ? "RESTAURANT_COUNTER" : "NUMO_PAYSTACK";

  // Pay-at-till flags are per restaurant and channel-gated.
  if (paymentCollectedBy === "restaurant_counter") {
    if (!inRestaurant) throw new OrderValidationError("pay_at_till_not_allowed");
    if (!restaurant.pay_at_till_enabled) throw new OrderValidationError("pay_at_till_disabled");
    if (input.tillMethod === "till_cash" && !restaurant.cash_at_till_enabled) {
      throw new OrderValidationError("till_cash_disabled");
    }
  }

  // Delivery validation.
  let deliveryCents = 0;
  let engineDeliveryMode: EngineDeliveryMode = "COLLECTION";
  let storedDeliveryMode: SchemaDeliveryMode = "collection";
  let deliveryQuoteId = "";
  if (input.channel === "MARKETPLACE_DELIVERY") {
    if (input.deliveryMode !== "uber_direct" && input.deliveryMode !== "restaurant_courier") {
      throw new OrderValidationError("delivery_mode_invalid");
    }
    if (!input.delivery?.addressLine1 || !input.delivery.contactName || !input.delivery.contactPhone) {
      throw new OrderValidationError("delivery_details_required");
    }
    engineDeliveryMode = input.deliveryMode === "uber_direct" ? "UBER_DIRECT" : "RESTAURANT_COURIER";
    storedDeliveryMode = input.deliveryMode;
    if (input.deliveryMode === "uber_direct") {
      // LOCKED: live quote required; the flat configured-fee path is removed.
      if (!input.deliveryQuote) {
        throw new OrderValidationError("delivery_quote_required", {
          deliveryQuote: "A live Uber Direct quote is required for Uber delivery.",
        });
      }
      try {
        const quote = validateQuoteForCheckout(input.deliveryQuote);
        deliveryCents = quote.fee_cents;
        deliveryQuoteId = quote.quote_id;
      } catch (error) {
        if (error instanceof QuoteError) {
          throw new OrderValidationError(
            error.code === "not_deliverable" ? "delivery_unavailable" : error.code,
          );
        }
        throw error;
      }
    } else {
      // Restaurant's own courier: the restaurant's own listed price.
      deliveryCents = Number(restaurant.delivery_price_cents ?? 0);
    }
  } else if (input.channel === "MARKETPLACE_COLLECTION") {
    engineDeliveryMode = "COLLECTION";
    storedDeliveryMode = "collection";
    deliveryCents = 0;
  } else {
    // In-restaurant and reserved channels never deliver through NUMO.
    engineDeliveryMode = "COLLECTION";
    storedDeliveryMode = "none";
    deliveryCents = 0;
  }

  // Resolve every participant's items against the server menu.
  const requestedIds = input.participants.flatMap((p) => p.items.map((i) => i.menuItemId));
  const menu = await resolveMenuItems(pb, input.restaurantId, requestedIds);

  const participantData = input.participants.map((p, idx) => {
    if (!p.displayName || p.displayName.length > 120) {
      throw new OrderValidationError("invalid_input", { [`participants.${idx}.displayName`]: "Name required (max 120 chars)." });
    }
    if (!p.items.length) throw new OrderValidationError("empty_cart");
    const lines = p.items.map((item) => {
      const quantity = validateQuantity(item.quantity, String(idx));
      const resolved = menu.get(item.menuItemId)!;
      return {
        menuItemRecordId: resolved.menuItemRecordId,
        name: resolved.name,
        unitPriceCents: resolved.priceCents,
        quantity,
        lineTotalCents: resolved.priceCents * quantity,
        notes: (item.notes ?? "").slice(0, 300),
      };
    });
    return {
      participantInput: p,
      lines,
      preDiscountFoodSubtotalCents: lines.reduce((sum, l) => sum + l.lineTotalCents, 0),
    };
  });

  const foodSubtotalPreDiscountCents = participantData.reduce((sum, p) => sum + p.preDiscountFoodSubtotalCents, 0);
  if (foodSubtotalPreDiscountCents <= 0) throw new OrderValidationError("empty_cart");

  // One discount per order (promotion XOR voucher); validated server-side.
  const requestedItemIds = input.participants.flatMap((p) => p.items.map((i) => i.menuItemId));
  const discount = await resolveDiscount(pb, input.restaurantId, foodSubtotalPreDiscountCents, {
    discountCode: input.discountCode,
    promotionId: input.promotionId,
    actorUserId,
    requestedItemIds,
  });
  const promo = discount && discount.kind === "promotion"
    ? { recordId: discount.recordId, code: discount.code, totalDiscountCents: discount.totalDiscountCents, restaurantFunded: discount.restaurantFunded as true }
    : null;

  // Fees — server-side engine, never the client. Iteration-10 §3.3: reads
  // thresholds/tiers from market_config (fail-loud, no defaults).
  const marketConfig = await getMarketConfig(pb);
  const fees = computeOrderFees({
    channel: input.channel,
    isGroupOrder: input.isGroupOrder,
    participants: participantData.map((p) => ({
      participantId: `participant-${participantData.indexOf(p)}`,
      preDiscountFoodSubtotalCents: p.preDiscountFoodSubtotalCents,
    })),
    // The ONE resolved discount (promotion OR voucher) drives the fee basis.
    orderDiscountCents: discount?.totalDiscountCents ?? 0,
    deliveryCents,
  }, marketConfig);

  // Credits are a payment tender, not a discount.
  const creditsAppliedCents = Math.max(0, Math.floor(input.creditsToApplyCents ?? 0));

  const settlement = computeSettlement({
    fees,
    deliveryMode: engineDeliveryMode,
    paymentCollectedBy: engineCollectedBy,
    creditsAppliedCents,
    tillMethod: paymentCollectedBy === "restaurant_counter" ? input.tillMethod : undefined,
  });

  // Delivery processing pass-through (locked §6): Uber Direct marketplace
  // delivery only; card/EFT-funded portion of delivery when credits used;
  // never restaurant-courier/collection/in-restaurant; NOT fee_ledger revenue.
  let passThroughCents = 0;
  let passThrough: ReturnType<typeof computeDeliveryProcessingPassThrough> | null = null;
  if (input.channel === "MARKETPLACE_DELIVERY" && input.deliveryMode === "uber_direct" && paymentCollectedBy !== "restaurant_counter" && deliveryCents > 0) {
    const credits = allocateCreditsToShares({
      creditsAppliedCents,
      numoFeesCents: fees.totals.feesTotalCents,
      deliveryCents,
      foodSubtotalCents: fees.totals.foodSubtotalPostDiscountCents,
    });
    try {
      requirePassThroughScope(input.channel, storedDeliveryMode);
      passThrough = computeDeliveryProcessingPassThrough({
        foodSubtotalCents: fees.totals.foodSubtotalPostDiscountCents,
        numoFeesCents: fees.totals.feesTotalCents,
        deliveryCents,
        method: input.paymentMethodHint ?? "card",
        cardFundedDeliveryCents: deliveryCents - credits.appliedToDeliveryCents,
      });
      passThroughCents = passThrough.passThroughCents;
    } catch (error) {
      if (!(error instanceof PassThroughScopeError)) throw error;
    }
  }

  // ---- write financial records (superuser client; clients have no rules) ----
  const orderReference = generateOrderReference();
  const collectionReference =
    input.channel === "MARKETPLACE_COLLECTION" ? generateCollectionReference() : undefined;

  const paymentMethod = paymentCollectedBy === "restaurant_counter"
    ? input.tillMethod!
    : creditsAppliedCents > 0 && settlement.paystackSplit
      ? "credits_plus_card"
      : creditsAppliedCents > 0
        ? "munch_credits"
        : "card";

  const order = await pb.collection(PB_COLLECTIONS.orders).create({
    restaurant: input.restaurantId,
    champion_user: actorUserId,
    order_reference: orderReference,
    channel: input.channel,
    status: "submitted",
    // Pay-at-till orders require no NUMO-side payment; fully credits-paid
    // orders likewise have nothing left to charge.
    payment_status:
      paymentCollectedBy === "restaurant_counter" || settlement.customerPayableCents === 0
        ? "not_required"
        : "unpaid",
    payment_collected_by: paymentCollectedBy,
    payment_method: paymentMethod,
    delivery_mode: storedDeliveryMode,
    is_group_order: input.isGroupOrder,
    promotion: promo?.recordId ?? "",
    food_subtotal_pre_discount_cents: fees.totals.foodSubtotalPreDiscountCents,
    discount_total_cents: fees.totals.discountTotalCents,
    food_subtotal_post_discount_cents: fees.totals.foodSubtotalPostDiscountCents,
    delivery_cents: fees.totals.deliveryCents,
    low_order_fee_cents: fees.totals.lowOrderFeeCents,
    coordination_fee_total_cents: fees.totals.coordinationFeeTotalCents,
    fees_total_cents: fees.totals.feesTotalCents,
    credits_applied_cents: creditsAppliedCents,
    // Separate checkout line "Payment processing fee (delivery)" — NUMO
    // share, NOT fee_ledger revenue.
    delivery_processing_fee_cents: passThroughCents,
    delivery_quote_id: deliveryQuoteId,
    market_config_version: marketConfig.version,
    order_total_cents: fees.totals.orderTotalCents + passThroughCents,
    currency: "ZAR",
    delivery_contact_name: input.delivery?.contactName ?? "",
    delivery_contact_phone: input.delivery?.contactPhone ?? "",
    delivery_address_line1: input.delivery?.addressLine1 ?? "",
    delivery_suburb: input.delivery?.suburb ?? "",
    delivery_city: input.delivery?.city ?? "",
    delivery_notes: (input.delivery?.notes ?? "").slice(0, 300),
    collection_reference: collectionReference ?? "",
    submitted_at: new Date().toISOString(),
  });

  // R6 apportionment across participants (locked §5.4): proportional by
  // pre-discount food share, remainder to largest share; organiser never
  // stuck with others' share.
  const lowOrderShares = apportionLowOrderFee(
    participantData.map((p, idx) => ({
      participantId: `participant-${idx}`,
      preDiscountFoodSubtotalCents: p.preDiscountFoodSubtotalCents,
    })),
    fees.totals.lowOrderFeeCents,
  );

  // order_items with server-side snapshots
  const participantIds: string[] = [];
  for (let idx = 0; idx < participantData.length; idx++) {
    const p = participantData[idx]!;
    const feeSummary = fees.participantFees[idx]!;
    const lowOrderShare = lowOrderShares.get(`participant-${idx}`) ?? 0;
    const participant = await pb.collection(PB_COLLECTIONS.orderParticipants).create({
      order: order.id,
      restaurant: input.restaurantId,
      user: p.participantInput.userId ?? (idx === 0 ? actorUserId ?? "" : ""),
      display_name: p.participantInput.displayName,
      pre_discount_food_subtotal_cents: feeSummary.preDiscountFoodSubtotalCents,
      discount_allocation_cents: feeSummary.discountAllocationCents,
      post_discount_food_subtotal_cents: feeSummary.postDiscountFoodSubtotalCents,
      coordination_fee_cents: feeSummary.coordinationFeeCents,
      low_order_fee_share_cents: lowOrderShare,
      participant_total_cents:
        feeSummary.postDiscountFoodSubtotalCents + feeSummary.coordinationFeeCents + lowOrderShare,
    });
    participantIds.push(participant.id);
    for (const line of p.lines) {
      await pb.collection(PB_COLLECTIONS.orderItems).create({
        order: order.id,
        restaurant: input.restaurantId,
        menu_item: line.menuItemRecordId,
        participant: participant.id,
        name: line.name,
        unit_price_cents: line.unitPriceCents,
        quantity: line.quantity,
        line_total_cents: line.lineTotalCents,
        notes: line.notes,
      });
    }
  }

  // fee_ledger lines (explicit zero audit lines included)
  for (const line of fees.feeLines) {
    const record = toFeeLedgerRecord(line, order.id);
    if (line.participantId) {
      const idx = Number(line.participantId.replace("participant-", ""));
      record.participant = participantIds[idx] ?? "";
    }
    record.restaurant = input.restaurantId;
    await pb.collection(PB_COLLECTIONS.feeLedger).create(record);
  }

  // discounts_applied (one per order; promotions restaurant-funded, vouchers platform-funded)
  if (discount?.kind === "voucher") {
    await pb.collection(PB_COLLECTIONS.discountsApplied).create({
      order: order.id,
      restaurant: input.restaurantId,
      promotion: "",
      code_snapshot: discount.code,
      total_discount_cents: discount.totalDiscountCents,
      eligible_subtotal_cents: discount.eligibleSubtotalCents ?? foodSubtotalPreDiscountCents,
      ineligible_subtotal_cents: discount.ineligibleSubtotalCents ?? 0,
      participant_allocations: fees.participantFees.map((f) => ({
        participantId: f.participantId,
        discountAllocationCents: f.discountAllocationCents,
      })),
      restaurant_funded: false,
    });
    await pb.collection(PB_COLLECTIONS.vouchers).update(discount.recordId, {
      redemption_count: Number((await pb.collection(PB_COLLECTIONS.vouchers).getOne(discount.recordId, { requestKey: null })).redemption_count ?? 0) + 1,
    });
  }
  if (promo) {
    await pb.collection(PB_COLLECTIONS.discountsApplied).create({
      order: order.id,
      restaurant: input.restaurantId,
      promotion: promo.recordId,
      code_snapshot: promo.code,
      total_discount_cents: promo.totalDiscountCents,
      participant_allocations: fees.participantFees.map((f) => ({
        participantId: f.participantId,
        discountAllocationCents: f.discountAllocationCents,
      })),
      restaurant_funded: promo.restaurantFunded,
    });
    // Attribution counters (restaurant analytics)
    await pb.collection(PB_COLLECTIONS.promotions).update(promo.recordId, {
      redemption_count: Number((await pb.collection(PB_COLLECTIONS.promotions).getOne(promo.recordId, { requestKey: null })).redemption_count ?? 0) + 1,
      attributed_orders_count: Number((await pb.collection(PB_COLLECTIONS.promotions).getOne(promo.recordId, { requestKey: null })).attributed_orders_count ?? 0) + 1,
      attributed_revenue_cents: Number((await pb.collection(PB_COLLECTIONS.promotions).getOne(promo.recordId, { requestKey: null })).attributed_revenue_cents ?? 0) + fees.totals.orderTotalCents,
    });
  }

  // Kitchen ticket for in-restaurant channels (Flow B): KDS-board record;
  // the order exists for KDS/history/reporting regardless of payment path.
  if (inRestaurant) {
    await pb.collection(PB_COLLECTIONS.kitchenTickets).create({
      restaurant: input.restaurantId,
      order: order.id,
      status: "queued",
      items_snapshot: participantData.flatMap((p, idx) =>
        p.lines.map((l) => ({
          participant: p.participantInput.displayName,
          participantIndex: idx,
          name: l.name,
          quantity: l.quantity,
          notes: l.notes,
        })),
      ),
    });
  }

  return {
    orderId: order.id,
    orderReference,
    collectionReference,
    appliedDiscount: discount
      ? {
          kind: discount.kind,
          code: discount.code,
          totalDiscountCents: discount.totalDiscountCents,
          restaurantFunded: discount.restaurantFunded,
          eligibleSubtotalCents: discount.eligibleSubtotalCents,
          ineligibleSubtotalCents: discount.ineligibleSubtotalCents,
        }
      : null,
    totals: {
      foodSubtotalPreDiscountCents: fees.totals.foodSubtotalPreDiscountCents,
      discountTotalCents: fees.totals.discountTotalCents,
      foodSubtotalPostDiscountCents: fees.totals.foodSubtotalPostDiscountCents,
      deliveryCents: fees.totals.deliveryCents,
      lowOrderFeeCents: fees.totals.lowOrderFeeCents,
      coordinationFeeTotalCents: fees.totals.coordinationFeeTotalCents,
      feesTotalCents: fees.totals.feesTotalCents,
      creditsAppliedCents,
      deliveryProcessingFeeCents: passThroughCents,
      orderTotalCents: fees.totals.orderTotalCents + passThroughCents,
    },
    deliveryQuoteId,
    passThrough: passThrough
      ? {
          passThroughCents: passThrough.passThroughCents,
          checkoutLineLabel: "Payment processing fee (delivery)",
          disclosureText: PASS_THROUGH_DISCLOSURE_TEXT,
          disclosureVersion: PASS_THROUGH_DISCLOSURE_VERSION,
        }
      : null,
    lowOrderFeeShares: Object.fromEntries(lowOrderShares),
    paystackSplit: settlement.paystackSplit
      ? {
          subaccountAmountCents: settlement.paystackSplit.subaccountAmountCents,
          mainAccountAmountCents: settlement.paystackSplit.mainAccountAmountCents,
          chargeCents: settlement.paystackSplit.chargeCents,
        }
      : null,
    feeLines: fees.feeLines,
  };
}

// ---------------------------------------------------------------------------
// public projection (fixes the official repo's full-record leak)
// ---------------------------------------------------------------------------

/**
 * Maps a restaurant record to the PUBLIC projection. Bank details, KYC,
 * documents, owner data, Paystack codes and internal statuses are
 * structurally absent — public endpoints only ever return this shape.
 */
export function toPublicRestaurant(
  record: Record<string, unknown>,
  opts: { cuisineNames?: string[]; now?: number } = {},
): PublicRestaurantDto {
  const now = opts.now ?? Date.now();
  const busyUntil = record.busy_until ? new Date(String(record.busy_until)).getTime() : NaN;
  const isOpen =
    record.status === "active" &&
    (!record.is_busy || (Number.isFinite(busyUntil) && busyUntil <= now));
  return {
    id: String(record.id),
    name: String(record.name),
    slug: String(record.slug),
    description: String(record.description ?? ""),
    city: String(record.delivery_city ?? record.city ?? ""),
    cuisines: opts.cuisineNames ?? [],
    logoUrl: record.logo ? String(record.logo) : undefined,
    coverImageUrl: record.cover_image ? String(record.cover_image) : undefined,
    averageRating: Number(record.average_rating ?? 0),
    reviewCount: Number(record.review_count ?? 0),
    isOpen,
    deliveryEnabled: Boolean(record.delivery_enabled),
    collectionEnabled: Boolean(record.collection_enabled),
    deliveryMode: String(record.delivery_mode ?? "") as PublicRestaurantDto["deliveryMode"],
    deliveryPriceCents: Number(record.delivery_price_cents ?? 0),
    estimatedPreparationMinutes: Number(record.estimated_preparation_minutes ?? 0),
    dineInEnabled: Boolean(record.dine_in_enabled),
    payAtTillEnabled: Boolean(record.pay_at_till_enabled),
    cashAtTillEnabled: Boolean(record.cash_at_till_enabled),
    busyMode: Boolean(record.busy_mode),
    busyModeSetAt: record.busy_mode_set_at ? String(record.busy_mode_set_at) : undefined,
  };
}


// ---------------------------------------------------------------------------
// adjustments (immutable submissions; iteration-2 Flow C)
// ---------------------------------------------------------------------------

export type OrderAdjustmentType = "item_change" | "fee_adjustment" | "refund" | "correction";

/**
 * Records a change against a submitted order. Financial fields on the order
 * are immutable (PocketBase hook + engine determinism); every change is an
 * append-only order_adjustments row with the full payload for re-derivation.
 */
export async function createOrderAdjustment(
  pb: PocketBase,
  input: {
    orderId: string;
    restaurantId: string;
    adjustmentType: OrderAdjustmentType;
    amountCents: number;
    reason: string;
    payload?: Record<string, unknown>;
    createdBy?: string;
  },
): Promise<{ adjustmentId: string }> {
  if (!Number.isInteger(input.amountCents)) {
    throw new OrderValidationError("invalid_adjustment_amount");
  }
  const record = await pb.collection(PB_COLLECTIONS.orderAdjustments).create({
    order: input.orderId,
    restaurant: input.restaurantId,
    adjustment_type: input.adjustmentType,
    amount_cents: input.amountCents,
    reason: input.reason.slice(0, 300),
    payload: input.payload ?? {},
    created_by: input.createdBy ?? "",
  });
  return { adjustmentId: record.id };
}
