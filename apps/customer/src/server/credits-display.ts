/**
 * Credits + card offset DISPLAY helper (iteration 3 §7 receipts / §5
 * checkout): Munch Credits offset MunchMap's share FIRST — fees, then
 * delivery, then food — using allocateCreditsToShares from @munchmap/api.
 *
 * SERVER-SIDE ONLY module (imports the @munchmap/api barrel which pulls
 * node:crypto): the receipt/checkout server functions compute these display
 * lines and hand them to the client already-labelled; the client bundle
 * never imports the api barrel.
 */
import { allocateCreditsToShares } from "@munchmap/api";

export interface CreditOffsetLine {
  label: string;
  cents: number;
}

/**
 * Builds the labelled "Munch Credits applied — ..." lines for a receipt or
 * the checkout total, following the locked fees-first allocation. Lines with
 * a zero allocation are omitted; an empty list means no credits applied.
 */
export function creditOffsetLines(input: {
  creditsAppliedCents: number;
  munchmapFeesCents: number;
  deliveryCents: number;
  foodSubtotalCents: number;
  /** Delivery route; restaurant-courier/collection orders carry no delivery for allocation display. */
  deliveryMode?: string;
}): CreditOffsetLine[] {
  const total = Math.max(0, Math.floor(input.creditsAppliedCents));
  if (total <= 0) return [];
  // Only Uber Direct marketplace delivery is a MunchMap share; collection
  // and restaurant-courier delivery never receive credit allocation here.
  const deliveryForAllocation =
    input.deliveryMode === "uber_direct" ? Math.max(0, Math.floor(input.deliveryCents)) : 0;
  const allocation = allocateCreditsToShares({
    creditsAppliedCents: total,
    munchmapFeesCents: Math.max(0, Math.floor(input.munchmapFeesCents)),
    deliveryCents: deliveryForAllocation,
    foodSubtotalCents: Math.max(0, Math.floor(input.foodSubtotalCents)),
  });
  const lines: CreditOffsetLine[] = [];
  if (allocation.appliedToFeesCents > 0) {
    lines.push({ label: "Munch Credits applied — fees", cents: -allocation.appliedToFeesCents });
  }
  if (deliveryForAllocation > 0 && allocation.appliedToDeliveryCents > 0) {
    lines.push({ label: "Munch Credits applied — delivery", cents: -allocation.appliedToDeliveryCents });
  }
  if (allocation.appliedToFoodCents > 0) {
    lines.push({ label: "Munch Credits applied — food", cents: -allocation.appliedToFoodCents });
  }
  return lines;
}
