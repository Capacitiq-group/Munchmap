/**
 * Web-push server functions for the restaurant portal (iteration-9).
 *
 * Auth = the encrypted portal session cookie (same pattern as api.ts):
 * readPortalSession() → superuser client → services/api PushService. The
 * browser never touches push_subscriptions directly. getVapidPublicKeyFn
 * returns "" when push is unconfigured and the client skips gracefully.
 */
import { createServerFn } from "@tanstack/react-start";
import { PushService } from "@munchmap/api";
import { GuardError, loadServerDeps } from "./fn-kit.js";
import type { FnResult } from "../lib/api-types.js";

export type PushPlatform = "web_chrome" | "web_firefox" | "web_safari" | "ios_web_app";

export interface PushOutcomeData {
  id?: string;
}

const PLATFORMS: PushPlatform[] = ["web_chrome", "web_firefox", "web_safari", "ios_web_app"];

/**
 * Payload validation with the fn-kit GuardError pattern — the portal's
 * server fns deliberately avoid zod (no zod dependency in this app).
 */
function validateSubscription(input: unknown): {
  endpoint: string;
  p256dh: string;
  auth: string;
  platform: PushPlatform;
  userAgent?: string;
} {
  if (typeof input !== "object" || input === null) {
    throw new GuardError("invalid_input", { payload: "Invalid subscription payload." });
  }
  const record = input as Record<string, unknown>;
  const endpoint = typeof record.endpoint === "string" && record.endpoint ? record.endpoint : null;
  const p256dh = typeof record.p256dh === "string" && record.p256dh ? record.p256dh : null;
  const auth = typeof record.auth === "string" && record.auth ? record.auth : null;
  const platform = typeof record.platform === "string" && (PLATFORMS as string[]).includes(record.platform)
    ? (record.platform as PushPlatform)
    : null;
  const details: Record<string, string> = {};
  if (!endpoint) details.endpoint = "Subscription endpoint is required.";
  if (!p256dh) details.p256dh = "Subscription key p256dh is required.";
  if (!auth) details.auth = "Subscription key auth is required.";
  if (!platform) details.platform = "Platform must be one of web_chrome | web_firefox | web_safari | ios_web_app.";
  if (Object.keys(details).length > 0) throw new GuardError("invalid_input", details);
  const userAgent = typeof record.userAgent === "string" ? record.userAgent.slice(0, 300) : undefined;
  // The null branches are excluded by the details check above.
  return {
    endpoint: endpoint as string,
    p256dh: p256dh as string,
    auth: auth as string,
    platform: platform as PushPlatform,
    ...(userAgent !== undefined ? { userAgent } : {}),
  };
}

function validateEndpoint(input: unknown): string {
  const record = (typeof input === "object" && input !== null ? input : {}) as Record<string, unknown>;
  const endpoint = typeof record.endpoint === "string" && record.endpoint ? record.endpoint : null;
  if (!endpoint) throw new GuardError("invalid_input", { endpoint: "Subscription endpoint is required." });
  return endpoint;
}

export const getVapidPublicKeyFn = createServerFn({ method: "GET" }).handler(async () => {
  return { publicKey: process.env.VAPID_PUBLIC_KEY ?? "" };
});

export const savePushSubscriptionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<FnResult<PushOutcomeData>> => {
    try {
      const subscription = validateSubscription(data);
      const deps = await loadServerDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        return { ok: false, error: { code: "invalid_credentials" } };
      }
      const suPb = await deps.pb.superuserPb();
      const push = new PushService(suPb);
      const { id } = await push.subscribe(
        session.userId,
        { endpoint: subscription.endpoint, keys: { p256dh: subscription.p256dh, auth: subscription.auth } },
        subscription.platform,
        subscription.userAgent,
      );
      return { ok: true, data: { id } };
    } catch (error) {
      if (error instanceof GuardError) {
        return { ok: false, error: { code: error.code, details: error.details } };
      }
      return { ok: false, error: { code: "subscription_failed" } };
    }
  });

export const unsubscribePushFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input)
  .handler(async ({ data }): Promise<FnResult<PushOutcomeData>> => {
    try {
      const endpoint = validateEndpoint(data);
      const deps = await loadServerDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        // Session already gone — cleanup is a no-op, treat as success.
        return { ok: true, data: {} };
      }
      const suPb = await deps.pb.superuserPb();
      const push = new PushService(suPb);
      await push.unsubscribe(session.userId, endpoint);
      return { ok: true, data: {} };
    } catch (error) {
      if (error instanceof GuardError) {
        return { ok: false, error: { code: error.code, details: error.details } };
      }
      return { ok: false, error: { code: "unsubscribe_failed" } };
    }
  });
