/**
 * Refund eligibility rules (locked, iteration 2 decisions).
 *
 * - GROUP_ORDER_COORDINATION_FEE: non-refundable EXCEPT restaurant/platform
 *   cancellation, platform error, duplicate charge, or unavailable item
 *   (pro-rata for unavailable items).
 * - LOW_ORDER_FEE (R6): non-refundable EXCEPT restaurant/platform
 *   cancellation or payment error.
 * - Delivery fee: refunded per courier rules — full when Uber failed / was
 *   never dispatched; none once delivered.
 * - Delivery processing pass-through: non-refundable by default (Paystack
 *   keeps the fee) — disclosed at checkout and in T&Cs.
 * - Food: refunded per the standard policy (full/partial).
 */

export type RefundCause =
  | "customer_initiated" // buyer's remorse / change of mind before prep
  | "restaurant_cancellation"
  | "platform_cancellation"
  | "platform_error"
  | "duplicate_charge"
  | "item_unavailable"
  | "payment_error"
  | "delivery_failed" // Uber could not complete (not delivered)
  | "delivered_dispute"; // food arrived but disputed

export type RefundableDecision = {
  refundable: boolean;
  /** share = pro-rata for unavailable items; full = whole fee. */
  portion: "full" | "share" | "none";
  reason: string;
};

export function coordinationFeeRefundDecision(cause: RefundCause): RefundableDecision {
  switch (cause) {
    case "restaurant_cancellation":
    case "platform_cancellation":
      return { refundable: true, portion: "full", reason: "restaurant/platform cancellation" };
    case "platform_error":
      return { refundable: true, portion: "full", reason: "platform error" };
    case "duplicate_charge":
      return { refundable: true, portion: "full", reason: "duplicate charge" };
    case "item_unavailable":
      return { refundable: true, portion: "share", reason: "unavailable item pro-rata" };
    default:
      return { refundable: false, portion: "none", reason: "coordination fee is non-refundable for this cause" };
  }
}

export function lowOrderFeeRefundDecision(cause: RefundCause): RefundableDecision {
  switch (cause) {
    case "restaurant_cancellation":
    case "platform_cancellation":
      return { refundable: true, portion: "full", reason: "restaurant/platform cancellation" };
    case "payment_error":
      return { refundable: true, portion: "full", reason: "payment error" };
    default:
      return { refundable: false, portion: "none", reason: "R6 low-order fee is non-refundable for this cause" };
  }
}

export function deliveryFeeRefundDecision(
  cause: RefundCause,
  opts: { delivered: boolean; uberFailed: boolean },
): RefundableDecision {
  if (opts.uberFailed && !opts.delivered) {
    return { refundable: true, portion: "full", reason: "Uber failed to deliver" };
  }
  if (opts.delivered) {
    return { refundable: false, portion: "none", reason: "delivery completed; courier rules keep the fee" };
  }
  switch (cause) {
    case "restaurant_cancellation":
    case "platform_cancellation":
    case "platform_error":
      return { refundable: true, portion: "full", reason: "order cancelled before dispatch" };
    case "item_unavailable":
      return { refundable: true, portion: "full", reason: "nothing to deliver" };
    default:
      return { refundable: false, portion: "none", reason: "courier rules for this cause" };
  }
}

export function passThroughRefundDecision(): RefundableDecision {
  return {
    refundable: false,
    portion: "none",
    reason: "delivery processing pass-through is non-refundable (Paystack keeps the fee; disclosed at checkout)",
  };
}

export function foodRefundDecision(cause: RefundCause): RefundableDecision {
  switch (cause) {
    case "customer_initiated":
    case "restaurant_cancellation":
    case "platform_cancellation":
    case "platform_error":
    case "duplicate_charge":
    case "payment_error":
    case "delivery_failed":
    case "delivered_dispute":
      return { refundable: true, portion: "full", reason: "food amount follows the standard policy" };
    case "item_unavailable":
      return { refundable: true, portion: "share", reason: "unavailable items pro-rata" };
  }
}

/**
 * Pure helper: given a cause and delivery state, what does the customer get
 * back? Used by payment-service.refundOrderPayment to build the refunds row +
 * fee_ledger adjustment records only for refundable fee lines.
 */
export function computeRefundPlan(opts: {
  cause: RefundCause;
  foodSubtotalPostDiscountCents: number;
  deliveryCents: number;
  lowOrderFeeCents: number;
  coordinationFeeCents: number;
  deliveryProcessingFeeCents: number;
  delivered?: boolean;
  uberFailed?: boolean;
}): {
  foodRefundCents: number;
  deliveryRefundCents: number;
  lowOrderFeeRefundCents: number;
  coordinationFeeRefundCents: number;
  passThroughRefundCents: number;
  totalRefundCents: number;
  decisions: Record<string, RefundableDecision>;
} {
  const delivered = opts.delivered ?? false;
  const uberFailed = opts.uberFailed ?? false;

  const food = foodRefundDecision(opts.cause);
  const delivery = deliveryFeeRefundDecision(opts.cause, { delivered, uberFailed });
  const lowOrder = lowOrderFeeRefundDecision(opts.cause);
  const coordination = coordinationFeeRefundDecision(opts.cause);
  const passThrough = passThroughRefundDecision();

  const foodRefundCents = food.refundable ? opts.foodSubtotalPostDiscountCents : 0;
  const deliveryRefundCents = delivery.refundable ? opts.deliveryCents : 0;
  const lowOrderFeeRefundCents = lowOrder.refundable ? opts.lowOrderFeeCents : 0;
  const coordinationFeeRefundCents = coordination.refundable ? opts.coordinationFeeCents : 0;
  const passThroughRefundCents = passThrough.refundable ? opts.deliveryProcessingFeeCents : 0;

  return {
    foodRefundCents,
    deliveryRefundCents,
    lowOrderFeeRefundCents,
    coordinationFeeRefundCents,
    passThroughRefundCents,
    totalRefundCents:
      foodRefundCents +
      deliveryRefundCents +
      lowOrderFeeRefundCents +
      coordinationFeeRefundCents +
      passThroughRefundCents,
    decisions: {
      food,
      delivery,
      lowOrderFee: lowOrder,
      coordinationFee: coordination,
      passThrough,
    },
  };
}
