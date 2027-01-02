/**
 * Busy-mode + Meet to Connect portal server functions (iteration-15).
 * Busy: staff may toggle (locked register §1) — writes through
 * services/api setBusyMode. Meet: template + queue + sent history reads.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS, getSuperuserClient } from "@numo/types";
import { setBusyMode, getPocketbaseEnv } from "@numo/api";
import { PermissionError, can } from "@numo/api";
import { readPortalSession } from "../lib/session.server";

async function requireRole(capability: "busy" | "meet"): Promise<{ restaurantId: string; role: string }> {
  const session = await readPortalSession();
  if (!session) throw new PermissionError(capability);
  const role = session.role ?? "owner";
  if (!can(role, capability)) throw new PermissionError(capability);
  return { restaurantId: session.restaurantId ?? "", role };
}

export const busyToggleFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => z.object({ on: z.boolean() }).parse(i))
  .handler(async ({ data }): Promise<{ ok: boolean; message?: string }> => {
    const { restaurantId } = await requireRole("busy");
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    await setBusyMode(pb, restaurantId, data.on);
    return { ok: true };
  });

export const meetTemplateFn = createServerFn({ method: "GET" })
  .handler(async () => {
    await requireRole("meet");
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    const templates = await pb.collection(PB_COLLECTIONS.meetToConnectTemplates).getFullList({ requestKey: null }).catch(() => []);
    return {
      templates: templates.map((t) => ({ id: String(t.id), title: String(t.title ?? ""), body: String(t.body ?? "") })),
    };
  });

export const meetQueueFn = createServerFn({ method: "GET" })
  .handler(async () => {
    const { restaurantId } = await requireRole("meet");
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    const queue = await pb
      .collection(PB_COLLECTIONS.meetToConnectQueue)
      .getFullList({ filter: `restaurant = "${restaurantId}"`, sort: "-created", requestKey: null })
      .catch(() => []);
    const sent = await pb
      .collection(PB_COLLECTIONS.meetToConnectMessages)
      .getFullList({ filter: `restaurant = "${restaurantId}"`, sort: "-sent_at", requestKey: null })
      .catch(() => []);
    return {
      queue: queue.map((q: Record<string, unknown>) => ({ id: String(q.id), customer: String(q.customer ?? ""), eligible: q.eligible !== false })),
      sent: sent.map((s: Record<string, unknown>) => ({ id: String(s.id), customer: String(s.customer ?? ""), sentAt: String(s.sent_at ?? "") })),
    };
  });

/** Dashboard summary (iteration-16 §2): alerts, completeness, Meet prompt. */
export const dashboardSummaryFn = createServerFn({ method: "GET" })
  .handler(async () => {
    const session = await readPortalSession();
    if (!session?.restaurantId) throw new PermissionError("orders");
    const role = session.role ?? "owner";
    if (!can(role, "orders")) throw new PermissionError("orders");
    const restaurantId = session.restaurantId;
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);

    // Alerts: submitted orders inside the 2-minute pre-auto-cancel window
    const cutoff = new Date(Date.now() - 3 * 60 * 1000).toISOString(); // accepted window 5 min; warn with <2 min left
    const submitted = await pb
      .collection(PB_COLLECTIONS.orders)
      .getFullList({ filter: `restaurant = "${restaurantId}" && status = "submitted" && submitted_at <= "${cutoff}"`, requestKey: null })
      .catch(() => []);
    const alerts = submitted.map((o) => ({
      kind: "auto_cancel",
      label: `Order ${String(o.order_reference ?? "")} must be accepted soon`,
      href: "/app/orders",
    }));
    const disputes = await pb
      .collection(PB_COLLECTIONS.orders)
      .getFullList({ filter: `restaurant = "${restaurantId}" && status = "disputed"`, requestKey: null })
      .catch(() => []);
    if (disputes.length > 0) {
      alerts.push({ kind: "disputes", label: `${disputes.length} unresolved dispute(s)`, href: "/app/orders" });
    }

    // Meet to Connect queue count (eligible this week)
    const since = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
    const queue = await pb
      .collection(PB_COLLECTIONS.meetToConnectQueue)
      .getFullList({ filter: `restaurant = "${restaurantId}" && created >= "${since}"`, requestKey: null })
      .catch(() => []);

    // Storefront completeness checklist (§2) — same validation publish uses.
    const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId, { requestKey: null }).catch(() => null);
    const categories = await pb.collection(PB_COLLECTIONS.menuCategories).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null }).catch(() => []);
    const items = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({ filter: `restaurant = "${restaurantId}" && price_cents > 0`, requestKey: null }).catch(() => []);
    const hours = await pb.collection(PB_COLLECTIONS.operatingHours).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null }).catch(() => []);
    const checks: Array<{ label: string; done: boolean; href: string }> = [
      { label: "Logo uploaded", done: Boolean(restaurant?.logo), href: "/app/website" },
      { label: "Cover image", done: Boolean(restaurant?.cover_image), href: "/app/website" },
      { label: "Description written", done: Boolean(restaurant?.description && String(restaurant.description).length > 20), href: "/app/website" },
      { label: "Menu category with priced items", done: categories.length > 0 && items.length > 0, href: "/app/menu" },
      { label: "Operating hours set", done: hours.length > 0, href: "/app/settings" },
      { label: "Contact details", done: Boolean(restaurant?.phone || restaurant?.contact_email), href: "/app/settings" },
      { label: "Service toggles configured", done: Boolean(restaurant?.collection_enabled || restaurant?.delivery_enabled), href: "/app/settings" },
    ];
    const doneCount = checks.filter((c) => c.done).length;

    return {
      alerts,
      meetQueueCount: queue.filter((q) => q.eligible !== false).length,
      completeness: { checks, done: doneCount, total: checks.length },
    };
  });
