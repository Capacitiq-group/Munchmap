/**
 * Order receipts for /order-status (iteration 3 §7): line items + fee
 * breakdown for an order the caller owns (champion or participant).
 *
 * order_items/order_participants are NOT customer-readable (their list rules
 * only admit restaurant members), so receipts go through this server
 * function with ownership enforced server-side.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { creditOffsetLines, type CreditOffsetLine } from "./credits-display";

const inputSchema = z.object({
  orderId: z.string().min(1).max(30),
  token: z.string().min(1),
});

export interface ReceiptLineItem {
  id: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  notes: string;
  menuItemId: string;
  participantId: string;
  participantName: string;
}

export interface OrderReceipt {
  ok: boolean;
  code?: string;
  message?: string;
  orderReference: string;
  restaurantId: string;
  restaurantName: string;
  restaurantSlug: string;
  status: string;
  deliveryMode: string;
  collectionReference: string;
  feeLines: {
    foodSubtotalPreDiscountCents: number;
    discountTotalCents: number;
    deliveryCents: number;
    lowOrderFeeCents: number;
    coordinationFeeTotalCents: number;
    deliveryProcessingFeeCents: number;
    creditsAppliedCents: number;
    orderTotalCents: number;
  };
  creditOffsetLines: CreditOffsetLine[];
  items: ReceiptLineItem[];
  submittedAt: string;
}

function receiptFailure(code: string, message: string): OrderReceipt {
  return {
    ok: false,
    code,
    message,
    orderReference: "",
    restaurantId: "",
    restaurantName: "",
    restaurantSlug: "",
    status: "",
    deliveryMode: "collection",
    collectionReference: "",
    feeLines: {
      foodSubtotalPreDiscountCents: 0,
      discountTotalCents: 0,
      deliveryCents: 0,
      lowOrderFeeCents: 0,
      coordinationFeeTotalCents: 0,
      deliveryProcessingFeeCents: 0,
      creditsAppliedCents: 0,
      orderTotalCents: 0,
    },
    creditOffsetLines: [],
    items: [],
    submittedAt: "",
  };
}

export const orderReceiptFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<OrderReceipt> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return receiptFailure("not_authenticated", "Sign in to view receipts.");

    const pb = await getSuperuserClient(env);
    const order = await pb
      .collection(PB_COLLECTIONS.orders)
      .getOne(data.orderId, { expand: "restaurant", requestKey: null })
      .catch(() => null);
    if (!order) return receiptFailure("order_not_found", "Order not found.");

    const isChampion = order.champion_user && String(order.champion_user) === auth.record.id;
    const participantRows = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    const ownsAsParticipant = participantRows.some((p) => String(p.user ?? "") === auth.record.id);
    if (!isChampion && !ownsAsParticipant) {
      return receiptFailure("forbidden", "This order is not yours.");
    }

    const itemRows = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    const participantName = new Map(participantRows.map((p) => [String(p.id), String(p.display_name ?? "Participant")]));

    const creditsAppliedCents = Number(order.credits_applied_cents ?? 0);
    const deliveryMode = String(order.delivery_mode ?? "collection");

    return {
      ok: true,
      orderReference: String(order.order_reference ?? ""),
      restaurantId: String(order.restaurant ?? ""),
      restaurantName: String(order.expand?.restaurant?.name ?? "Restaurant"),
      restaurantSlug: String(order.expand?.restaurant?.slug ?? ""),
      status: String(order.status ?? ""),
      deliveryMode,
      collectionReference: String(order.collection_reference ?? ""),
      feeLines: {
        foodSubtotalPreDiscountCents: Number(order.food_subtotal_pre_discount_cents ?? 0),
        discountTotalCents: Number(order.discount_total_cents ?? 0),
        deliveryCents: Number(order.delivery_cents ?? 0),
        lowOrderFeeCents: Number(order.low_order_fee_cents ?? 0),
        coordinationFeeTotalCents: Number(order.coordination_fee_total_cents ?? 0),
        deliveryProcessingFeeCents: Number(order.delivery_processing_fee_cents ?? 0),
        creditsAppliedCents,
        orderTotalCents: Number(order.order_total_cents ?? 0),
      },
      // Fees-first credits allocation display (allocateCreditsToShares).
      creditOffsetLines: creditOffsetLines({
        creditsAppliedCents,
        munchmapFeesCents: Number(order.fees_total_cents ?? 0),
        deliveryCents: Number(order.delivery_cents ?? 0),
        foodSubtotalCents: Number(order.food_subtotal_post_discount_cents ?? 0),
        deliveryMode,
      }),
      items: itemRows.map((i) => ({
        id: String(i.id),
        name: String(i.name ?? ""),
        quantity: Number(i.quantity ?? 0),
        unitPriceCents: Number(i.unit_price_cents ?? 0),
        lineTotalCents: Number(i.line_total_cents ?? 0),
        notes: String(i.notes ?? ""),
        menuItemId: String(i.menu_item ?? ""),
        participantId: String(i.participant ?? ""),
        participantName: participantName.get(String(i.participant ?? "")) ?? "Participant",
      })),
      submittedAt: String(order.submitted_at ?? ""),
    };
  });
