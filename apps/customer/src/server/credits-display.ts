/**
 * Credits + card offset DISPLAY helper (iteration 3 §7 receipts / §5
 * checkout): Numo Credits offset NUMO's share FIRST — fees, then
 * delivery, then food — using allocateCreditsToShares from @numo/api.
 *
 * SERVER-SIDE ONLY module (imports the @numo/api barrel which pulls
 * node:crypto): the receipt/checkout server functions compute these display
 * lines and hand them to the client already-labelled; the client bundle
 * never imports the api barrel.
 */
import { allocateCreditsToShares } from "@numo/api";

export interface CreditOffsetLine {
  label: string;
  cents: number;
}

/**
 * Builds the labelled "Numo Credits applied — ..." lines for a receipt or
 * the checkout total, following the locked fees-first allocation. Lines with
 * a zero allocation are omitted; an empty list means no credits applied.
 */
export function creditOffsetLines(input: {
  creditsAppliedCents: number;
  numoFeesCents: number;
  deliveryCents: number;
  foodSubtotalCents: number;
  /** Delivery route; restaurant-courier/collection orders carry no delivery for allocation display. */
  deliveryMode?: string;
}): CreditOffsetLine[] {
  const total = Math.max(0, Math.floor(input.creditsAppliedCents));
  if (total <= 0) return [];
  // Only Uber Direct marketplace delivery is a NUMO share; collection
  // and restaurant-courier delivery never receive credit allocation here.
  const deliveryForAllocation =
    input.deliveryMode === "uber_direct" ? Math.max(0, Math.floor(input.deliveryCents)) : 0;
  const allocation = allocateCreditsToShares({
    creditsAppliedCents: total,
    numoFeesCents: Math.max(0, Math.floor(input.numoFeesCents)),
    deliveryCents: deliveryForAllocation,
    foodSubtotalCents: Math.max(0, Math.floor(input.foodSubtotalCents)),
  });
  const lines: CreditOffsetLine[] = [];
  if (allocation.appliedToFeesCents > 0) {
    lines.push({ label: "Numo Credits applied — fees", cents: -allocation.appliedToFeesCents });
  }
  if (deliveryForAllocation > 0 && allocation.appliedToDeliveryCents > 0) {
    lines.push({ label: "Numo Credits applied — delivery", cents: -allocation.appliedToDeliveryCents });
  }
  if (allocation.appliedToFoodCents > 0) {
    lines.push({ label: "Numo Credits applied — food", cents: -allocation.appliedToFoodCents });
  }
  return lines;
}
