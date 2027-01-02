/**
 * Portal session payloads — pure cookie-shape + expiry math.
 *
 * This module is intentionally free of any SSR/runtime imports so it can be
 * unit-tested in plain node (see src/lib/__tests__/session.test.ts) and
 * imported from both client and server code.
 *
 * Two encrypted http-only cookies own the portal session:
 *  - "numo_portal"          → { token, userId, expiresAt }   (12h)
 *  - "numo_portal_pending"  → { token, userId, email, expiresAt } (5 min)
 *
 * The main cookie appears only after a completed sign-in (password + verified
 * TOTP code when MFA is enrolled). The pending cookie holds the pre-MFA state
 * between the password stage and the TOTP stage.
 */

export const SESSION_COOKIE_NAME = "numo_portal";
export const PENDING_COOKIE_NAME = "numo_portal_pending";

/** 12 hours, in seconds (cookie maxAge) and milliseconds (absolute expiry). */
export const SESSION_MAX_AGE_SECONDS = 60 * 60 * 12;
export const SESSION_TTL_MS = SESSION_MAX_AGE_SECONDS * 1000;

/** Pending MFA state lives for 5 minutes only. */
export const PENDING_MFA_TTL_MS = 5 * 60 * 1000;

export interface PortalSessionPayload {
  /** Member role (iteration-15 permission matrix). */
  role?: "owner" | "manager" | "staff";
  restaurantId?: string;
  token: string;
  userId: string;
  /** Absolute epoch-ms expiry (checked on every read, not just cookie age). */
  expiresAt: number;
}

export interface PendingMfaPayload {
  token: string;
  userId: string;
  email: string;
  expiresAt: number;
}

function isValidExpiry(expiresAt: unknown, now: number): expiresAt is number {
  return typeof expiresAt === "number" && Number.isFinite(expiresAt) && expiresAt > now;
}

export function createPortalSessionPayload(
  token: string,
  userId: string,
  now: number = Date.now(),
  extra?: { role?: "owner" | "manager" | "staff"; restaurantId?: string },
): PortalSessionPayload {
  return {
    token,
    userId,
    expiresAt: now + SESSION_TTL_MS,
    ...(extra?.role ? { role: extra.role } : {}),
    ...(extra?.restaurantId ? { restaurantId: extra.restaurantId } : {}),
  };
}

export function createPendingMfaPayload(
  token: string,
  userId: string,
  email: string,
  now: number = Date.now(),
): PendingMfaPayload {
  return { token, userId, email, expiresAt: now + PENDING_MFA_TTL_MS };
}

/**
 * A portal session is active only while the token exists and the absolute
 * expiry is still in the future. Cookie maxAge and `expiresAt` agree, but the
 * absolute check also survives clock-skewed cookie parsing.
 */
export function isPortalSessionActive(
  payload: PortalSessionPayload | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!payload) return false;
  if (typeof payload.token !== "string" || payload.token.length === 0) return false;
  if (typeof payload.userId !== "string" || payload.userId.length === 0) return false;
  return isValidExpiry(payload.expiresAt, now);
}

export function isPendingMfaValid(
  payload: PendingMfaPayload | null | undefined,
  now: number = Date.now(),
): boolean {
  if (!payload) return false;
  if (typeof payload.token !== "string" || payload.token.length === 0) return false;
  if (typeof payload.userId !== "string" || payload.userId.length === 0) return false;
  return isValidExpiry(payload.expiresAt, now);
}

/** Whole seconds left on a session (never negative). */
export function portalSessionSecondsLeft(
  payload: PortalSessionPayload | null | undefined,
  now: number = Date.now(),
): number {
  if (!payload || !isValidExpiry(payload.expiresAt, now)) return 0;
  return Math.floor((payload.expiresAt - now) / 1000);
}

/** Whole seconds left on the pending MFA window (never negative). */
export function pendingMfaSecondsLeft(
  payload: PendingMfaPayload | null | undefined,
  now: number = Date.now(),
): number {
  if (!payload || !isValidExpiry(payload.expiresAt, now)) return 0;
  return Math.floor((payload.expiresAt - now) / 1000);
}

/** Normalises a partially-populated cookie payload into a typed one or null. */
export function coercePortalSessionPayload(data: Partial<PortalSessionPayload> | null | undefined): PortalSessionPayload | null {
  if (!data || typeof data.token !== "string" || typeof data.userId !== "string" || typeof data.expiresAt !== "number") {
    return null;
  }
  return { token: data.token, userId: data.userId, expiresAt: data.expiresAt };
}

export function coercePendingMfaPayload(data: Partial<PendingMfaPayload> | null | undefined): PendingMfaPayload | null {
  if (
    !data ||
    typeof data.token !== "string" ||
    typeof data.userId !== "string" ||
    typeof data.email !== "string" ||
    typeof data.expiresAt !== "number"
  ) {
    return null;
  }
  return { token: data.token, userId: data.userId, email: data.email, expiresAt: data.expiresAt };
}
