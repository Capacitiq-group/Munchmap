/**
 * Push payload builder for order-status events (iteration-9, pure).
 *
 * The restaurant portal sends ONE real push per customer-relevant floor
 * event today: "preparing" and "collected". The shape mirrors services/api
 * PushPayload structurally (title/body/tag/url/actions) without importing
 * the server-only package into a browser-shared lib.
 */

export interface OrderStatusPushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  actions?: Array<{ action: string; title: string }>;
}

export interface OrderStatusPushInput {
  status: string;
  orderId: string;
  /** Human order reference (e.g. "MM-4F2K"); falls back to "Your order". */
  orderReference?: string | null;
}

/** The customer-facing URL both payloads deep-link to. */
export const ORDER_STATUS_URL = "/order-status";

/**
 * Maps a floor status flip to its push payload. Returns null for statuses
 * with no customer push copy — the caller skips the send entirely (no log
 * noise, no notification_log row).
 */
export function buildOrderStatusPushPayload(input: OrderStatusPushInput): OrderStatusPushPayload | null {
  const reference = (input.orderReference ?? "").trim();
  const label = reference || "Your order";
  switch (input.status) {
    case "preparing":
      return {
        title: "MunchMap",
        body: reference ? `Order ${label} is being prepared.` : "Your order is being prepared.",
        tag: `order-${input.orderId}-preparing`,
        url: ORDER_STATUS_URL,
        actions: [{ action: "track", title: "Track order" }],
      };
    case "collected":
      return {
        title: "MunchMap",
        body: reference ? `Order ${label} collected — enjoy! Rate it in My orders.` : "Your order was collected — enjoy!",
        tag: `order-${input.orderId}-collected`,
        url: ORDER_STATUS_URL,
      };
    default:
      return null;
  }
}
