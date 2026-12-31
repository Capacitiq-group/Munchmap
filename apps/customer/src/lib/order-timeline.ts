/**
 * Order status timeline (iteration 3 §7). The orders.status select now
 * includes the pay-at-till states (awaiting_payment_at_till / paid_at_till)
 * and refunded — the timeline includes them where they apply.
 */

export interface ActiveOrderStatuses {
  readonly submitted: true;
  readonly confirmed: true;
  readonly preparing: true;
  readonly ready_for_delivery: true;
  readonly out_for_delivery: true;
  readonly ready_for_collection: true;
  readonly awaiting_payment_at_till: true;
}

/**
 * Statuses that count as an ACTIVE order on the home dashboard. Note
 * paid_at_till is not here — once the till payment is captured the order
 * moves on to preparing/completed flows.
 */
export const ACTIVE_ORDER_STATUSES: readonly string[] = [
  "submitted",
  "confirmed",
  "preparing",
  "ready_for_delivery",
  "out_for_delivery",
  "ready_for_collection",
  "awaiting_payment_at_till",
];

/** Completed-ish statuses usable for "Order again". */
export const COMPLETED_ORDER_STATUSES: readonly string[] = [
  "completed",
  "collected",
  "paid_at_till",
];

export interface TimelineStep {
  key: string;
  label: string;
  /** Whether this step applies to the order's delivery mode branch. */
}

/**
 * The ordered step list for an order given its delivery mode and the current
 * status. Steps that belong to the other fulfilment branch are omitted.
 * Pay-at-till states appear in the till branch; refunded/cancelled/disputed
 * render a terminal "problem" note instead of a timeline.
 */
export function orderTimeline(
  status: string,
  deliveryMode: string,
): { steps: Array<{ key: string; label: string; done: boolean; current: boolean }>; terminal?: string } {
  const delivered = deliveryMode !== "collection" && deliveryMode !== "none";
  const base: Array<{ key: string; label: string }> = delivered
    ? [
        { key: "submitted", label: "Order placed" },
        { key: "confirmed", label: "Confirmed" },
        { key: "preparing", label: "In the kitchen" },
        { key: "ready_for_delivery", label: "Ready for the courier" },
        { key: "out_for_delivery", label: "On the way" },
        { key: "completed", label: "Delivered" },
      ]
    : [
        { key: "submitted", label: "Order placed" },
        { key: "confirmed", label: "Confirmed" },
        { key: "preparing", label: "In the kitchen" },
        { key: "ready_for_collection", label: "Ready for collection" },
        { key: "collected", label: "Collected" },
        { key: "completed", label: "Completed" },
      ];

  // Pay-at-till inserts its two states right after "Order placed".
  if (status === "awaiting_payment_at_till" || status === "paid_at_till") {
    base.splice(
      1,
      0,
      { key: "awaiting_payment_at_till", label: "Pay at the till" },
      { key: "paid_at_till", label: "Paid at the till" },
    );
  }

  let terminal: string | undefined;
  if (status === "refunded") terminal = "Refunded";
  else if (status === "cancelled") terminal = "Cancelled";
  else if (status === "disputed") terminal = "Under dispute";
  else if (status === "draft") return { steps: [], terminal: "Draft" };

  const currentIdx = terminal ? -1 : base.findIndex((s) => s.key === status);
  return {
    steps: base.map((s, i) => ({
      key: s.key,
      label: s.label,
      done: currentIdx >= 0 && i < currentIdx,
      current: i === currentIdx,
    })),
    ...(terminal ? { terminal } : {}),
  };
}
