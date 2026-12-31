/**
 * Client-safe order status flow (iteration 3): the transition map behind the
 * accept/reject/advance buttons. Imported by both the Orders screen (button
 * rendering) and the update-order-status server function (validation).
 */

export const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
  draft: ["submitted"],
  submitted: ["confirmed", "cancelled"],
  confirmed: ["preparing", "cancelled"],
  preparing: ["ready_for_delivery", "ready_for_collection", "cancelled"],
  ready_for_delivery: ["out_for_delivery", "completed"],
  out_for_delivery: ["completed"],
  ready_for_collection: ["collected", "completed"],
  collected: ["completed"],
  awaiting_payment_at_till: ["paid_at_till", "cancelled"],
  paid_at_till: ["completed"],
  completed: [],
  cancelled: [],
  refunded: [],
  disputed: [],
};

export function canTransition(from: string, to: string): boolean {
  return (ORDER_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * The "Mark ready" target for a preparing order depends on fulfilment:
 * delivery modes go to ready_for_delivery, everything else (collection,
 * none) to ready_for_collection.
 */
export function readyStatusFor(deliveryMode: string): string {
  return deliveryMode === "uber_direct" || deliveryMode === "restaurant_courier"
    ? "ready_for_delivery"
    : "ready_for_collection";
}

export interface OrderStatusAction {
  status: string;
  label: string;
  tone: "primary" | "secondary" | "danger";
}

/** The thin action list rendered per order row / drawer. */
export function orderStatusActions(status: string, deliveryMode: string): OrderStatusAction[] {
  switch (status) {
    case "submitted":
      return [
        { status: "confirmed", label: "Accept", tone: "primary" },
        { status: "cancelled", label: "Reject", tone: "danger" },
      ];
    case "confirmed":
      return [{ status: "preparing", label: "Start preparing", tone: "primary" }];
    case "preparing":
      return [{ status: readyStatusFor(deliveryMode), label: "Mark ready", tone: "primary" }];
    case "ready_for_delivery":
      return [{ status: "completed", label: "Mark completed", tone: "secondary" }];
    case "ready_for_collection":
      return [{ status: "completed", label: "Mark completed", tone: "secondary" }];
    case "out_for_delivery":
      return [{ status: "completed", label: "Mark completed", tone: "secondary" }];
    case "awaiting_payment_at_till":
      return [{ status: "paid_at_till", label: "Paid at till", tone: "primary" }];
    case "paid_at_till":
      return [{ status: "completed", label: "Mark completed", tone: "secondary" }];
    default:
      return [];
  }
}
