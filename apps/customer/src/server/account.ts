/**
 * Account-server functions (iteration-14 §2): password recovery and customer
 * MFA — thin wrappers over services/api with the same security semantics as
 * the restaurant portal (token-verified, server-side enforcement).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  requestPasswordReset,
  resetPassword,
  startMfaSetup,
  confirmMfaSetup,
  getPocketbaseEnv,
} from "@numo/api";
import { PB_COLLECTIONS, createUserClient, getSuperuserClient } from "@numo/types";
import type { RequestSignals } from "@numo/api";

const requestResetSchema = z.object({ email: z.string().email().max(200) });
export const requestPasswordResetFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => requestResetSchema.parse(i))
  .handler(async ({ data }): Promise<{ ok: true }> => {
    const env = getPocketbaseEnv();
    await requestPasswordReset(
      await getSuperuserClient(env),
      data,
      { ip: "0.0.0.0", userAgent: "customer-portal" } as unknown as RequestSignals,
    );
    // Always ok: never reveal whether the account exists.
    return { ok: true };
  });

const resetSchema = z.object({
  token: z.string().min(1).max(200),
  password: z.string().min(10).max(72),
});
export const resetPasswordFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => resetSchema.parse(i))
  .handler(async ({ data }): Promise<{ ok: boolean; message?: string }> => {
    const env = getPocketbaseEnv();
    try {
      await resetPassword(await getSuperuserClient(env), data, { ip: "0.0.0.0", userAgent: "customer-portal" } as unknown as RequestSignals);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Reset failed." };
    }
  });

// ---- customer MFA (optional at login; stored in restaurant_mfa keyed by user) ----
const tokenSchema = z.object({ token: z.string().min(1) });
export const mfaSetupStartFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => tokenSchema.parse(i))
  .handler(async ({ data }) => {
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    return startMfaSetup(pb, data.token);
  });

const confirmSchema = z.object({ token: z.string().min(1), handle: z.string().min(1), code: z.string().min(6).max(8) });
export const mfaSetupConfirmFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => confirmSchema.parse(i))
  .handler(async ({ data }) => {
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    return confirmMfaSetup(pb, data.token, { handle: data.handle, code: data.code }, { ip: "0.0.0.0", userAgent: "customer-portal" } as unknown as RequestSignals);
  });

// Disable = verify password (prevents session-hijack removal), then
// deactivate the enrolment row — mirroring the portal's recovery flow.
const disableSchema = z.object({ token: z.string().min(1), password: z.string().min(1) });
export const mfaDisableFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => disableSchema.parse(i))
  .handler(async ({ data }): Promise<{ ok: boolean; message?: string }> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { ok: false, message: "Sign in again." };
    try {
      await userPb.collection(PB_COLLECTIONS.users).authWithPassword(String(auth.record.email), data.password);
    } catch {
      return { ok: false, message: "Password incorrect." };
    }
    const pb = await getSuperuserClient(env);
    const rows = await pb
      .collection(PB_COLLECTIONS.restaurantMfa)
      .getFullList({ filter: `user = "${auth.record.id.replace(/"/g, "")}" && active = true`, requestKey: null })
      .catch(() => []);
    for (const row of rows) {
      await pb.collection(PB_COLLECTIONS.restaurantMfa).update(row.id, { active: false });
    }
    return { ok: rows.length > 0 };
  });

export const mfaStatusFn = createServerFn({ method: "GET" })
  .validator((i: unknown) => tokenSchema.parse(i))
  .handler(async ({ data }): Promise<{ enabled: boolean }> => {
    const env = getPocketbaseEnv();
    const userPb = createUserClient(env, data.token);
    const auth = await userPb.collection(PB_COLLECTIONS.users).authRefresh().catch(() => null);
    if (!auth) return { enabled: false };
    const pb = await getSuperuserClient(env);
    const rows = await pb
      .collection(PB_COLLECTIONS.restaurantMfa)
      .getFullList({ filter: `user = "${auth.record.id.replace(/"/g, "")}" && active = true`, requestKey: null })
      .catch(() => []);
    return { enabled: rows.length > 0 };
  });
