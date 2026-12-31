/**
 * Support tickets (iteration 6 §B4).
 *
 * support_tickets has an authenticated create rule (@request.auth.id != "")
 * and user-scoped list/view rules (customer = @request.auth.id), so writes
 * could run on the user client — but the order reference must be RESOLVED to
 * an order the caller actually owns (mass-assignment hardening + honest
 * linkage), which needs the superuser client. Reads use the user-token
 * client so the rules scope rows to the caller.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS, createUserClient } from "@munchmap/types";
import { getPocketbaseEnv } from "@munchmap/api";
import { requireCustomer } from "./auth-guard";
import { SUPPORT_CATEGORIES } from "../lib/support";

const createSchema = z.object({
  token: z.string().min(1),
  category: z.enum(SUPPORT_CATEGORIES),
  description: z.string().min(20).max(2000),
  orderReference: z.string().max(16).optional(),
});

export interface SupportTicketOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  ticketId?: string;
}

export const createSupportTicketFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => createSchema.parse(input))
  .handler(async ({ data }): Promise<SupportTicketOutcome> => {
    let customer;
    try {
      customer = await requireCustomer(data.token);
    } catch {
      return { ok: false, code: "not_authenticated", message: "Sign in to raise a support request." };
    }

    // Optional order linkage: the reference must resolve to an order the
    // caller owns (champion or participant) — otherwise rejected so tickets
    // never attach to someone else's order.
    let orderId: string | undefined;
    if (data.orderReference) {
      const ref = data.orderReference.trim().toUpperCase();
      const order = await customer.pb
        .collection(PB_COLLECTIONS.orders)
        .getFirstListItem(`order_reference = "${ref.replace(/"/g, "")}"`, { requestKey: null })
        .catch(() => null);
      if (!order) {
        return { ok: false, code: "order_not_found", message: "No order with that reference — check it or leave the field empty." };
      }
      const champion = String(order.champion_user ?? "") === customer.userId;
      const participant = champion
        ? false
        : (
            await customer.pb
              .collection(PB_COLLECTIONS.orderParticipants)
              .getFullList({ filter: `order = "${order.id}" && user = "${customer.userId}"`, requestKey: null })
          ).length > 0;
      if (!champion && !participant) {
        return { ok: false, code: "order_not_yours", message: "That order reference is not linked to your account." };
      }
      orderId = String(order.id);
    }

    try {
      const ticket = await customer.pb.collection(PB_COLLECTIONS.supportTickets).create({
        customer: customer.userId,
        category: data.category,
        description: data.description.trim(),
        status: "open",
        response: "",
        ...(orderId ? { order: orderId } : {}),
      });
      return { ok: true, ticketId: String(ticket.id) };
    } catch (err) {
      return {
        ok: false,
        code: "ticket_failed",
        message: err instanceof Error ? err.message : "Could not submit the request — try again.",
      };
    }
  });

const listSchema = z.object({ token: z.string().min(1) });

export interface MySupportTicket {
  id: string;
  category: string;
  description: string;
  status: string;
  response: string;
  orderReference: string;
  createdAt: string;
}

export interface MySupportTicketsOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  tickets: MySupportTicket[];
}

/** The caller's own tickets (list rule scopes to customer = auth id). */
export const mySupportTicketsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => listSchema.parse(input))
  .handler(async ({ data }): Promise<MySupportTicketsOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { ok: false, code: "not_authenticated", message: "Sign in to see your requests.", tickets: [] };

    const rows = await userPb
      .collection(PB_COLLECTIONS.supportTickets)
      .getFullList({ sort: "-created", requestKey: null })
      .catch(() => []);
    const orderRefs = new Map<string, string>();
    const orderIds = rows.map((r) => String(r.order ?? "")).filter(Boolean);
    if (orderIds.length > 0) {
      const orders = await userPb
        .collection(PB_COLLECTIONS.orders)
        .getFullList({
          filter: orderIds.map((id) => `id = "${id.replace(/"/g, "")}"`).join(" || "),
          requestKey: null,
        })
        .catch(() => []);
      for (const o of orders) orderRefs.set(String(o.id), String(o.order_reference ?? ""));
    }
    return {
      ok: true,
      tickets: rows.map((r) => ({
        id: String(r.id),
        category: String(r.category ?? "other"),
        description: String(r.description ?? ""),
        status: String(r.status ?? "open"),
        response: String(r.response ?? ""),
        orderReference: orderRefs.get(String(r.order ?? "")) ?? "",
        createdAt: String(r.created ?? ""),
      })),
    };
  });
