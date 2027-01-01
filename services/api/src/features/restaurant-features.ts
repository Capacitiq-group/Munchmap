/**
 * Restaurant features (iteration-9 §5): Busy Mode, Founding badge,
 * Meet to Connect.
 */

import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";

const DAY_MS = 24 * 60 * 60 * 1000;

// ---------------------------------------------------------------- busy mode

export const BUSY_MODE_AUTO_OFF_MS = 2 * 60 * 60 * 1000; // 2h (configurable)

export function busyAutoOffMs(): number {
  const v = Number(process.env.BUSY_MODE_AUTO_OFF_MS ?? BUSY_MODE_AUTO_OFF_MS);
  return Number.isFinite(v) && v > 0 ? v : BUSY_MODE_AUTO_OFF_MS;
}

/** Pure: should busy mode auto-off given the set timestamp? */
export function busyModeShouldAutoOff(setAt: string, now: number, autoOffMs = busyAutoOffMs()): boolean {
  const t = new Date(setAt).getTime();
  return Number.isFinite(t) && now - t >= autoOffMs;
}

export async function setBusyMode(pb: PocketBase, restaurantId: string, on: boolean): Promise<void> {
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    busy_mode: on,
    busy_mode_set_at: on ? new Date().toISOString() : "",
  });
}

/** Sweep: auto-off busy mode past the window (idempotent). */
export async function busyModeSweep(pb: PocketBase, now: number = Date.now()): Promise<number> {
  const busy = await pb.collection(PB_COLLECTIONS.restaurants).getFullList({
    filter: "busy_mode = true",
    requestKey: null,
  });
  let off = 0;
  for (const r of busy) {
    if (r.busy_mode_set_at && busyModeShouldAutoOff(String(r.busy_mode_set_at), now)) {
      await pb.collection(PB_COLLECTIONS.restaurants).update(r.id, { busy_mode: false });
      off += 1;
    }
  }
  return off;
}

// ------------------------------------------------------------ founding badge

export async function setFoundingCohort(pb: PocketBase, restaurantId: string, founding: boolean): Promise<void> {
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    is_founding: founding,
    founding_cohort_at: founding ? new Date().toISOString() : "",
  });
}

// -------------------------------------------------------- meet to connect

export async function upsertMeetTemplate(
  pb: PocketBase,
  restaurantId: string,
  template: {
    messageBody: string;
    hasAction: boolean;
    actionLabel?: string;
    actionUrl?: string;
    actionDetails?: string;
    actionDeadline?: string;
  },
): Promise<void> {
  const existing = await pb
    .collection(PB_COLLECTIONS.meetToConnectTemplates)
    .getList(1, 1, { filter: `restaurant = "${restaurantId}"`, requestKey: null });
  const payload = {
    restaurant: restaurantId,
    message_body: template.messageBody.slice(0, 1000),
    has_action: template.hasAction,
    action_label: (template.actionLabel ?? "").slice(0, 80),
    action_url: template.actionUrl ?? "",
    action_details: (template.actionDetails ?? "").slice(0, 500),
    action_deadline: template.actionDeadline ?? "",
  };
  if (existing.items.length > 0) {
    await pb.collection(PB_COLLECTIONS.meetToConnectTemplates).update(existing.items[0]!.id, payload);
  } else {
    await pb.collection(PB_COLLECTIONS.meetToConnectTemplates).create(payload);
  }
}

export const DEFAULT_MEET_TEMPLATE = "Thanks for your first order, {name}! It means a lot to us. Hope to see you again soon.";

/** Queue trigger: on collected/delivered for a FIRST-TIME customer only. */
export async function surfaceMeetToConnect(
  pb: PocketBase,
  orderId: string,
): Promise<{ queued: boolean }> {
  const order = await pb.collection(PB_COLLECTIONS.orders).getOne(orderId, { requestKey: null });
  const status = String(order.status);
  if (status !== "collected" && status !== "delivered") return { queued: false };
  const champion = String(order.champion_user ?? "");
  if (!champion) return { queued: false };
  const restaurantId = String(order.restaurant);
  // first-time check: any PRIOR completed/collected/delivered order at this
  // restaurant for this customer (excluding this one)
  const prior = await pb.collection(PB_COLLECTIONS.orders).getList(1, 1, {
    filter: `restaurant = "${restaurantId}" && champion_user = "${champion}" && id != "${order.id}" && (status = "completed" || status = "delivered" || status = "collected")`,
    requestKey: null,
  });
  if (prior.totalItems > 0) return { queued: false }; // returning customer
  try {
    await pb.collection(PB_COLLECTIONS.meetToConnectQueue).create({
      restaurant: restaurantId,
      customer: champion,
      first_order: order.id,
      surfaced_at: new Date().toISOString(),
      sent: false,
    });
    return { queued: true };
  } catch (error) {
    // unique index (restaurant, customer, first_order) — already queued
    const body = (error as { data?: { data?: Record<string, { code?: string }> } }).data?.data
      ?? (error as { response?: { data?: { data?: Record<string, { code?: string }> } } }).response?.data?.data;
    if (body && Object.values(body).some((v) => v.code === "validation_not_unique")) return { queued: false };
    throw error;
  }
}

/** Restaurant sends messages to selected queue rows (personalised). */
export async function sendMeetMessages(
  pb: PocketBase,
  restaurantId: string,
  queueIds: string[],
  personalise?: (customerName: string, template: string) => string,
): Promise<{ sent: number }> {
  const templateRows = await pb
    .collection(PB_COLLECTIONS.meetToConnectTemplates)
    .getList(1, 1, { filter: `restaurant = "${restaurantId}"`, requestKey: null });
  const tpl = templateRows.items[0];
  const body = String(tpl?.message_body ?? DEFAULT_MEET_TEMPLATE);
  const hasAction = Boolean(tpl?.has_action);
  let sent = 0;
  for (const queueId of queueIds) {
    const queueRow = await pb.collection(PB_COLLECTIONS.meetToConnectQueue).getOne(queueId, { requestKey: null });
    if (queueRow.sent === true) continue;
    const customer = await pb.collection(PB_COLLECTIONS.users).getOne(String(queueRow.customer), { requestKey: null });
    const name = String(customer.name ?? "there").split(" ")[0] || "there";
    const text = personalise
      ? personalise(name, body)
      : body.replace(/\{name\}/g, name);
    // Email via Resend (§4.4): fire-and-forget, never blocks the message.
    try {
      const { sendEmail } = await import("../email/resend.js");
      const { getResendConfig } = await import("../env.js");
      const customerRow = await pb.collection(PB_COLLECTIONS.users).getOne(String(queueRow.customer), { requestKey: null });
      const customerEmail = String(customerRow.email ?? "");
      if (customerEmail) {
        await sendEmail(getResendConfig(), {
          to: customerEmail,
          subject: `A restaurant sent you a message on NUMO`,
          html: `<p>${text}</p>`,
          text: text,
        });
      }
    } catch {
      // advisory
    }
    await pb.collection(PB_COLLECTIONS.meetToConnectMessages).create({
      restaurant: restaurantId,
      customer: String(queueRow.customer),
      first_order: String(queueRow.first_order),
      message_text: text.slice(0, 1200),
      has_action: hasAction,
      action_label: String(tpl?.action_label ?? ""),
      action_url: String(tpl?.action_url ?? ""),
      action_details: String(tpl?.action_details ?? ""),
      action_deadline: String(tpl?.action_deadline ?? ""),
      action_taken: false,
      read_at: "",
      sent_at: new Date().toISOString(),
    });
    await pb.collection(PB_COLLECTIONS.meetToConnectQueue).update(queueId, { sent: true });
    sent += 1;
  }
  return { sent };
}
