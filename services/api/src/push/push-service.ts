/**
 * Web push (iteration-9 §4). Send lives in services/api (documented choice:
 * the API layer already owns order state transitions, so it can emit pushes
 * at the source; the worker stays focused on links/QR/email/webhooks).
 *
 * The web-push transport is injectable so tests never touch the network:
 * pass a `sender` (defaults to the real web-push library when VAPID keys are
 * configured). 410/404 deactivates the subscription; one retry on 5xx; every
 * attempt is logged to notification_log.
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";

export interface PushPayload {
  title: string;
  body: string;
  tag?: string;
  url?: string;
  actions?: Array<{ action: string; title: string }>;
}

export interface PushSubscriptionLike {
  endpoint: string;
  keys: { p256dh: string; auth: string };
}

export type PushSender = (
  subscription: PushSubscriptionLike,
  payload: PushPayload,
) => Promise<{ ok: boolean; statusCode?: number; detail?: string }>;

/** Real sender via web-push (VAPID env). Imported lazily; returns status. */
async function realSender(subscription: PushSubscriptionLike, payload: PushPayload): Promise<{ ok: boolean; statusCode?: number; detail?: string }> {
  const publicKey = process.env.VAPID_PUBLIC_KEY ?? "";
  if (!publicKey) return { ok: false, detail: "vapid_not_configured" };
  try {
    const webpush = (await import("web-push")) as unknown as {
      setVapidDetails: (subject: string, publicKey: string, privateKey: string) => void;
      sendNotification: (sub: PushSubscriptionLike, payload: string) => Promise<unknown>;
    };
    webpush.setVapidDetails(process.env.VAPID_SUBJECT ?? "mailto:support@munchmap.example.com", publicKey, process.env.VAPID_PRIVATE_KEY ?? "");
    await webpush.sendNotification(subscription, JSON.stringify(payload));
    return { ok: true };
  } catch (error) {
    const statusCode = (error as { statusCode?: number }).statusCode;
    return { ok: false, statusCode, detail: String((error as { message?: string }).message ?? error) };
  }
}

export function pushSenderFromEnv(): PushSender {
  if (!process.env.VAPID_PUBLIC_KEY) {
    // Not configured: sends are logged as no_subscription... actually
    // vapid_not_configured (distinct, honest) — no network calls.
    return async () => ({ ok: false, detail: "vapid_not_configured" });
  }
  return realSender;
}

export class PushService {
  constructor(
    private readonly pb: PocketBase,
    private readonly sender: PushSender = pushSenderFromEnv(),
  ) {}

  /** Registers a subscription (idempotent by endpoint). */
  async subscribe(
    userId: string,
    sub: PushSubscriptionLike,
    platform: "web_chrome" | "web_firefox" | "web_safari" | "ios_web_app",
    userAgent?: string,
  ): Promise<{ id: string }> {
    const existing = await this.pb
      .collection(PB_COLLECTIONS.pushSubscriptions)
      .getList(1, 1, { filter: `endpoint = "${sub.endpoint.replace(/"/g, "")}"`, requestKey: null });
    if (existing.items.length > 0) {
      await this.pb.collection(PB_COLLECTIONS.pushSubscriptions).update(existing.items[0]!.id, {
        user: userId,
        p256dh: sub.keys.p256dh,
        auth: sub.keys.auth,
        platform,
        user_agent: (userAgent ?? "").slice(0, 300),
        active: true,
      });
      return { id: existing.items[0]!.id };
    }
    const created = await this.pb.collection(PB_COLLECTIONS.pushSubscriptions).create({
      user: userId,
      endpoint: sub.endpoint,
      p256dh: sub.keys.p256dh,
      auth: sub.keys.auth,
      platform,
      user_agent: (userAgent ?? "").slice(0, 300),
      active: true,
    });
    return { id: created.id };
  }

  async unsubscribe(userId: string, endpoint: string): Promise<void> {
    const rows = await this.pb
      .collection(PB_COLLECTIONS.pushSubscriptions)
      .getFullList({ filter: `user = "${userId}" && endpoint = "${endpoint.replace(/"/g, "")}"`, requestKey: null });
    for (const row of rows) {
      await this.pb.collection(PB_COLLECTIONS.pushSubscriptions).update(row.id, { active: false });
    }
  }

  /** Sends to ALL active subscriptions of a user; logs every attempt. */
  async sendToUser(
    userId: string,
    type: string,
    payload: PushPayload,
  ): Promise<{ sent: number; failed: number; noSubscription: boolean }> {
    const subs = await this.pb
      .collection(PB_COLLECTIONS.pushSubscriptions)
      .getFullList({ filter: `user = "${userId}" && active = true`, requestKey: null });
    if (subs.length === 0) {
      await this.pb.collection(PB_COLLECTIONS.notificationLog).create({
        user: userId,
        type,
        payload_summary: JSON.stringify(payload).slice(0, 500),
        delivery_status: "no_subscription",
      });
      return { sent: 0, failed: 0, noSubscription: true };
    }
    let sent = 0;
    let failed = 0;
    for (const sub of subs) {
      const subscription: PushSubscriptionLike = {
        endpoint: String(sub.endpoint),
        keys: { p256dh: String(sub.p256dh), auth: String(sub.auth) },
      };
      let result = await this.sender(subscription, payload);
      if (!result.ok && (result.statusCode ?? 0) >= 500) {
        // one retry on 5xx
        result = await this.sender(subscription, payload);
      }
      if (result.statusCode === 410 || result.statusCode === 404) {
        await this.pb.collection(PB_COLLECTIONS.pushSubscriptions).update(sub.id, { active: false });
      }
      await this.pb.collection(PB_COLLECTIONS.notificationLog).create({
        user: userId,
        type,
        payload_summary: JSON.stringify(payload).slice(0, 500),
        sent_at: new Date().toISOString(),
        provider_response: (result.detail ?? `status ${result.statusCode ?? "ok"}`).slice(0, 300),
        delivery_status: result.ok ? "sent" : "failed",
      });
      if (result.ok) sent += 1;
      else failed += 1;
    }
    return { sent, failed, noSubscription: false };
  }
}
