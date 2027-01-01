/**
 * Delivery processing pass-through (locked, iteration 2).
 *
 * Scope: Uber Direct marketplace delivery ONLY. No pass-through on
 * restaurant-courier delivery, collection, or in-restaurant orders.
 *
 * Formula (proportional allocation, matching all-proportional):
 *   T            = food_subtotal + NUMO_fees + delivery_amount
 *   F            = Paystack_published_fee(T)          // local card 2.9% + R1;
 *                 // EFT 2%; international 3.1% + R1
 *   F           *= 1.15                               // 15% VAT on the fee
 *   pass_through = floor(F × (delivery_amount / T))   // remainder absorbed
 *                                                     // by NUMO
 *
 * - Displayed as a SEPARATE checkout line: "Payment processing fee (delivery)"
 *   with the disclosure text below.
 * - NOT in fee_ledger — it is not NUMO revenue. It sits in NUMO's
 *   share under all-proportional and covers the delivery-attributable
 *   processing cost.
 * - If credits cover part of the order, the pass-through is computed only on
 *   the CARD/EFT-funded portion: credits offset NUMO's share first
 *   (fees, then delivery, then food — see credits allocation), so the
 *   card-funded delivery is delivery − credits_applied_to_delivery.
 * - Store calculated / actual / variance in payment_breakdowns.
 * - Non-refundable by default (Paystack keeps the fee) — disclosed.
 * - The published rates are CHECKOUT ESTIMATES only; accounting always uses
 *   the ACTUAL fee recorded from Paystack (variance stored, never guessed).
 */

export const PASS_THROUGH_DISCLOSURE_VERSION = "2026-12-31.1";

export const PASS_THROUGH_DISCLOSURE_TEXT =
  "Calculated at Paystack's published rate for the delivery portion of this order. " +
  "Paystack sets this fee; NUMO does not earn it. Actual fee may vary slightly.";

export type PassThroughMethod = "card" | "eft" | "international";

/** Paystack published rates (checkout ESTIMATE only; local ZA pricing). */
/** @deprecated ZA seed values; runtime reads via marketConfig.processing_fee_pass_through.rates. */
export const PUBLISHED_RATES: Record<PassThroughMethod, { percent: number; fixedCents: number }> = {
  card: { percent: 0.029, fixedCents: 100 },
  eft: { percent: 0.02, fixedCents: 0 },
  international: { percent: 0.031, fixedCents: 100 },
};

// Iteration-11 §4.1: VAT rate now comes from marketConfig.processing_fee_pass_through.vat_on_fee.
export const VAT_RATE = 0.15; // ZA seed; runtime uses marketConfig

export function publishedFeeEstimateCents(totalCents: number, method: PassThroughMethod): number {
  if (!Number.isInteger(totalCents) || totalCents < 0) {
    throw new Error(`total must be a non-negative integer amount of cents, got ${totalCents}`);
  }
  const rate = PUBLISHED_RATES[method]!;
  // Fee on the total, VAT added on the fee, floored to integer cents.
  return Math.floor((totalCents * rate.percent + rate.fixedCents) * (1 + VAT_RATE));
}

export interface PassThroughInput {
  foodSubtotalCents: number;
  numoFeesCents: number;
  deliveryCents: number;
  method: PassThroughMethod;
  /**
   * How much of the delivery the customer funds with card/EFT after credits.
   * Pass 0 when credits fully cover delivery; the pass-through then is 0.
   */
  cardFundedDeliveryCents?: number;
}

export interface PassThroughResult {
  /** Total the fee estimate is computed on (card-funded portion of T). */
  cardFundedTotalCents: number;
  /** Published-fee estimate incl. VAT on the card-funded total. */
  feeEstimateCents: number;
  /** The pass-through line shown to the customer (integer cents). */
  passThroughCents: number;
  scope: "delivery_only";
  disclosureVersion: string;
  disclosureText: string;
}

/**
 * Computes the delivery pass-through line. Throws when called outside its
 * locked scope (only Uber Direct marketplace delivery).
 */
export function computeDeliveryProcessingPassThrough(input: PassThroughInput): PassThroughResult {
  const { foodSubtotalCents, numoFeesCents, deliveryCents, method } = input;
  if (!Number.isInteger(foodSubtotalCents) || foodSubtotalCents < 0) throw new Error("invalid foodSubtotalCents");
  if (!Number.isInteger(numoFeesCents) || numoFeesCents < 0) throw new Error("invalid numoFeesCents");
  if (!Number.isInteger(deliveryCents) || deliveryCents < 0) throw new Error("invalid deliveryCents");
  if (deliveryCents === 0) {
    return zeroPassThrough(0, method);
  }

  const cardFundedDelivery = Math.min(
    Math.max(0, Math.floor(input.cardFundedDeliveryCents ?? deliveryCents)),
    deliveryCents,
  );
  if (cardFundedDelivery === 0) {
    return zeroPassThrough(0, method);
  }

  // T = food + NUMO fees + delivery; card-funded T excludes the credit
  // portion of the charge (credits offset NUMO's share first).
  const creditsPortion = deliveryCents - cardFundedDelivery;
  const totalCents = foodSubtotalCents + numoFeesCents + deliveryCents;
  const cardFundedTotalCents = Math.max(0, totalCents - creditsPortion);

  const feeEstimateCents = publishedFeeEstimateCents(cardFundedTotalCents, method);
  // Proportional to the CARD-FUNDED delivery share; remainder (floor loss)
  // absorbed by NUMO — the customer line is never rounded up.
  const passThroughCents = Math.floor((feeEstimateCents * cardFundedDelivery) / cardFundedTotalCents);

  return {
    cardFundedTotalCents,
    feeEstimateCents,
    passThroughCents,
    scope: "delivery_only",
    disclosureVersion: PASS_THROUGH_DISCLOSURE_VERSION,
    disclosureText: PASS_THROUGH_DISCLOSURE_TEXT,
  };
}

function zeroPassThrough(cardFundedTotalCents: number, method: PassThroughMethod): PassThroughResult {
  return {
    cardFundedTotalCents,
    feeEstimateCents: publishedFeeEstimateCents(cardFundedTotalCents, method),
    passThroughCents: 0,
    scope: "delivery_only",
    disclosureVersion: PASS_THROUGH_DISCLOSURE_VERSION,
    disclosureText: PASS_THROUGH_DISCLOSURE_TEXT,
  };
}

export class PassThroughScopeError extends Error {}

/** Guard: throws unless the order qualifies for the pass-through line. */
export function requirePassThroughScope(opts: {
  channel: string;
  deliveryMode: string;
}): void {
  if (opts.channel !== "MARKETPLACE_DELIVERY" || opts.deliveryMode !== "uber_direct") {
    throw new PassThroughScopeError(
      "pass-through applies only to Uber Direct marketplace delivery (no restaurant-courier/collection/in-restaurant)",
    );
  }
}

/** Allocates credits to NUMO's share first: fees, then delivery, then food. */
export function allocateCreditsToShares(opts: {
  creditsAppliedCents: number;
  numoFeesCents: number;
  deliveryCents: number;
  foodSubtotalCents: number;
}): { appliedToFeesCents: number; appliedToDeliveryCents: number; appliedToFoodCents: number } {
  let remaining = Math.max(0, Math.floor(opts.creditsAppliedCents));
  const appliedToFeesCents = Math.min(remaining, opts.numoFeesCents);
  remaining -= appliedToFeesCents;
  const appliedToDeliveryCents = Math.min(remaining, opts.deliveryCents);
  remaining -= appliedToDeliveryCents;
  const appliedToFoodCents = Math.min(remaining, opts.foodSubtotalCents);
  return { appliedToFeesCents, appliedToDeliveryCents, appliedToFoodCents };
}
