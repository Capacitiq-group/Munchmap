/**
 * Counter-side collection verification — PUBLIC (unauthenticated), ported
 * from the source system. The reference + status check happens HERE on the
 * server (superuser client); the collection_reference is never exposed
 * through public PocketBase rules, so there is no client-side equivalent.
 *
 * Rate-limited in-memory per order id + caller IP (see collect-limiter.ts).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getRequest } from "@tanstack/react-start/server";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, getSuperuserClient } from "@munchmap/types";
import { consumeCollectionAttempt } from "./collect-limiter";

const inputSchema = z.object({
  orderId: z.string().min(1),
  code: z.string().min(4).max(20),
});

export interface CollectionPreview {
  ok: boolean;
  code?: string;
  message?: string;
  orderReference?: string;
  restaurantName?: string;
  status?: string;
  items?: Array<{ name: string; quantity: number; lineTotalCents: number }>;
  orderTotalCents?: number;
  alreadyCollected?: boolean;
}

function clientIp(): string {
  try {
    const request = getRequest();
    return (
      request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ??
      request.headers.get("x-real-ip") ??
      "unknown"
    );
  } catch {
    return "unknown";
  }
}

function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Loads the order + items preview for the public collection page. */
export const collectionPreviewFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<CollectionPreview> => {
    const limit = consumeCollectionAttempt(`preview:${data.orderId}:${clientIp()}`);
    if (!limit.allowed) {
      return { ok: false, code: "rate_limited", message: `Too many attempts — retry in ${limit.retryAfterSeconds}s.` };
    }
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(data.orderId, {
      expand: "restaurant",
      requestKey: null,
    });
    if (!order) return { ok: false, code: "order_not_found", message: "Order not found." };
    if (normalizeCode(data.code) !== String(order.collection_reference ?? "")) {
      return { ok: false, code: "invalid_code", message: "This code does not match the order." };
    }
    const items = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${order.id}"`,
      requestKey: null,
    });
    return {
      ok: true,
      orderReference: String(order.order_reference ?? ""),
      restaurantName: String(order.expand?.restaurant?.name ?? "Restaurant"),
      status: String(order.status ?? ""),
      orderTotalCents: Number(order.order_total_cents ?? 0),
      alreadyCollected: order.status === "collected" || order.status === "completed",
      items: items.map((i) => ({
        name: String(i.name ?? ""),
        quantity: Number(i.quantity ?? 0),
        lineTotalCents: Number(i.line_total_cents ?? 0),
      })),
    };
  });

export interface ConfirmCollectionResult {
  ok: boolean;
  code?: string;
  message?: string;
  orderReference?: string;
}

/**
 * Confirms collection: verifies the reference matches AND the order is in
 * ready_for_collection, then marks it collected. Status transitions stay
 * server-only (clients have no update rules on orders).
 */
export const confirmCollectionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<ConfirmCollectionResult> => {
    const limit = consumeCollectionAttempt(`confirm:${data.orderId}:${clientIp()}`);
    if (!limit.allowed) {
      return { ok: false, code: "rate_limited", message: `Too many attempts — retry in ${limit.retryAfterSeconds}s.` };
    }
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(data.orderId, { requestKey: null });
    if (!order) return { ok: false, code: "order_not_found", message: "Order not found." };
    if (normalizeCode(data.code) !== String(order.collection_reference ?? "")) {
      return { ok: false, code: "invalid_code", message: "This code does not match the order." };
    }
    if (order.status !== "ready_for_collection") {
      return {
        ok: false,
        code: "not_ready",
        message: `Order is not ready for collection (status: ${String(order.status ?? "unknown")}).`,
      };
    }
    await pb.collection(PB_COLLECTIONS.orders).update(order.id, {
      status: "collected",
    });
    return { ok: true, orderReference: String(order.order_reference ?? "") };
  });
