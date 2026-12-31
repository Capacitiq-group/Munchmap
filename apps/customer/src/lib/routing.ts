/**
 * Routing helpers (iteration 6 §C) — pure, unit-testable.
 *
 * - returnTo: auth-gated routes bounce to /sign-in?returnTo=<path>; sign-in
 *   consumes it after login (whitelisted to local paths only).
 * - session expiry: server functions throw a typed SessionExpiredError when
 *   authRefresh 401s; the client maps it to /sign-in?expired=1.
 * - 404 decision: deep-link safety for /restaurant/[slug] and
 *   /discover/[collection].
 */

/** Paths that may host a returnTo target (never off-site). */
const LOCAL_PATH = /^\/[A-Za-z0-9/_\-.,~%+]*$/;

export type ReturnToBuildResult = { ok: true; href: string } | { ok: false; reason: string };

/**
 * Builds the sign-in href for an auth-gated route.
 *   buildSignInRedirect("/order-status")       -> "/sign-in?returnTo=%2Forder-status"
 *   buildSignInRedirect("/order-status", true) -> "/sign-in?expired=1&returnTo=%2Forder-status"
 */
export function buildSignInRedirect(returnTo: string, expired = false): ReturnToBuildResult {
  if (!returnTo || !returnTo.startsWith("/") || !LOCAL_PATH.test(returnTo)) {
    return { ok: false, reason: "not_a_local_path" };
  }
  const params = new URLSearchParams();
  if (expired) params.set("expired", "1");
  params.set("returnTo", returnTo);
  return { ok: true, href: `/sign-in?${params.toString()}` };
}

export type ReturnToParseResult = { ok: true; path: string } | { ok: false; path: "/" };

/**
 * Parses + sanitizes the returnTo search param: local paths only (no
 * `//evil.com`, no `javascript:`), capped at 512 chars, falls back to /.
 */
export function parseReturnTo(value: unknown): ReturnToParseResult {
  if (typeof value !== "string") return { ok: false, path: "/" };
  const trimmed = value.slice(0, 512);
  if (!trimmed.startsWith("/") || trimmed.startsWith("//") || !LOCAL_PATH.test(trimmed)) {
    return { ok: false, path: "/" };
  }
  return { ok: true, path: trimmed };
}

// ------------------------------------------------------------ session expiry

/**
 * Marker thrown by server functions whose authRefresh got a 401. It travels
 * through the Start serialization as a plain Error, so the client matches on
 * the message marker instead of instanceof.
 */
export const SESSION_EXPIRED_MESSAGE = "SessionExpiredError: your session has expired — please sign in again.";

export class SessionExpiredError extends Error {
  constructor() {
    super(SESSION_EXPIRED_MESSAGE);
    this.name = "SessionExpiredError";
  }
}

/** True when a caught error (client or loader) represents an expired session. */
export function isSessionExpiredError(err: unknown): boolean {
  if (err instanceof SessionExpiredError) return true;
  return err instanceof Error && (err.message.includes("SessionExpiredError") || err.message.includes("session expired"));
}

/** The sign-in href with the expired flag, or null when it is not an expiry. */
export function sessionExpiredRedirect(err: unknown, returnTo?: string): string | null {
  if (!isSessionExpiredError(err)) return null;
  const built = buildSignInRedirect(returnTo && returnTo.startsWith("/") ? returnTo : "/", true);
  return built.ok ? built.href : "/sign-in?expired=1";
}

// ------------------------------------------------------------- 404 decision

export type NotFoundDecision = "render_page" | "render_not_found";

/**
 * Deep-link safety for the public restaurant and curated-collection pages:
 * an unknown slug / collection renders the friendly 404 (and the head()
 * robots rule already noindexes it).
 */
export function notFoundDecision(found: boolean): NotFoundDecision {
  return found ? "render_page" : "render_not_found";
}
