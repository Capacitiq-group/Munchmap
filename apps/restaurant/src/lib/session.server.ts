/**
 * Server-only session layer for the restaurant portal.
 *
 * Uses TanStack Start's `useSession` server utility to hold the PocketBase
 * token in encrypted, http-only cookies:
 *  - "numo_portal"         12h maxAge — signed-in session {token, userId, expiresAt}
 *  - "numo_portal_pending"  5m maxAge — pre-MFA state {token, userId, email, expiresAt}
 *
 * The cookie password is SESSION_SECRET (>= 32 chars). Cookies are sameSite
 * lax and secure in production. Absolute expiry is re-checked on every read
 * via the pure helpers in session-core.ts.
 *
 * Import this module ONLY from server code (server function handlers import
 * it dynamically so it never enters the client bundle).
 */

import { useSession } from "@tanstack/react-start/server";
import { getSessionSecret, isProduction } from "@numo/api";
import {
  PENDING_COOKIE_NAME,
  SESSION_COOKIE_NAME,
  SESSION_MAX_AGE_SECONDS,
  SESSION_TTL_MS,
  PENDING_MFA_TTL_MS,
  coercePendingMfaPayload,
  coercePortalSessionPayload,
  createPendingMfaPayload,
  createPortalSessionPayload,
  isPendingMfaValid,
  isPortalSessionActive,
  type PendingMfaPayload,
  type PortalSessionPayload,
} from "./session-core.js";

interface PortalSessionData {
  token: string;
  userId: string;
  expiresAt: number;
}

interface PendingSessionData {
  token: string;
  userId: string;
  email: string;
  expiresAt: number;
}

function baseCookie() {
  return {
    httpOnly: true,
    sameSite: "lax" as const,
    secure: isProduction(),
    path: "/",
  };
}

function portalSessionConfig() {
  return {
    name: SESSION_COOKIE_NAME,
    password: getSessionSecret(),
    maxAge: SESSION_MAX_AGE_SECONDS,
    cookie: baseCookie(),
    sessionHeader: false as const,
  };
}

function pendingSessionConfig() {
  return {
    name: PENDING_COOKIE_NAME,
    password: getSessionSecret(),
    maxAge: Math.floor(PENDING_MFA_TTL_MS / 1000),
    cookie: baseCookie(),
    sessionHeader: false as const,
  };
}

// ---------------------------------------------------------------------------
// main session (signed in)
// ---------------------------------------------------------------------------

export async function writePortalSession(
  token: string,
  userId: string,
  extra?: { role?: "owner" | "manager" | "staff"; restaurantId?: string },
): Promise<void> {
  const session = await useSession<PortalSessionData>(portalSessionConfig());
  await session.update(createPortalSessionPayload(token, userId, Date.now(), extra));
}

export async function readPortalSession(): Promise<PortalSessionPayload | null> {
  const session = await useSession<PortalSessionData>(portalSessionConfig());
  const payload = coercePortalSessionPayload(session.data as Partial<PortalSessionData>);
  return isPortalSessionActive(payload, Date.now()) ? payload : null;
}

export async function portalSessionTtlSeconds(): Promise<number> {
  const payload = await readPortalSession();
  if (!payload) return 0;
  return Math.max(0, Math.floor((payload.expiresAt - Date.now()) / 1000));
}

export async function clearPortalSession(): Promise<void> {
  const session = await useSession<PortalSessionData>(portalSessionConfig());
  await session.clear();
}

// ---------------------------------------------------------------------------
// pending MFA state (between password and TOTP stages)
// ---------------------------------------------------------------------------

export async function writePendingMfa(token: string, userId: string, email: string): Promise<void> {
  const session = await useSession<PendingSessionData>(pendingSessionConfig());
  await session.update(createPendingMfaPayload(token, userId, email, Date.now()));
}

export async function readPendingMfa(): Promise<PendingMfaPayload | null> {
  const session = await useSession<PendingSessionData>(pendingSessionConfig());
  const payload = coercePendingMfaPayload(session.data as Partial<PendingSessionData>);
  return isPendingMfaValid(payload, Date.now()) ? payload : null;
}

export async function pendingMfaTtlSeconds(): Promise<number> {
  const payload = await readPendingMfa();
  if (!payload) return 0;
  return Math.max(0, Math.floor((payload.expiresAt - Date.now()) / 1000));
}

export async function clearPendingMfa(): Promise<void> {
  const session = await useSession<PendingSessionData>(pendingSessionConfig());
  await session.clear();
}

/** Signs out everywhere: drops both cookies. */
export async function clearAllPortalCookies(): Promise<void> {
  await clearPortalSession();
  await clearPendingMfa();
}

export { SESSION_TTL_MS };
