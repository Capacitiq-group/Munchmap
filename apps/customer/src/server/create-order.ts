/**
 * Checkout server function — the ONLY path to order creation.
 *
 * The client submits ONLY menuItemId + quantity (+ fulfilment and, for
 * delivery, address fields). Prices, fees, discounts and totals are
 * resolved by services/api createOrder on the server. This fixes the
 * source system's bugs where the browser computed fees and posted prices.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  createOrder,
  getPaystackConfig,
  getPocketbaseEnv,
  OrderValidationError,
} from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import type { OrderChannel, DeliveryMode } from "@munchmap/types";

const inputSchema = z.object({
  restaurantId: z.string().min(1),
  fulfillment: z.enum(["delivery", "collection"]),
  items: z
    .array(
      z.object({
        menuItemId: z.string().min(1),
        quantity: z.number().int().min(1).max(99),
        notes: z.string().max(300).optional(),
      }),
    )
    .min(1),
  delivery: z
    .object({
      contactName: z.string().min(1).max(120),
      contactPhone: z.string().min(1).max(32),
      addressLine1: z.string().min(1).max(200),
      suburb: z.string().max(120).optional(),
      city: z.string().min(1).max(120),
      notes: z.string().max(300).optional(),
    })
    .optional(),
  discountCode: z.string().max(40).optional(),
  creditsToApplyCents: z.number().int().min(0).optional(),
  /** Live Uber Direct quote (shape per @munchmap/api UberQuote). */
  deliveryQuote: z
    .object({
      quote_id: z.string().min(1),
      fee_cents: z.number().int().min(0),
      eta_minutes: z.number().int().min(0),
      expires_at: z.string().min(1),
      deliverable: z.boolean(),
    })
    .optional(),
  token: z.string().optional(),
});

export type CreateOrderRequest = z.infer<typeof inputSchema>;

export interface CreateOrderOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  fieldErrors?: Record<string, string>;
  orderId?: string;
  orderReference?: string;
  collectionReference?: string;
  totals?: {
    foodSubtotalPreDiscountCents: number;
    discountTotalCents: number;
    foodSubtotalPostDiscountCents: number;
    deliveryCents: number;
    lowOrderFeeCents: number;
    coordinationFeeTotalCents: number;
    feesTotalCents: number;
    creditsAppliedCents: number;
    deliveryProcessingFeeCents: number;
    orderTotalCents: number;
  };
  paystackSplit?: {
    subaccountAmountCents: number;
    mainAccountAmountCents: number;
    chargeCents: number;
  } | null;
  /** Separate checkout line: "Payment processing fee (delivery)" + disclosure. */
  passThrough?: {
    passThroughCents: number;
    checkoutLineLabel: string;
    disclosureText: string;
  } | null;
  /** True when Paystack is in mock mode (no live charge was made). */
  mockPayment: boolean;
  /** Live-mode only: where the hosted payment would redirect. */
  payRedirectNote?: string;
}

/** Resolves the channel/delivery mode from the restaurant's own config. */
function resolveChannelAndMode(
  fulfillment: "delivery" | "collection",
  restaurantDeliveryMode: string,
): { channel: OrderChannel; deliveryMode: DeliveryMode } {
  if (fulfillment === "collection") {
    return { channel: "MARKETPLACE_COLLECTION", deliveryMode: "collection" };
  }
  const deliveryMode: DeliveryMode =
    restaurantDeliveryMode === "restaurant_courier" ? "restaurant_courier" : "uber_direct";
  return { channel: "MARKETPLACE_DELIVERY", deliveryMode };
}

export const createOrderFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<CreateOrderOutcome> => {
    const mockPayment = getPaystackConfig().mock;
    try {
      const env = getPocketbaseEnv();

      // Verify the caller when a token is supplied (guest checkout allowed).
      // PocketBase relation fields reject null, so guests carry "" — the
      // order simply has no champion_user and never appears in order lists.
      let actorUserId: string = "";
      if (data.token) {
        const userPb = createUserClient(env, data.token);
        const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
        if (!auth) {
          return { ok: false, code: "not_authenticated", message: "Session expired — sign in again.", mockPayment };
        }
        actorUserId = auth.record.id;
      }

      const pb = await getSuperuserClient(env);
      const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(data.restaurantId, {
        requestKey: null,
      });
      const { channel, deliveryMode } = resolveChannelAndMode(
        data.fulfillment,
        String(restaurant.delivery_mode ?? "collection"),
      );

      const result = await createOrder(pb, actorUserId, {
        restaurantId: data.restaurantId,
        channel,
        isGroupOrder: false,
        participants: [
          {
            displayName: actorUserId ? "Customer" : "Guest",
            items: data.items.map((i) => ({
              menuItemId: i.menuItemId,
              quantity: i.quantity,
              ...(i.notes ? { notes: i.notes } : {}),
            })),
          },
        ],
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
                ...(data.delivery.notes ? { notes: data.delivery.notes } : {}),
              },
            }
          : {}),
        ...(data.creditsToApplyCents ? { creditsToApplyCents: data.creditsToApplyCents } : {}),
        ...(data.deliveryQuote ? { deliveryQuote: data.deliveryQuote } : {}),
        // Checkout estimate method for the delivery pass-through line.
        paymentMethodHint: "card" as const,
      });

      return {
        ok: true,
        orderId: result.orderId,
        orderReference: result.orderReference,
        collectionReference: result.collectionReference,
        totals: result.totals,
        paystackSplit: result.paystackSplit,
        ...(result.passThrough ? { passThrough: result.passThrough } : {}),
        mockPayment,
        ...(mockPayment
          ? {}
          : {
              payRedirectNote:
                "Live mode: the customer would now be redirected to Paystack's hosted checkout for this charge.",
            }),
      };
    } catch (err) {
      if (err instanceof OrderValidationError) {
        return {
          ok: false,
          code: err.code,
          message: err.code,
          ...(err.fieldErrors ? { fieldErrors: err.fieldErrors } : {}),
          mockPayment,
        };
      }
      return { ok: false, code: "order_failed", message: String(err instanceof Error ? err.message : err), mockPayment };
    }
  });
