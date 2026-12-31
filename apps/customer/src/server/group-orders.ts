/**
 * Group orders (iteration 3 §6, THIN): the restaurant page creates a draft
 * order (status=draft, is_group_order) and shares its link. Participants add
 * items against their display name; each sees their own running total.
 * Submit aggregates every participant's items and calls services/api
 * createOrder, which apportions the R6 low-order fee (R6 apportionment) —
 * the per-participant shares come back from order_participants and are
 * displayed. The draft order is deleted after a successful submit.
 *
 * The shareable URL acts as the secret (thin launch behaviour, documented);
 * submitting additionally requires a signed-in champion.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createOrder,
  getPocketbaseEnv,
  OrderValidationError,
} from "@munchmap/api";
import type { OrderChannel, DeliveryMode } from "@munchmap/types";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { absoluteFileUrl } from "../lib/restaurant-mapper";

const DRAFT_STATUSES = ["draft"] as const;

// ------------------------------------------------------------- create draft

const createDraftSchema = z.object({
  restaurantId: z.string().min(1).max(30),
  token: z.string().min(1),
  displayName: z.string().min(1).max(120),
});

export interface GroupDraftOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  orderId?: string;
}

function generateGroupReference(): string {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  let out = "";
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return `GRP-${out}`;
}

export const createGroupOrderDraftFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createDraftSchema.parse(input))
  .handler(async ({ data }): Promise<GroupDraftOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { ok: false, code: "not_authenticated", message: "Sign in to start a group order." };

    const pb = await getSuperuserClient(env);
    const restaurant = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getOne(data.restaurantId, { requestKey: null })
      .catch(() => null);
    if (!restaurant) return { ok: false, code: "restaurant_not_found", message: "Restaurant not found." };
    if (!restaurant.group_order_enabled) {
      return { ok: false, code: "group_order_disabled", message: "This restaurant has group orders turned off." };
    }
    if (restaurant.status !== "active") {
      return { ok: false, code: "restaurant_not_live", message: "Restaurant is not live." };
    }

    const draft = await pb.collection(PB_COLLECTIONS.orders).create({
      restaurant: data.restaurantId,
      champion_user: auth.record.id,
      order_reference: generateGroupReference(),
      channel: "MARKETPLACE_COLLECTION",
      status: "draft",
      payment_status: "not_required",
      payment_collected_by: "munchmap_paystack",
      payment_method: "none",
      delivery_mode: "collection",
      is_group_order: true,
      currency: "ZAR",
    });
    await pb.collection(PB_COLLECTIONS.orderParticipants).create({
      order: draft.id,
      restaurant: data.restaurantId,
      user: auth.record.id,
      display_name: data.displayName.slice(0, 120),
    });
    return { ok: true, orderId: String(draft.id) };
  });

// ------------------------------------------------------------- read state

const stateSchema = z.object({ orderId: z.string().min(1).max(30) });

export interface GroupOrderParticipantState {
  participantId: string;
  displayName: string;
  items: Array<{ id: string; name: string; quantity: number; unitPriceCents: number; lineTotalCents: number }>;
  runningTotalCents: number;
}

export interface GroupOrderState {
  ok: boolean;
  code?: string;
  message?: string;
  orderId: string;
  status: string;
  restaurant: {
    id: string;
    name: string;
    slug: string;
    logoUrl?: string;
    estimatedPreparationMinutes: number;
  };
  participants: GroupOrderParticipantState[];
  menu: Array<{ id: string; name: string; priceCents: number; description: string; categoryName: string }>;
}

export const groupOrderStateFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => stateSchema.parse(input))
  .handler(async ({ data }): Promise<GroupOrderState> => {
    const pb = await getSuperuserClient(getPocketbaseEnv());
    const empty: GroupOrderState = {
      ok: false,
      code: "not_found",
      message: "This group order link is not valid.",
      orderId: data.orderId,
      status: "",
      restaurant: { id: "", name: "", slug: "", estimatedPreparationMinutes: 0 },
      participants: [],
      menu: [],
    };
    const order = await pb
      .collection(PB_COLLECTIONS.orders)
      .getOne(data.orderId, { expand: "restaurant", requestKey: null })
      .catch(() => null);
    if (!order || !DRAFT_STATUSES.includes(String(order.status) as "draft")) return empty;

    const restaurant = order.expand?.restaurant;
    const categories = await pb.collection(PB_COLLECTIONS.menuCategories).getFullList({
      filter: `restaurant = "${String(order.restaurant)}" && is_active = true`,
      sort: "display_order",
      requestKey: null,
    });
    const menuRows = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({
      filter: `restaurant = "${String(order.restaurant)}" && is_available = true`,
      requestKey: null,
    });
    const categoryName = new Map(categories.map((c) => [String(c.id), String(c.name)]));

    const participants = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    const itemRows = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });

    return {
      ok: true,
      orderId: String(order.id),
      status: String(order.status ?? "draft"),
      restaurant: {
        id: String(order.restaurant ?? ""),
        name: String(restaurant?.name ?? "Restaurant"),
        slug: String(restaurant?.slug ?? ""),
        logoUrl: restaurant?.logo
          ? absoluteFileUrl(PB_COLLECTIONS.restaurants, String(restaurant.id), String(restaurant.logo))
          : undefined,
        estimatedPreparationMinutes: Number(restaurant?.estimated_preparation_minutes ?? 0),
      },
      participants: participants.map((p) => {
        const mine = itemRows.filter((i) => String(i.participant ?? "") === String(p.id));
        return {
          participantId: String(p.id),
          displayName: String(p.display_name ?? "Participant"),
          items: mine.map((i) => ({
            id: String(i.id),
            name: String(i.name ?? ""),
            quantity: Number(i.quantity ?? 0),
            unitPriceCents: Number(i.unit_price_cents ?? 0),
            lineTotalCents: Number(i.line_total_cents ?? 0),
          })),
          runningTotalCents: mine.reduce((sum, i) => sum + Number(i.line_total_cents ?? 0), 0),
        };
      }),
      menu: menuRows.map((m) => ({
        id: String(m.id),
        name: String(m.name ?? ""),
        priceCents: Number(m.price_cents ?? 0),
        description: String(m.description ?? ""),
        categoryName: categoryName.get(String(m.category ?? "")) ?? "Menu",
      })),
    };
  });

// ------------------------------------------------------------ add items

const addItemSchema = z.object({
  orderId: z.string().min(1).max(30),
  displayName: z.string().min(1).max(120),
  menuItemId: z.string().min(1).max(30),
  quantity: z.number().int().min(1).max(20),
});

export interface GroupAddItemOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  runningTotalCents?: number;
}

export const addGroupOrderItemFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => addItemSchema.parse(input))
  .handler(async ({ data }): Promise<GroupAddItemOutcome> => {
    const pb = await getSuperuserClient(getPocketbaseEnv());
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(data.orderId, { requestKey: null }).catch(() => null);
    if (!order || String(order.status) !== "draft") {
      return { ok: false, code: "not_found", message: "This group order is closed." };
    }
    const item = await pb
      .collection(PB_COLLECTIONS.menuItems)
      .getOne(data.menuItemId, { requestKey: null })
      .catch(() => null);
    if (!item || String(item.restaurant) !== String(order.restaurant)) {
      return { ok: false, code: "unknown_menu_item", message: "That item is not on this menu." };
    }
    if (item.is_available === false) {
      return { ok: false, code: "item_unavailable", message: "That item is unavailable." };
    }

    // Find-or-create the participant row keyed by display name (thin model).
    const existing = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    const name = data.displayName.trim().slice(0, 120);
    const found = existing.find((p) => String(p.display_name ?? "").toLowerCase() === name.toLowerCase());
    const participant = found
      ? found
      : await pb.collection(PB_COLLECTIONS.orderParticipants).create({
          order: order.id,
          restaurant: order.restaurant,
          display_name: name,
        });

    const unit = Number(item.price_cents ?? 0);
    await pb.collection(PB_COLLECTIONS.orderItems).create({
      order: order.id,
      restaurant: order.restaurant,
      menu_item: item.id,
      participant: participant.id,
      name: String(item.name ?? ""),
      unit_price_cents: unit,
      quantity: data.quantity,
      line_total_cents: unit * data.quantity,
      notes: "",
    });
    const mine = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${order.id}" && participant = "${participant.id}"`,
      requestKey: null,
    });
    return { ok: true, runningTotalCents: mine.reduce((sum, i) => sum + Number(i.line_total_cents ?? 0), 0) };
  });

// ---------------------------------------------------------------- submit

const submitSchema = z.object({
  orderId: z.string().min(1).max(30),
  token: z.string().min(1),
  fulfillment: z.enum(["delivery", "collection"]),
  delivery: z
    .object({
      contactName: z.string().min(1).max(120),
      contactPhone: z.string().min(1).max(32),
      addressLine1: z.string().min(1).max(200),
      city: z.string().min(1).max(120),
      suburb: z.string().max(120).optional(),
    })
    .optional(),
  discountCode: z.string().max(40).optional(),
  creditsToApplyCents: z.number().int().min(0).optional(),
  deliveryQuote: z
    .object({
      quote_id: z.string().min(1),
      fee_cents: z.number().int().min(0),
      eta_minutes: z.number().int().min(0),
      expires_at: z.string().min(1),
      deliverable: z.boolean(),
    })
    .optional(),
});

export interface ParticipantShare {
  displayName: string;
  postDiscountFoodSubtotalCents: number;
  coordinationFeeCents: number;
  lowOrderFeeShareCents: number;
  participantTotalCents: number;
}

export interface GroupSubmitOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  orderReference?: string;
  orderTotalCents?: number;
  /** R6 apportionment etc. per participant, straight from order_participants. */
  shares?: ParticipantShare[];
}

export const submitGroupOrderFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => submitSchema.parse(input))
  .handler(async ({ data }): Promise<GroupSubmitOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { ok: false, code: "not_authenticated", message: "Sign in to submit a group order." };

    const pb = await getSuperuserClient(env);
    const order = await pb
      .collection(PB_COLLECTIONS.orders)
      .getOne(data.orderId, { expand: "restaurant", requestKey: null })
      .catch(() => null);
    if (!order) return { ok: false, code: "not_found", message: "This group order link is not valid." };
    if (String(order.status) !== "draft") {
      return { ok: false, code: "not_found", message: "This group order was already submitted." };
    }

    const participants = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    const itemRows = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });

    const withItems = participants
      .map((p) => ({
        record: p,
        items: itemRows
          .filter((i) => String(i.participant ?? "") === String(p.id))
          .map((i) => ({
            menuItemId: String(i.menu_item ?? ""),
            quantity: Number(i.quantity ?? 0),
          })),
      }))
      .filter((p) => p.items.length > 0);
    if (withItems.length === 0) {
      return { ok: false, code: "empty_cart", message: "Nobody has added anything yet." };
    }

    const restaurantId = String(order.restaurant);
    const restaurant = order.expand?.restaurant;
    const deliveryMode: DeliveryMode =
      data.fulfillment === "collection"
        ? "collection"
        : String(restaurant?.delivery_mode ?? "") === "restaurant_courier"
          ? "restaurant_courier"
          : "uber_direct";
    const channel: OrderChannel = data.fulfillment === "collection" ? "MARKETPLACE_COLLECTION" : "MARKETPLACE_DELIVERY";

    try {
      const result = await createOrder(pb, auth.record.id, {
        restaurantId,
        channel,
        isGroupOrder: true,
        participants: withItems.map((p) => ({
          displayName: String(p.record.display_name ?? "Participant"),
          items: p.items,
        })),
        ...(data.discountCode ? { discountCode: data.discountCode } : {}),
        deliveryMode,
        ...(data.fulfillment === "delivery" && data.delivery
          ? {
              delivery: {
                contactName: data.delivery.contactName,
                contactPhone: data.delivery.contactPhone,
                addressLine1: data.delivery.addressLine1,
                city: data.delivery.city,
                ...(data.delivery.suburb ? { suburb: data.delivery.suburb } : {}),
              },
            }
          : {}),
        ...(data.creditsToApplyCents ? { creditsToApplyCents: data.creditsToApplyCents } : {}),
        ...(data.deliveryQuote ? { deliveryQuote: data.deliveryQuote } : {}),
      });

      // Per-participant shares (R6 apportionment) from the new order.
      const shareRows = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
        filter: `order = "${result.orderId}"`,
        requestKey: null,
      });

      // Retire the draft (its items were priced into the real order).
      for (const p of withItems) {
        const draftItems = itemRows.filter((i) => String(i.participant ?? "") === String(p.record.id));
        for (const di of draftItems) {
          await pb.collection(PB_COLLECTIONS.orderItems).delete(String(di.id)).catch(() => undefined);
        }
        await pb.collection(PB_COLLECTIONS.orderParticipants).delete(String(p.record.id)).catch(() => undefined);
      }
      await pb.collection(PB_COLLECTIONS.orders).delete(String(order.id)).catch(() => undefined);

      return {
        ok: true,
        orderReference: result.orderReference,
        orderTotalCents: result.totals.orderTotalCents,
        shares: shareRows.map((s) => ({
          displayName: String(s.display_name ?? "Participant"),
          postDiscountFoodSubtotalCents: Number(s.post_discount_food_subtotal_cents ?? 0),
          coordinationFeeCents: Number(s.coordination_fee_cents ?? 0),
          lowOrderFeeShareCents: Number(s.low_order_fee_share_cents ?? 0),
          participantTotalCents: Number(s.participant_total_cents ?? 0),
        })),
      };
    } catch (err) {
      if (err instanceof OrderValidationError) {
        return { ok: false, code: err.code, message: err.code };
      }
      return { ok: false, code: "order_failed", message: err instanceof Error ? err.message : "Order failed." };
    }
  });
