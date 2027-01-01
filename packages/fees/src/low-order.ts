/**
 * Low-order fee.
 *
 * LOCKED RULES: R6 (600c) ONCE per order when the applicable consolidated
 * food subtotal is below R70 (7000c), excluding delivery. Applies to
 * collection and delivery (marketplace channels only). Belongs to NUMO.
 * Non-refundable.
 */

import { LOW_ORDER_FEE_CENTS, LOW_ORDER_FEE_THRESHOLD_CENTS } from "./types.js";
import { assertNonNegativeCents } from "./money.js";

/**
 * Returns R6 (600 cents) when the consolidated pre-discount food subtotal
 * (delivery excluded) is below R70, otherwise 0. At most one low-order fee
 * per order, no matter how many participants.
 */
/** @deprecated engine reads thresholds from marketConfig (computeOrderFees). Kept for ZA-seed reference. */
export function lowOrderFeeForOrder(consolidatedFoodSubtotalCents: number): number {
  assertNonNegativeCents(consolidatedFoodSubtotalCents, "consolidatedFoodSubtotalCents");
  if (consolidatedFoodSubtotalCents < LOW_ORDER_FEE_THRESHOLD_CENTS) {
    return LOW_ORDER_FEE_CENTS;
  }
  return 0;
}

// ---------------------------------------------------------------------------
// R6 apportionment across group-order participants (iteration 2 decision 4)
// ---------------------------------------------------------------------------

export interface ApportionParticipant {
  participantId: string;
  /** Pre-discount food subtotal for this participant (the payment basis). */
  preDiscountFoodSubtotalCents: number;
}

/**
 * Apportions the ONE low-order fee across participants by pre-discount food
 * share: share_i = floor(R6 × own_food / consolidated_food), integer cents,
 * remainder to the largest share (ties → first largest). The fee still
 * belongs to NUMO; the organiser is never stuck with others' share.
 */
export function apportionLowOrderFee(
  participants: ApportionParticipant[],
  lowOrderFeeCents: number,
): Map<string, number> {
  assertNonNegativeCents(lowOrderFeeCents, "lowOrderFeeCents");
  const out = new Map<string, number>();
  const consolidated = participants.reduce((s, p) => s + p.preDiscountFoodSubtotalCents, 0);
  if (participants.length === 0 || lowOrderFeeCents === 0 || consolidated <= 0) {
    for (const p of participants) out.set(p.participantId, 0);
    return out;
  }
  const entries = participants.map((p) => {
    if (p.preDiscountFoodSubtotalCents < 0) throw new Error("participant food subtotal cannot be negative");
    return { id: p.participantId, share: Math.floor((lowOrderFeeCents * p.preDiscountFoodSubtotalCents) / consolidated), food: p.preDiscountFoodSubtotalCents };
  });
  const allocated = entries.reduce((s, e) => s + e.share, 0);
  const remainder = lowOrderFeeCents - allocated;
  if (remainder > 0) {
    let largest = 0;
    for (let i = 1; i < entries.length; i++) {
      if (entries[i]!.food > entries[largest]!.food) largest = i;
    }
    entries[largest]!.share += remainder;
  }
  for (const e of entries) out.set(e.id, e.share);
  return out;
}
