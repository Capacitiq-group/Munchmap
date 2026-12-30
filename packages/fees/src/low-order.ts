/**
 * Low-order fee.
 *
 * LOCKED RULES: R6 (600c) ONCE per order when the applicable consolidated
 * food subtotal is below R70 (7000c), excluding delivery. Applies to
 * collection and delivery (marketplace channels only). Belongs to MunchMap.
 * Non-refundable.
 */

import { LOW_ORDER_FEE_CENTS, LOW_ORDER_FEE_THRESHOLD_CENTS } from "./types.js";
import { assertNonNegativeCents } from "./money.js";

/**
 * Returns R6 (600 cents) when the consolidated pre-discount food subtotal
 * (delivery excluded) is below R70, otherwise 0. At most one low-order fee
 * per order, no matter how many participants.
 */
export function lowOrderFeeForOrder(consolidatedFoodSubtotalCents: number): number {
  assertNonNegativeCents(consolidatedFoodSubtotalCents, "consolidatedFoodSubtotalCents");
  if (consolidatedFoodSubtotalCents < LOW_ORDER_FEE_THRESHOLD_CENTS) {
    return LOW_ORDER_FEE_CENTS;
  }
  return 0;
}
