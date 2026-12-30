/**
 * Shared types for the MunchMap fee engine.
 *
 * LOCKED COMMERCIAL RULES (do not change without a product decision record):
 * - RESTAURANT_COMMISSION is always 0. Food commission is 0% on every plan.
 * - INDIVIDUAL_SERVICE_FEE is always 0. No service fee on individual orders.
 * - LOW_ORDER_FEE: R6 (600 cents) once per order when the applicable
 *   consolidated food subtotal is below R70 (7000 cents), excluding delivery.
 *   Applies to collection and delivery (marketplace channels only).
 *   Belongs to MunchMap. Non-refundable.
 * - GROUP_ORDER_COORDINATION_FEE: per participant, based on each
 *   participant's post-discount food subtotal:
 *     <  R80 (8000c)  -> R3 (300c)
 *     R80–R120 incl.  -> R4 (400c)
 *     >  R120 (12000c) -> R5 (500c)
 *   Delivery excluded. Group orders only.
 * - In-restaurant channels (QR_TABLE, DINE_IN, COUNTER, WAITER) carry zero
 *   platform transaction fees: no low-order fee, no coordination fee.
 * - Delivery is excluded from all fee calculations.
 * - All money is integer cents (ZAR). Never store floats for money.
 */

/** Order channels. CATERING is reserved for Phase 2 and carries no platform fee. */
export const ORDER_CHANNELS = [
  "MARKETPLACE_DELIVERY",
  "MARKETPLACE_COLLECTION",
  "QR_TABLE",
  "DINE_IN",
  "COUNTER",
  "WAITER",
  "CATERING",
] as const;

export type Channel = (typeof ORDER_CHANNELS)[number];

/** Channels where the customer is physically in the restaurant. Zero platform fees. */
export const IN_RESTAURANT_CHANNELS = ["QR_TABLE", "DINE_IN", "COUNTER", "WAITER"] as const;

export type InRestaurantChannel = (typeof IN_RESTAURANT_CHANNELS)[number];

export function isInRestaurantChannel(channel: Channel): boolean {
  return (IN_RESTAURANT_CHANNELS as readonly string[]).includes(channel);
}

/** Marketplace channels are the only channels where low-order fee can apply. */
export const MARKETPLACE_CHANNELS = ["MARKETPLACE_DELIVERY", "MARKETPLACE_COLLECTION"] as const;

export function isMarketplaceChannel(channel: Channel): boolean {
  return (MARKETPLACE_CHANNELS as readonly string[]).includes(channel);
}

/** Fee identifiers. These are the only identifiers ever written to fee_ledger. */
export const FEE_IDENTIFIERS = [
  "GROUP_ORDER_COORDINATION_FEE",
  "LOW_ORDER_FEE",
  "RESTAURANT_COMMISSION",
  "INDIVIDUAL_SERVICE_FEE",
] as const;

export type FeeIdentifier = (typeof FEE_IDENTIFIERS)[number];

/** Who a fee amount belongs to (settlement beneficiary). */
export type FeeBeneficiary = "MUNCHMAP" | "RESTAURANT";

/** Delivery modes. Delivery is never part of a fee basis. */
export const DELIVERY_MODES = ["UBER_DIRECT", "RESTAURANT_COURIER", "COLLECTION"] as const;

export type DeliveryMode = (typeof DELIVERY_MODES)[number];

/** How payment was physically collected for an order. */
export const PAYMENT_COLLECTED_BY = ["MUNCHMAP_PAYSTACK", "RESTAURANT_COUNTER"] as const;

export type PaymentCollectedBy = (typeof PAYMENT_COLLECTED_BY)[number];

/** Methods accepted at the till when payment_collected_by = restaurant_counter. */
export const TILL_METHODS = ["till_cash", "till_card", "till_wallet", "till_other"] as const;

export type TillMethod = (typeof TILL_METHODS)[number];

// ---------------------------------------------------------------------------
// Locked fee constants (integer cents, ZAR)
// ---------------------------------------------------------------------------

export const COORDINATION_FEE_TIERS = {
  /** participant post-discount food subtotal < R80 */
  BELOW_R80_CENTS: 300, // R3
  /** R80 <= subtotal <= R120 */
  R80_TO_R120_CENTS: 400, // R4
  /** subtotal > R120 */
  ABOVE_R120_CENTS: 500, // R5
} as const;

export const COORDINATION_THRESHOLDS = {
  R80_CENTS: 8000,
  R120_CENTS: 12000,
} as const;

export const LOW_ORDER_FEE_CENTS = 600; // R6, once per order
export const LOW_ORDER_FEE_THRESHOLD_CENTS = 7000; // applies when food subtotal < R70

/** Always zero. Present so the ledger can record explicit zero audit lines. */
export const RESTAURANT_COMMISSION_RATE = 0;
export const INDIVIDUAL_SERVICE_FEE_CENTS = 0;

/** @deprecated use the named constants above; kept for docs/tests. */
export const RESTAURANT_COMMISSION_CENTS = 0;

export const CURRENCY = "ZAR";
