/**
 * Floor + order-intake server functions (iteration 3): order detail,
 * status updates and counter/waiter till orders.
 *
 * Sits beside ops.ts with the same shape: every handler calls
 * requireMembership() (session cookie → membership) and then either reads
 * with the user's own token (rules decide) or writes with the superuser
 * client for locked collections (orders have no client update rule — they
 * are financial records).
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import { PermissionError, can, PushService, pushSenderFromEnv } from "@numo/api";
import type PocketBase from "pocketbase";
import { requireCapability, GuardError, fnError, fnOk, num, parseJson, requireMembership, str, toFnError } from "./fn-kit.js";
import { buildOrderStatusPushPayload } from "../lib/push-payload.js";

const ORDER_STATUS_TRANSITIONS: Record<string, string[]> = {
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

function canTransition(from: string, to: string): boolean {
  return (ORDER_STATUS_TRANSITIONS[from] ?? []).includes(to);
}

/**
 * Real push send for customer-facing floor events (iteration-9).
 *
 * After a successful status update the champion (ordering user) gets one
 * notification — "preparing" and "collected" only; every other status has
 * no customer copy and sends nothing. The sender comes from pushSenderFromEnv:
 * when VAPID_* env vars are unset it answers vapid_not_configured honestly
 * (logged + written to notification_log via PushService), never throws, and
 * a push failure NEVER fails the order update.
 */
async function sendOrderStatusPush(
  suPb: PocketBase,
  record: Record<string, unknown>,
  status: string,
): Promise<void> {
  const payload = buildOrderStatusPushPayload({
    status,
    orderId: String(record.id ?? ""),
    orderReference: str(record, "order_reference"),
  });
  const champion = str(record, "champion_user");
  if (!payload || !champion) return;
  try {
    const push = new PushService(suPb, pushSenderFromEnv());
    const result = await push.sendToUser(champion, `order.${status}`, payload);
    const vapidHint = process.env.VAPID_PUBLIC_KEY ? "" : " (vapid_not_configured)";
    console.log(
      `[push] order ${str(record, "order_reference") || record.id} → ${status}: sent=${result.sent} failed=${result.failed}${result.noSubscription ? " no_subscription" : vapidHint}`,
    );
  } catch (error) {
    console.warn("[push] order status push skipped:", error instanceof Error ? error.message : error);
  }
}

const MAX_ITEMS_PER_TICKET = 60;

function validateTillItems(items: unknown): { menuItemId: string; quantity: number }[] {
  if (!Array.isArray(items) || items.length === 0) {
    throw new GuardError("invalid_input", { items: "Add at least one menu item." });
  }
  if (items.length > MAX_ITEMS_PER_TICKET) {
    throw new GuardError("invalid_input", { items: "Too many lines on one ticket." });
  }
  return items.map((entry, index) => {
    if (typeof entry !== "object" || entry === null) {
      throw new GuardError("invalid_input", { [`items.${index}`]: "Invalid line." });
    }
    const item = entry as Record<string, unknown>;
    const menuItemId = str(item, "menuItemId");
    const quantity = Number(item.quantity);
    if (!menuItemId) {
      throw new GuardError("invalid_input", { [`items.${index}.menuItemId`]: "Menu item is required." });
    }
    if (!Number.isInteger(quantity) || quantity < 1 || quantity > 99) {
      throw new GuardError("invalid_input", { [`items.${index}.quantity`]: "Quantity must be 1–99." });
    }
    return { menuItemId, quantity };
  });
}

export const orderDetailFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => input as { orderId: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<import("../lib/api-types.js").OrderDetailDto>> => {
    try {
      const guard = await requireMembership();
      const order = await guard.userPb
        .collection(PB_COLLECTIONS.orders)
        .getFirstListItem(`id = "${data.orderId}" && restaurant = "${guard.restaurantId}"`, {
          expand: "delivery_job,table_session,table_session.table",
          requestKey: null,
        });
      const record = order as unknown as Record<string, unknown>;
      const itemRows = await guard.userPb
        .collection(PB_COLLECTIONS.orderItems)
        .getFullList({ filter: `order = "${data.orderId}"`, sort: "created", requestKey: null });
      const participantRows = await guard.userPb
        .collection(PB_COLLECTIONS.orderParticipants)
        .getFullList({ filter: `order = "${data.orderId}"`, sort: "created", requestKey: null });

      const participants = participantRows.map((row) => {
        const r = row as unknown as Record<string, unknown>;
        return {
          id: row.id,
          displayName: str(r, "display_name", "Guest"),
          preDiscountFoodSubtotalCents: num(r, "pre_discount_food_subtotal_cents"),
          discountAllocationCents: num(r, "discount_allocation_cents"),
          postDiscountFoodSubtotalCents: num(r, "post_discount_food_subtotal_cents"),
          coordinationFeeCents: num(r, "coordination_fee_cents"),
          lowOrderFeeShareCents: num(r, "low_order_fee_share_cents"),
          participantTotalCents: num(r, "participant_total_cents"),
        };
      });
      const participantNames = new Map(participants.map((p) => [p.id, p.displayName]));

      const items = itemRows.map((row) => {
        const r = row as unknown as Record<string, unknown>;
        return {
          id: row.id,
          name: str(r, "name"),
          quantity: num(r, "quantity", 1),
          unitPriceCents: num(r, "unit_price_cents"),
          lineTotalCents: num(r, "line_total_cents"),
          notes: str(r, "notes"),
          participantName: participantNames.get(str(r, "participant")) ?? null,
        };
      });

      const deliveryJobRecord = (order.expand?.delivery_job ?? null) as Record<string, unknown> | null;
      const deliveryMode = str(record, "delivery_mode");
      const hasDeliveryDetails = deliveryMode === "uber_direct" || deliveryMode === "restaurant_courier";

      // Waiter/QR flow: display the linked table session (the link itself is
      // written by createTillOrder when an open session exists for the table).
      const sessionRecord = (order.expand?.table_session ?? null) as Record<string, unknown> | null;
      const sessionExpand = (sessionRecord?.expand ?? null) as Record<string, unknown> | null;
      const sessionTable = (sessionExpand?.table ?? null) as Record<string, unknown> | null;
      const tableSession = sessionRecord
        ? {
            id: String(sessionRecord.id ?? ""),
            tableLabel: sessionTable ? str(sessionTable, "label") : "Unknown table",
            status: str(sessionRecord, "status"),
          }
        : null;

      return fnOk({
        id: order.id,
        orderReference: str(record, "order_reference"),
        channel: str(record, "channel"),
        status: str(record, "status"),
        paymentStatus: str(record, "payment_status"),
        paymentCollectedBy: str(record, "payment_collected_by"),
        paymentMethod: str(record, "payment_method"),
        deliveryMode,
        isGroupOrder: record.is_group_order === true,
        currency: str(record, "currency", "ZAR"),
        fees: {
          foodSubtotalPreDiscountCents: num(record, "food_subtotal_pre_discount_cents"),
          discountTotalCents: num(record, "discount_total_cents"),
          foodSubtotalPostDiscountCents: num(record, "food_subtotal_post_discount_cents"),
          deliveryCents: num(record, "delivery_cents"),
          lowOrderFeeCents: num(record, "low_order_fee_cents"),
          coordinationFeeTotalCents: num(record, "coordination_fee_total_cents"),
          feesTotalCents: num(record, "fees_total_cents"),
          creditsAppliedCents: num(record, "credits_applied_cents"),
          deliveryProcessingFeeCents: num(record, "delivery_processing_fee_cents"),
          orderTotalCents: num(record, "order_total_cents"),
        },
        submittedAt: record.submitted_at ? String(record.submitted_at) : null,
        collectionReference: str(record, "collection_reference") || null,
        tableSession,
        delivery: hasDeliveryDetails
          ? {
              contactName: str(record, "delivery_contact_name"),
              contactPhone: str(record, "delivery_contact_phone"),
              addressLine1: str(record, "delivery_address_line1"),
              suburb: str(record, "delivery_suburb"),
              city: str(record, "delivery_city"),
              notes: str(record, "delivery_notes"),
            }
          : null,
        items,
        participants,
        deliveryJob: deliveryJobRecord
          ? {
              status: str(deliveryJobRecord, "status"),
              provider: str(deliveryJobRecord, "provider"),
              trackingUrl: str(deliveryJobRecord, "tracking_url"),
            }
          : null,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      if ((error as { status?: number }).status === 404) return fnError("not_found");
      return await toFnError(error);
    }
  });

export const updateOrderStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { orderId: string; status: string; reason?: string })
  .handler(async ({ data }): Promise<import("../lib/api-types.js").FnResult<import("../lib/api-types.js").UpdateOrderStatusDto>> => {
    try {
      const guard = await requireMembership();
      // Iteration-16 §1: manual `delivered` fallback and order cancellation
      // are owner/manager only (locked register §2). All other transitions
      // are available to every portal role.
      if ((data.status === "delivered" || data.status === "cancelled") && !can(guard.role, "orders_fallback")) {
        throw new PermissionError("orders_fallback");
      }
      const order = await guard.suPb
        .collection(PB_COLLECTIONS.orders)
        .getFirstListItem(`id = "${data.orderId}" && restaurant = "${guard.restaurantId}"`, {
          requestKey: null,
        });
      const record = order as unknown as Record<string, unknown>;
      const currentStatus = str(record, "status");
      if (!canTransition(currentStatus, data.status)) {
        return fnError("invalid_status_transition", {
          status: `Cannot move an order from "${currentStatus}" to "${data.status}".`,
        });
      }
      await guard.suPb.collection(PB_COLLECTIONS.orders).update(order.id, { status: data.status });

      let adjustmentId: string | null = null;
      if (data.status === "cancelled" && ["paid", "partially_refunded"].includes(str(record, "payment_status"))) {
        const reason = (data.reason ?? "").trim() || "Cancelled by restaurant — refund due";
        const adjustment = await guard.suPb.collection(PB_COLLECTIONS.orderAdjustments).create({
          order: order.id,
          restaurant: guard.restaurantId,
          adjustment_type: "refund",
          amount_cents: num(record, "order_total_cents"),
          reason: reason.slice(0, 300),
          payload: { fromStatus: currentStatus, requestedBy: "restaurant_portal" },
          created_by: guard.userId,
        });
        adjustmentId = adjustment.id;
      }

      // Iteration-9 proof-of-path: one customer push per floor event
      // ("preparing" / "collected"). Best-effort — never fails the update.
      await sendOrderStatusPush(guard.suPb, record, data.status);

      return fnOk({ updated: true, status: data.status, adjustmentId });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      if ((error as { status?: number }).status === 404) return fnError("not_found");
      return await toFnError(error);
    }
  });

async function createTillOrder(
  channel: "COUNTER" | "WAITER",
  payload: { items: unknown; tillMethod: unknown; tableLabel?: unknown },
): Promise<import("../lib/api-types.js").FnResult<import("../lib/api-types.js").TillOrderResultDto>> {
  try {
    const guard = await requireMembership();
    const items = validateTillItems(payload.items);
    const tillMethod = str(payload as unknown as Record<string, unknown>, "tillMethod");
    if (!["till_cash", "till_card", "till_wallet", "till_other"].includes(tillMethod)) {
      return fnError("invalid_input", { tillMethod: "Choose a payment method." });
    }
    const displayName =
      channel === "COUNTER"
        ? "Counter order"
        : `Table ${str(payload as unknown as Record<string, unknown>, "tableLabel", "") || "—"}`;
    const result = await guard.deps.api.createOrder(guard.suPb, guard.userId, {
      restaurantId: guard.restaurantId,
      channel,
      isGroupOrder: false,
      participants: [
        {
          displayName,
          items: items.map((item) => ({ menuItemId: item.menuItemId, quantity: item.quantity })),
        },
      ],
      deliveryMode: "none",
      tillMethod: tillMethod as "till_cash" | "till_card" | "till_wallet" | "till_other",
    });
    let tableLabel: string | null = null;
    if (channel === "WAITER") {
      tableLabel = str(payload as unknown as Record<string, unknown>, "tableLabel") || null;
      if (tableLabel) {
        const table = await guard.suPb
          .collection(PB_COLLECTIONS.tables)
          .getFirstListItem(`restaurant = "${guard.restaurantId}" && label = "${tableLabel}"`, { requestKey: null })
          .catch(() => null);
        const openSession = table
          ? await guard.suPb
              .collection(PB_COLLECTIONS.tableSessions)
              .getFirstListItem(`table = "${(table as unknown as Record<string, unknown>).id}" && status = "open"`, { requestKey: null })
              .catch(() => null)
          : null;
        if (openSession) {
          await guard.suPb.collection(PB_COLLECTIONS.orders).update(result.orderId, {
            table_session: (openSession as unknown as Record<string, unknown>).id as string,
          });
        }
      }
    }
    return fnOk({
      orderId: result.orderId,
      orderReference: result.orderReference,
      orderTotalCents: result.totals.orderTotalCents,
      tableLabel,
    });
  } catch (error) {
    if (error instanceof GuardError) return fnError(error.code, error.details);
    return await toFnError(error);
  }
}

export const createCounterOrderFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { items: unknown; tillMethod: unknown })
  .handler(async ({ data }) => createTillOrder("COUNTER", data));

export const createWaiterOrderFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { items: unknown; tillMethod: unknown; tableLabel?: unknown })
  .handler(async ({ data }) => createTillOrder("WAITER", data));
