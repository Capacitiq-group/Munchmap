/**
 * Auth guard for customer server functions (iteration 6 §C).
 *
 * Every authed server function refreshes the caller's token with authRefresh
 * (the token travels in the request body — no cookies by design). A 401
 * there means the localStorage token expired; instead of returning an
 * ok:false outcome that pages must branch on, the guard THROWS a typed
 * SessionExpiredError so loaders can map it to /sign-in?expired=1
 * (lib/routing.ts sessionExpiredRedirect) and handlers can surface the
 * honest "session expired" notice.
 */
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import { SessionExpiredError } from "../lib/routing";

export interface AuthedCustomer {
  userId: string;
  email: string;
  /** Superuser client for server-side reads/writes (never returned to client). */
  pb: Awaited<ReturnType<typeof getSuperuserClient>>;
  token: string;
}

type AuthRecordLike = { id: unknown; email?: unknown };

function extractUser(auth: { record?: unknown } | null): AuthRecordLike | null {
  const record = auth?.record;
  if (!record || typeof record !== "object" || !(record as { id?: unknown }).id) return null;
  return record as AuthRecordLike;
}

/**
 * Refreshes the user token (401 => SessionExpiredError) and returns the
 * superuser client + the caller's user id. Server-side only.
 */
export async function requireCustomer(token: string): Promise<AuthedCustomer> {
  const env = getPocketbaseEnv();
  const userPb = createUserClient(env, token);
  const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
  const user = extractUser(auth);
  if (!user) throw new SessionExpiredError();
  return {
    userId: String(user.id),
    email: String(user.email ?? ""),
    pb: await getSuperuserClient(env),
    token,
  };
}
