/**
 * Earnings + analytics server functions (iteration-15 §13/§14). Definitions
 * follow the locked register: revenue = post-discount food subtotal for
 * completed/collected/delivered orders, less refunds; group orders count
 * once; counter orders included as restaurant-collected. Settlement fields
 * come from payment_breakdowns (authoritative) — never presented as a wallet.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS, getSuperuserClient } from "@numo/types";
import { getPocketbaseEnv } from "@numo/api";
import { PermissionError, can } from "@numo/api";
import { readPortalSession } from "../lib/session.server";

const rangeSchema = z.object({ days: z.number().int().min(1).max(90).default(30) });

/** Resolves the signed-in member + role from the portal cookie. */
async function requireRole(capability: "earnings" | "analytics" | "meet" | "founding" | "busy"): Promise<{ restaurantId: string; role: string }> {
  const session = await readPortalSession();
  if (!session) throw new PermissionError(capability);
  const role = session.role ?? "owner";
  if (!can(role, capability)) throw new PermissionError(capability);
  return { restaurantId: session.restaurantId ?? "", role };
}

const TERMINAL = ["completed", "collected", "delivered", "served"];

export const earningsSummaryFn = createServerFn({ method: "GET" })
  .validator((i: unknown) => rangeSchema.parse(i))
  .handler(async ({ data }) => {
    const { restaurantId } = await requireRole("earnings");
    const pb = await getSuperuserClient(getPocketbaseEnv());
    const since = new Date(Date.now() - data.days * 24 * 60 * 60 * 1000).toISOString();
    const orders = await pb
      .collection(PB_COLLECTIONS.orders)
      .getFullList({ filter: `restaurant = "${restaurantId}" && submitted_at >= "${since}"`, sort: "-submitted_at", requestKey: null })
      .catch(() => []);
    const rows = orders.map((o) => ({
      reference: String(o.order_reference ?? ""),
      status: String(o.status ?? ""),
      createdAt: String(o.submitted_at ?? o.created ?? ""),
      gross: Number(o.food_subtotal_post_discount_cents ?? 0),
      discounts: Number(o.discount_total_cents ?? 0),
      fees: Number(o.fees_total_cents ?? 0),
      processing: Number(o.delivery_processing_fee_cents ?? 0),
      credits: Number(o.credits_applied_cents ?? 0),
      total: Number(o.order_total_cents ?? 0),
      paystackRef: String(o.payment_reference ?? o.delivery_quote_id ?? ""),
      settled: o.payment_status === "paid",
    }));
    const settledRows = rows.filter((r) => r.settled);
    return {
      orders: rows,
      totals: {
        grossFood: rows.reduce((s, r) => s + r.gross, 0),
        discounts: rows.reduce((s, r) => s + r.discounts, 0),
        fees: rows.reduce((s, r) => s + r.fees, 0),
        processing: rows.reduce((s, r) => s + r.processing, 0),
        credits: rows.reduce((s, r) => s + r.credits, 0),
        netSettled: settledRows.reduce((s, r) => s + (r.total - r.fees - r.processing), 0),
        pending: rows.filter((r) => !r.settled).length,
      },
    };
  });

export const analyticsSummaryFn = createServerFn({ method: "GET" })
  .validator((i: unknown) => rangeSchema.parse(i))
  .handler(async ({ data }) => {
    const { restaurantId } = await requireRole("analytics");
    const pb = await getSuperuserClient(getPocketbaseEnv());
    const since = new Date(Date.now() - data.days * 24 * 60 * 60 * 1000).toISOString();
    const orders = await pb
      .collection(PB_COLLECTIONS.orders)
      .getFullList({ filter: `restaurant = "${restaurantId}" && submitted_at >= "${since}"`, requestKey: null })
      .catch(() => []);
    const items = await pb
      .collection(PB_COLLECTIONS.orderItems)
      .getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null })
      .catch(() => []);
    // Revenue: post-discount food subtotal of completed/collected/delivered, less refunds
    const eligible = orders.filter((o) => TERMINAL.includes(String(o.status)) || String(o.status) === "completed");
    const refunded = orders.filter((o) => String(o.status) === "refunded");
    const revenue = eligible.reduce((s, o) => s + Number(o.food_subtotal_post_discount_cents ?? 0), 0);
    const refundTotal = refunded.reduce((s, o) => s + Number(o.food_subtotal_post_discount_cents ?? 0), 0);
    const partialRefund = orders.reduce((s, o) => s + (o.payment_status === "partially_refunded" ? Number(o.discount_total_cents ?? 0) : 0), 0);
    const netRevenue = revenue - refundTotal - partialRefund;
    const orderCount = eligible.length;
    const byChannel = new Map<string, number>();
    const byHour = new Map<number, number>();
    for (const o of eligible) {
      const ch = String(o.channel ?? "");
      byChannel.set(ch, (byChannel.get(ch) ?? 0) + 1);
      const hr = new Date(String(o.submitted_at ?? Date.now())).getHours();
      byHour.set(hr, (byHour.get(hr) ?? 0) + 1);
    }
    const itemQty = new Map<string, number>();
    const itemRev = new Map<string, number>();
    for (const it of items) {
      const name = String(it.name ?? "");
      const q = Number(it.quantity ?? 0);
      itemQty.set(name, (itemQty.get(name) ?? 0) + q);
      itemRev.set(name, (itemRev.get(name) ?? 0) + q * Number(it.unit_price_cents ?? 0));
    }
    const topQty = [...itemQty.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const topRev = [...itemRev.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
    const customers = new Set(eligible.map((o) => String(o.champion_user ?? "")));
    return {
      rangeDays: data.days,
      revenueMinor: netRevenue,
      orders: orderCount,
      aovMinor: orderCount > 0 ? Math.round(netRevenue / orderCount) : 0,
      topByQuantity: topQty,
      topByRevenue: topRev,
      channels: [...byChannel.entries()],
      peakHours: [...byHour.entries()].sort((a, b) => a[0] - b[0]),
      repeatCustomers: [...customers].filter((c) => eligible.filter((o) => String(o.champion_user ?? "") === c).length >= 2).length,
    };
  });
