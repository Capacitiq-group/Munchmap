/**
 * PWA + web-push client wiring for the staff console (iteration-9).
 *
 * Same degrade-quietly contract as the other apps: no service worker / no
 * VAPID keys / denied permission are honest no-ops. Auth is the staff
 * PocketBase token, sent to the server fns which re-verify account_type ===
 * "staff" (requireStaff) — a customer token can never register a
 * subscription against staff rows.
 */
import { getVapidPublicKeyFn, savePushSubscriptionFn, unsubscribePushFn, type PushPlatform } from "../server/push";
import { currentStaffToken } from "./auth";

let registration: ServiceWorkerRegistration | null = null;

/** Decodes a URL-safe base64 VAPID key for pushManager.subscribe. */
export function urlBase64ToUint8Array(base64String: string): Uint8Array {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const raw = atob(base64);
  const output = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i += 1) {
    output[i] = raw.charCodeAt(i);
  }
  return output;
}

/** Coarse platform hint stored alongside the subscription. */
export function guessPushPlatform(userAgent: string): PushPlatform {
  const ua = userAgent.toLowerCase();
  if (/iphone|ipad|ipod/.test(ua)) return "ios_web_app";
  if (ua.includes("firefox")) return "web_firefox";
  if (ua.includes("safari") && !ua.includes("chrom")) return "web_safari";
  return "web_chrome";
}

export interface RegisterOptions {
  onUpdateReady?: (registration: ServiceWorkerRegistration) => void;
}

/**
 * Registers /sw.js and reports a waiting (new) worker. Returns null when
 * service workers are unavailable or registration fails.
 */
export async function registerServiceWorker(options: RegisterOptions = {}): Promise<ServiceWorkerRegistration | null> {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return null;
  try {
    const reg = await navigator.serviceWorker.register("/sw.js", { type: "module" });
    registration = reg;
    if (options.onUpdateReady) {
      if (reg.waiting && navigator.serviceWorker.controller) options.onUpdateReady(reg);
      reg.addEventListener("updatefound", () => {
        const installing = reg.installing;
        if (!installing) return;
        installing.addEventListener("statechange", () => {
          if (installing.state === "installed" && navigator.serviceWorker.controller) {
            options.onUpdateReady?.(reg);
          }
        });
      });
    }
    return reg;
  } catch (err) {
    console.warn("[pwa] service worker registration skipped:", err instanceof Error ? err.message : err);
    return null;
  }
}

/** Tells the waiting worker to take over (banner "Refresh" button). */
export function activateWaitingServiceWorker(): void {
  registration?.waiting?.postMessage("SKIP_WAITING");
}

export type PushEnableStatus =
  | "enabled"
  | "unconfigured"
  | "unsupported"
  | "denied"
  | "unauthenticated"
  | "failed";

export interface PushEnableOutcome {
  status: PushEnableStatus;
  message?: string;
}

/** Full opt-in flow; prompts for permission unless silent. */
export async function enablePush(options: { silent?: boolean } = {}): Promise<PushEnableOutcome> {
  if (typeof navigator === "undefined" || typeof window === "undefined") return { status: "unsupported" };
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || typeof Notification === "undefined") {
    return { status: "unsupported", message: "This browser does not support web push." };
  }
  try {
    const reg = registration ?? (await navigator.serviceWorker.getRegistration()) ?? null;
    if (!reg) return { status: "unsupported", message: "Service worker is not registered yet." };

    if (!options.silent && Notification.permission === "default") {
      const decision = await Notification.requestPermission();
      if (decision !== "granted") return { status: "denied", message: "Notifications stay off until you allow them." };
    }
    if (Notification.permission !== "granted") {
      return { status: "denied", message: "Notifications are blocked in this browser's settings." };
    }

    const { publicKey } = await getVapidPublicKeyFn();
    if (!publicKey) {
      return { status: "unconfigured", message: "Push is not configured on this deployment." };
    }

    const existing = await reg.pushManager.getSubscription();
    const subscription =
      existing ??
      (await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(publicKey) as BufferSource,
      }));

    const json = subscription.toJSON();
    const token = currentStaffToken();
    if (!token) return { status: "unauthenticated", message: "Sign in as staff to receive notifications." };

    const outcome = await savePushSubscriptionFn({
      data: {
        token,
        endpoint: subscription.endpoint,
        p256dh: json.keys?.p256dh ?? "",
        auth: json.keys?.auth ?? "",
        platform: guessPushPlatform(navigator.userAgent),
        userAgent: navigator.userAgent.slice(0, 300),
      },
    });
    if (!outcome.ok) {
      return {
        status: outcome.code === "not_authenticated" ? "unauthenticated" : "failed",
        message: outcome.message ?? outcome.code,
      };
    }
    return { status: "enabled" };
  } catch (err) {
    return { status: "failed", message: err instanceof Error ? err.message : "Push registration failed." };
  }
}

/** Logout cleanup (server-side deactivation + local unsubscribe). */
export async function pushCleanupOnSignOut(): Promise<void> {
  try {
    if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
    const reg = registration ?? (await navigator.serviceWorker.getRegistration()) ?? null;
    if (!reg) return;
    const subscription = await reg.pushManager.getSubscription();
    if (!subscription) return;
    const token = currentStaffToken();
    if (token) {
      await unsubscribePushFn({ data: { token, endpoint: subscription.endpoint } }).catch(() => undefined);
    }
    await subscription.unsubscribe().catch(() => undefined);
  } catch {
    // never block sign-out on push cleanup
  }
}

/** Worker → app signal from pushsubscriptionchange (silent re-subscribe). */
export function onPushResubscribeRequested(handler: () => void): () => void {
  if (typeof navigator === "undefined" || !("serviceWorker" in navigator)) return () => undefined;
  const listener = (event: MessageEvent) => {
    if (event.data?.type === "mm-push-resubscribe") handler();
  };
  navigator.serviceWorker.addEventListener("message", listener);
  return () => navigator.serviceWorker.removeEventListener("message", listener);
}
