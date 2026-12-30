/**
 * PocketBase client factories.
 *
 * Two clients, one rule:
 *  - createUserClient(token): rule-filtered client acting as the signed-in
 *    user. One instance per request — auth state must never leak across
 *    requests.
 *  - getSuperuserClient(): module-level singleton that re-authenticates
 *    against `_superusers` (current PocketBase; the legacy `/api/admins`
 *    endpoint no longer exists) when the cached token is stale.
 *
 * The superuser client is for server-side domain code only (services/api,
 * TanStack Start server functions). It must never decide whether a user is
 * authorised — authorisation is domain logic; this client just performs it.
 */

import PocketBase from "pocketbase";

/** How often the superuser client re-authenticates (tokens are short-lived). */
const SUPERUSER_REAUTH_AFTER_MS = 5 * 60 * 1000;

export interface PocketBaseEnv {
  /** Browser-visible URL (may be a different host than the server URL). */
  browserUrl: string;
  /** Server-side URL. */
  serverUrl: string;
  superuserEmail?: string;
  superuserPassword?: string;
}

export function createUserClient(env: PocketBaseEnv, token?: string): PocketBase {
  const pb = new PocketBase(env.serverUrl);
  pb.autoCancellation(false);
  if (token) {
    pb.authStore.save(token, null);
  }
  return pb;
}

export interface SuperuserClientHolder {
  pb: PocketBase;
  lastAuthAt: number;
}

let holder: SuperuserClientHolder | null = null;

export function resetSuperuserClient(): void {
  holder = null;
}

/**
 * Returns a superuser-authenticated PocketBase client (server-side only).
 * Throws if superuser credentials are not configured — callers translate
 * that into their own "not configured" error, never a raw leak.
 */
export async function getSuperuserClient(env: PocketBaseEnv): Promise<PocketBase> {
  if (!env.superuserEmail || !env.superuserPassword) {
    throw new Error(
      "PocketBase superuser credentials are not configured (POCKETBASE_ADMIN_EMAIL / POCKETBASE_ADMIN_PASSWORD)",
    );
  }
  const now = Date.now();
  if (!holder) {
    const pb = new PocketBase(env.serverUrl);
    pb.autoCancellation(false);
    holder = { pb, lastAuthAt: 0 };
  }
  const stale = now - holder.lastAuthAt > SUPERUSER_REAUTH_AFTER_MS;
  if (stale) {
    await holder.pb
      .collection("_superusers")
      .authWithPassword(env.superuserEmail, env.superuserPassword);
    holder.lastAuthAt = now;
  }
  return holder.pb;
}

/** Browser client for public reads (menus, restaurants, cuisines). */
export function createBrowserClient(browserUrl: string): PocketBase {
  const pb = new PocketBase(browserUrl);
  pb.autoCancellation(false);
  return pb;
}
