/**
 * Routing helpers (iteration 6): returnTo builder/parser for the
 * login-redirect flow, the 404 copy helper and the session-expired mapping.
 * Pure functions — unit-tested in src/lib/__tests__/routing.test.ts.
 *
 * Guard flow: an unauthenticated hit on a protected path is redirected to
 * `/auth/login?returnTo=<encoded path>`; after a successful sign-in the
 * login screen navigates to parseReturnTo(search.returnTo) — never to an
 * external URL (open-redirect guard below).
 */

export const LOGIN_PATH = "/auth/login";
export const DEFAULT_RETURN_TO = "/app/dashboard";

/** Only same-app absolute paths are eligible return targets. */
export function safeInternalPath(path: string): boolean {
  if (!path.startsWith("/")) return false;
  if (path.startsWith("//")) return false; // protocol-relative URL
  if (path.includes("://")) return false; // any scheme
  if (/[\s"'<>]/.test(path)) return false; // no whitespace/markup tricks
  return true;
}

/** Encodes an app path for the returnTo search param. */
export function buildReturnTo(path: string): string {
  return encodeURIComponent(path || DEFAULT_RETURN_TO);
}

/**
 * Parses the returnTo search param back into a safe internal path. Anything
 * suspicious (external, protocol-relative, encoded scheme) falls back to the
 * dashboard — the redirect can never leave the portal.
 */
export function parseReturnTo(value: string | null | undefined): string {
  if (!value) return DEFAULT_RETURN_TO;
  let decoded = value;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return DEFAULT_RETURN_TO;
  }
  if (!safeInternalPath(decoded)) return DEFAULT_RETURN_TO;
  return decoded;
}

/** Convenience: the full login URL (path + query) for a protected location. */
export function loginPathWithReturnTo(path: string): string {
  return `${LOGIN_PATH}?returnTo=${buildReturnTo(path)}`;
}

/**
 * Session-expired mapping: the portal's server functions surface an
 * `invalid_credentials` error code when the encrypted session cookie is
 * missing/expired (their 401-equivalent). Screens map that code onto this
 * message; the message doubles as the login-screen notice after a redirect.
 */
export const SESSION_EXPIRED_MESSAGE = "Your session has expired — sign in again to continue.";

export function isSessionExpiredCode(code: string): boolean {
  return code === "invalid_credentials";
}

export function sessionExpiredNotice(code: string): string | null {
  return isSessionExpiredCode(code) ? SESSION_EXPIRED_MESSAGE : null;
}

/** The 404 copy helper — one place so the screen and tests agree. */
export function notFoundCopy(path?: string): { code: string; title: string; message: string } {
  const cleaned = ((path ?? "").split("?")[0] ?? "").split("#")[0] ?? "";
  return {
    code: "404",
    title: "Page not found",
    message: cleaned
      ? `Nothing lives at ${cleaned}. It may have moved, or the address may be mistyped.`
      : "The page you were looking for doesn't exist.",
  };
}
