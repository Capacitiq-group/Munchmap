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
