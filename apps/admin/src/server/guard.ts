/**
 * Server-side staff guard for every admin server function.
 *
 * The client's PocketBase token is re-validated HERE (authRefresh), and the
 * account_type must be "staff". Superuser operations are proxied through a
 * superuser client AFTER this role check — the browser never holds
 * superuser credentials.
 */
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@munchmap/types";
import type PocketBase from "pocketbase";

export interface StaffContext {
  staffUserId: string;
  /** Staff account email — the TOTP label for MFA verification. */
  email: string;
  /** Superuser-authenticated client for domain operations. */
  pb: PocketBase;
}

export class StaffGuardError extends Error {
  constructor(
    public readonly code: "not_authenticated" | "forbidden",
    message: string,
  ) {
    super(message);
  }
}

export async function requireStaff(token: string | undefined | null): Promise<StaffContext> {
  if (!token) {
    throw new StaffGuardError("not_authenticated", "Sign in as platform staff.");
  }
  const env = getPocketbaseEnv();
  const userPb = createUserClient(env, token);
  const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
  if (!auth) {
    throw new StaffGuardError("not_authenticated", "Session expired — sign in again.");
  }
  if (auth.record.account_type !== "staff") {
    throw new StaffGuardError("forbidden", "This console is restricted to MunchMap platform staff.");
  }
  const pb = await getSuperuserClient(env);
  return { staffUserId: String(auth.record.id), email: String(auth.record.email ?? ""), pb };
}
