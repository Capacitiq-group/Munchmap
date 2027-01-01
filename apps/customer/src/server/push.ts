/**
 * Web-push server functions (iteration-9).
 *
 * The browser never talks to push_subscriptions directly: it subscribes via
 * pushManager (VAPID public key served by getVapidPublicKeyFn — empty when
 * push is unconfigured, which makes the client skip gracefully) and posts
 * the subscription here. The token is re-validated (authRefresh, same
 * pattern as notifications.ts) and the row is written with a superuser
 * client through services/api PushService — the browser never holds
 * superuser credentials.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { getPocketbaseEnv, PushService } from "@munchmap/api";

export type PushPlatform = "web_chrome" | "web_firefox" | "web_safari" | "ios_web_app";

export interface PushOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  id?: string;
}

/**
 * Public VAPID key for pushManager.subscribe. Empty string = push is not
 * configured on this deployment; the client must treat that as a normal,
 * quiet no-op rather than an error.
 */
export const getVapidPublicKeyFn = createServerFn({ method: "GET" }).handler(async () => {
  return { publicKey: process.env.VAPID_PUBLIC_KEY ?? "" };
});

const subscriptionSchema = z.object({
  token: z.string().min(1),
  endpoint: z.string().min(1),
  p256dh: z.string().min(1),
  auth: z.string().min(1),
  platform: z.enum(["web_chrome", "web_firefox", "web_safari", "ios_web_app"]),
  userAgent: z.string().max(300).optional(),
});

export const savePushSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => subscriptionSchema.parse(input))
  .handler(async ({ data }): Promise<PushOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      return { ok: false, code: "not_authenticated", message: "Session expired — sign in again." };
    }
    try {
      const suPb = await getSuperuserClient(env);
      const push = new PushService(suPb);
      const { id } = await push.subscribe(
        String(auth.record.id),
        { endpoint: data.endpoint, keys: { p256dh: data.p256dh, auth: data.auth } },
        data.platform,
        data.userAgent,
      );
      return { ok: true, id };
    } catch (err) {
      return {
        ok: false,
        code: "subscription_failed",
        message: err instanceof Error ? err.message : "Could not register the subscription.",
      };
    }
  });

const unsubscribeSchema = z.object({
  token: z.string().min(1),
  endpoint: z.string().min(1),
});

export const unsubscribePushFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => unsubscribeSchema.parse(input))
  .handler(async ({ data }): Promise<PushOutcome> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) {
      // Already signed out server-side — treat as success (idempotent cleanup).
      return { ok: true };
    }
    try {
      const suPb = await getSuperuserClient(env);
      const push = new PushService(suPb);
      await push.unsubscribe(String(auth.record.id), data.endpoint);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        code: "unsubscribe_failed",
        message: err instanceof Error ? err.message : "Could not remove the subscription.",
      };
    }
  });
