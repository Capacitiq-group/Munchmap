/**
 * Group-order coordination fee.
 *
 * LOCKED RULES: per participant, based on that participant's POST-discount
 * food subtotal (delivery excluded):
 *   <  R80 (8000c)   -> R3 (300c)
 *   R80–R120 incl.   -> R4 (400c)
 *   >  R120 (12000c) -> R5 (500c)
 * Applies only to group orders. Belongs to MunchMap.
 */

import {
  COORDINATION_FEE_TIERS,
  COORDINATION_THRESHOLDS,
} from "./types.js";
import { assertNonNegativeCents } from "./money.js";

/**
 * Coordination fee for one participant's post-discount food subtotal.
 * Pure function; throws on non-integer/negative input.
 */
export function coordinationFeeForParticipant(
  postDiscountFoodSubtotalCents: number,
): number {
  assertNonNegativeCents(postDiscountFoodSubtotalCents, "postDiscountFoodSubtotalCents");
  if (postDiscountFoodSubtotalCents < COORDINATION_THRESHOLDS.R80_CENTS) {
    return COORDINATION_FEE_TIERS.BELOW_R80_CENTS;
  }
  if (postDiscountFoodSubtotalCents <= COORDINATION_THRESHOLDS.R120_CENTS) {
    return COORDINATION_FEE_TIERS.R80_TO_R120_CENTS;
  }
  return COORDINATION_FEE_TIERS.ABOVE_R120_CENTS;
}
