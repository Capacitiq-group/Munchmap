/**
 * Group-order discount allocation.
 *
 * LOCKED RULES:
 * - One group-level discount code at launch. No stacking: one discount per
 *   order. Credits are a payment method, not a discount.
 * - The discount is allocated proportionally across participants by
 *   pre-discount food subtotal, with the integer-cent remainder going to the
 *   largest share.
 * - Each participant's allocation is stored at submission time
 *   (order_participants.discount_allocation_cents) because submitted group
 *   orders are immutable financial records.
 *
 * Delivery is never part of the discount basis: the discount applies to food
 * subtotal only.
 */

import { assertNonNegativeCents } from "./money.js";

export interface DiscountParticipant {
  participantId: string;
  preDiscountFoodSubtotalCents: number;
}

export interface DiscountAllocationLine {
  participantId: string;
  preDiscountFoodSubtotalCents: number;
  discountAllocationCents: number;
  postDiscountFoodSubtotalCents: number;
}

export function allocateGroupDiscount(
  participants: DiscountParticipant[],
  discountCents: number,
): DiscountAllocationLine[] {
  assertNonNegativeCents(discountCents, "discountCents");

  const totalFood = participants.reduce((sum, p) => sum + p.preDiscountFoodSubtotalCents, 0);
  if (participants.length === 0) {
    if (discountCents > 0) {
      throw new Error("cannot allocate a discount with no participants");
    }
    return [];
  }
  for (const p of participants) {
    if (p.preDiscountFoodSubtotalCents < 0) {
      throw new Error("participant food subtotal cannot be negative");
    }
  }
  if (totalFood <= 0) {
    throw new Error("cannot allocate a discount when total pre-discount food subtotal is zero");
  }
  if (discountCents > totalFood) {
    throw new Error("discount exceeds total pre-discount food subtotal");
  }

  // Proportional allocation, floored to integer cents.
  const lines: DiscountAllocationLine[] = participants.map((p) => {
    if (p.preDiscountFoodSubtotalCents < 0) {
      throw new Error("participant food subtotal cannot be negative");
    }
    const raw = (discountCents * p.preDiscountFoodSubtotalCents) / totalFood;
    const floored = Math.floor(raw);
    return {
      participantId: p.participantId,
      preDiscountFoodSubtotalCents: p.preDiscountFoodSubtotalCents,
      discountAllocationCents: floored,
      postDiscountFoodSubtotalCents: p.preDiscountFoodSubtotalCents - floored,
    };
  });

  // Remainder (from flooring) goes to the largest share. Ties resolve to the
  // first participant with the largest share, so the outcome is deterministic.
  const allocated = lines.reduce((sum, l) => sum + l.discountAllocationCents, 0);
  const remainder = discountCents - allocated;
  if (remainder > 0) {
    let largestIdx = 0;
    for (let i = 1; i < lines.length; i++) {
      if (lines[i]!.preDiscountFoodSubtotalCents > lines[largestIdx]!.preDiscountFoodSubtotalCents) {
        largestIdx = i;
      }
    }
    const target = lines[largestIdx]!;
    target.discountAllocationCents += remainder;
    target.postDiscountFoodSubtotalCents -= remainder;
  }

  return lines;
}

/**
 * Convenience: allocate a single-order discount (one participant gets the
 * whole discount). Useful for marketplace single orders so the fee basis is
 * always the post-discount food subtotal.
 */
export function allocateSingleDiscount(
  participantId: string,
  preDiscountFoodSubtotalCents: number,
  discountCents: number,
): DiscountAllocationLine[] {
  return allocateGroupDiscount(
    [{ participantId, preDiscountFoodSubtotalCents }],
    discountCents,
  );
}
