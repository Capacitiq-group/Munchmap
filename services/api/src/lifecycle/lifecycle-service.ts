/**
 * Order lifecycle (iteration-9 §2) — collection-flow completion.
 *
 * LOCKED DECISIONS:
 * 1. Accept & Prepare is ONE step: submitted/accepted → preparing.
 * 2. Auto-cancel timeout: marketplace orders not accepted within
 *    ORDER_ACCEPT_TIMEOUT_SECONDS (default 300s) auto-cancel with refund;
 *    warning at ORDER_ACCEPT_WARN_SECONDS (default 120s). Till orders and
 *    in-restaurant channels are EXCLUDED.
 * 3. "I'm Heading to Collect": advisory, allowed only in preparing/ready;
 *    sets customer_en_route_at, NEVER changes status.
 * 4. `collected` is the collection terminal status (distinct from
 *    `delivered`); either actor confirms from ready. KDS `served` maps to
 *    `collected` at reporting time only.
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import { refundOrderPayment } from "../payments/payment-service.js";
import type { PaystackClient } from "../payments/paystack.js";
import { reverseCredits } from "../credits/credits-service.js";

export const DEFAULT_ACCEPT_TIMEOUT_SECONDS = 300;
export const DEFAULT_ACCEPT_WARN_SECONDS = 120;

export function acceptTimeoutSeconds(): number {
  const v = Number(process.env.ORDER_ACCEPT_TIMEOUT_SECONDS ?? DEFAULT_ACCEPT_TIMEOUT_SECONDS);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_ACCEPT_TIMEOUT_SECONDS;
}

export function acceptWarnSeconds(): number {
  const v = Number(process.env.ORDER_ACCEPT_WARN_SECONDS ?? DEFAULT_ACCEPT_WARN_SECONDS);
  return Number.isFinite(v) && v > 0 ? v : DEFAULT_ACCEPT_WARN_SECONDS;
}

export function isMarketplaceOrder(channel: string): boolean {
  return channel === "MARKETPLACE_DELIVERY" || channel === "MARKETPLACE_COLLECTION";
}

export class LifecycleError extends Error {
  constructor(
    public readonly code:
      | "order_not_found"
      | "invalid_transition"
      | "not_en_route_allowed"
      | "not_collection_order",
    message?: string,
  ) {
    super(message ?? code);
  }
}

/** Decision 1: Accept & Prepare — one step to preparing from submitted/accepted. */
export async function acceptAndPrepare(pb: PocketBase, orderId: string): Promise<{ status: "preparing" }> {
  const order = await pb.collection(PB_COLLECTIONS.orders).getOne(orderId, { requestKey: null });
  const status = String(order.status);
  if (!["submitted", "confirmed", "accepted", "placed"].includes(status)) {
    throw new LifecycleError("invalid_transition", `cannot Accept & Prepare from ${status}`);
  }
  await pb.collection(PB_COLLECTIONS.orders).update(orderId, { status: "preparing" });
  return { status: "preparing" };
}

/**
 * Decision 2: auto-cancel sweep — marketplace orders past the accept timeout
 * auto-cancel with refund (card via Paystack; credits reversed); till orders
 * and in-restaurant channels excluded.
 */
export async function autoCancelSweep(
  pb: PocketBase,
  paystack: PaystackClient,
  now: number = Date.now(),
): Promise<{ cancelled: number; warned: number }> {
  const timeoutMs = acceptTimeoutSeconds() * 1000;
  const warnMs = acceptWarnSeconds() * 1000;
  const pending = await pb.collection(PB_COLLECTIONS.orders).getFullList({
    filter: `channel = "MARKETPLACE_DELIVERY" || channel = "MARKETPLACE_COLLECTION"`,
    requestKey: null,
  });
  let cancelled = 0;
  let warned = 0;
  for (const order of pending) {
    if (!["submitted", "placed", "confirmed"].includes(String(order.status))) continue;
    if (order.payment_collected_by === "restaurant_counter") continue;
    const submitted = new Date(String(order.submitted_at ?? "")).getTime();
    if (!Number.isFinite(submitted)) continue;
    const age = now - submitted;
    if (age >= timeoutMs) {
      const payment = await pb
        .collection(PB_COLLECTIONS.payments)
        .getFirstListItem(`order = "${order.id}" && status = "success"`, { requestKey: null })
        .catch(() => null);
      if (payment) {
        const credits = Number(order.credits_applied_cents ?? 0);
        if (credits > 0 && order.champion_user) {
          await reverseCredits(pb, String(order.champion_user), credits, order.id, "order auto-cancelled (accept timeout)");
        }
        const cardPortion = Math.max(0, Number(payment.amount_cents) - credits);
        if (cardPortion > 0) {
          await refundOrderPayment(pb, paystack, {
            orderId: order.id,
            cause: "platform_cancellation",
            initiatedBy: "",
            settled: false,
          });
        }
      }
      await pb.collection(PB_COLLECTIONS.orders).update(order.id, { status: "cancelled" });
      await pb.collection(PB_COLLECTIONS.reliabilityEvents).create({
        order: order.id,
        restaurant: String(order.restaurant),
        event_type: "auto_cancel_timeout",
        detail: `not accepted within ${acceptTimeoutSeconds()}s`,
      });
      cancelled += 1;
    } else if (age >= warnMs) {
      warned += 1; // restaurant warning push lands via push-service
    }
  }
  return { cancelled, warned };
}

/** Decision 3: "I'm Heading to Collect" — advisory signal, preparing/ready only. */
export async function headingToCollect(pb: PocketBase, orderId: string): Promise<{ enRouteAt: string }> {
  const order = await pb.collection(PB_COLLECTIONS.orders).getOne(orderId, { requestKey: null });
  const status = String(order.status);
  if (!["preparing", "ready", "ready_for_collection", "confirmed"].includes(status)) {
    throw new LifecycleError("not_en_route_allowed", `"I'm Heading to Collect" is only available while preparing or ready (now: ${status})`);
  }
  if (String(order.delivery_mode) !== "collection" && order.channel !== "MARKETPLACE_COLLECTION") {
    throw new LifecycleError("not_collection_order");
  }
  const enRouteAt = new Date().toISOString();
  await pb.collection(PB_COLLECTIONS.orders).update(order.id, { customer_en_route_at: enRouteAt });
  return { enRouteAt };
}

/** Collection terminal: EITHER actor confirms; from ready only. */
export async function confirmCollected(
  pb: PocketBase,
  orderId: string,
  _actor: "restaurant" | "customer",
): Promise<{ status: "collected" }> {
  const order = await pb.collection(PB_COLLECTIONS.orders).getOne(orderId, { requestKey: null });
  const status = String(order.status);
  if (String(order.delivery_mode) !== "collection" && order.channel !== "MARKETPLACE_COLLECTION") {
    throw new LifecycleError("not_collection_order");
  }
  if (!["ready", "ready_for_collection"].includes(status)) {
    throw new LifecycleError("invalid_transition", `Confirm Collected requires ready (now: ${status})`);
  }
  await pb.collection(PB_COLLECTIONS.orders).update(orderId, { status: "collected" });
  return { status: "collected" };
}

/** Reporting mapping: KDS `served` → `collected` (no history rewrite). */
export function servedToCollected(status: string): string {
  return status === "served" ? "collected" : status;
}
