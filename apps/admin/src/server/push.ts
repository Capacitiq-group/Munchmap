/**
 * Web-push server functions for the staff console (iteration-9).
 *
 * Every handler re-validates the staff token (requireStaff — authRefresh +
 * account_type === "staff") and writes through services/api PushService on
 * a superuser client. The browser never touches push_subscriptions directly.
 * getVapidPublicKeyFn returns "" when push is unconfigured and the client
 * skips gracefully.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PushService } from "@munchmap/api";
import { requireStaff, StaffGuardError } from "./guard";

export interface PushOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  id?: string;
}

export type PushPlatform = "web_chrome" | "web_firefox" | "web_safari" | "ios_web_app";

const subscriptionSchema = z.object({
  token: z.string().min(1),
  endpoint: z.string().min(1),
  p256dh: z.string().min(1),
  auth: z.string().min(1),
  platform: z.enum(["web_chrome", "web_firefox", "web_safari", "ios_web_app"]),
  userAgent: z.string().max(300).optional(),
});

const unsubscribeSchema = z.object({
  token: z.string().min(1),
  endpoint: z.string().min(1),
});

export const getVapidPublicKeyFn = createServerFn({ method: "GET" }).handler(async () => {
  return { publicKey: process.env.VAPID_PUBLIC_KEY ?? "" };
});

export const savePushSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => subscriptionSchema.parse(input))
  .handler(async ({ data }): Promise<PushOutcome> => {
    try {
      const ctx = await requireStaff(data.token);
      const push = new PushService(ctx.pb);
      const { id } = await push.subscribe(
        ctx.staffUserId,
        { endpoint: data.endpoint, keys: { p256dh: data.p256dh, auth: data.auth } },
        data.platform,
        data.userAgent,
      );
      return { ok: true, id };
    } catch (error) {
      if (error instanceof StaffGuardError) {
        return { ok: false, code: error.code, message: error.message };
      }
      return { ok: false, code: "subscription_failed", message: "Could not register the subscription." };
    }
  });

export const unsubscribePushFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => unsubscribeSchema.parse(input))
  .handler(async ({ data }): Promise<PushOutcome> => {
    try {
      const ctx = await requireStaff(data.token);
      const push = new PushService(ctx.pb);
      await push.unsubscribe(ctx.staffUserId, data.endpoint);
      return { ok: true };
    } catch (error) {
      if (error instanceof StaffGuardError) {
        return { ok: false, code: error.code, message: error.message };
      }
      return { ok: false, code: "unsubscribe_failed", message: "Could not remove the subscription." };
    }
  });
