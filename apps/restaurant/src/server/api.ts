/**
 * Portal server functions (TanStack Start `createServerFn`).
 *
 * Every function is an isomorphic wrapper: on the client it is compiled down
 * to an RPC stub; the handler body only ever runs on the server. That is why
 * ALL server-only dependencies (@numo/api, the session cookies, the
 * PocketBase clients, request signals) are imported dynamically INSIDE the
 * handler — they never enter the client bundle, and the TanStack Start import
 * protection never sees a server-only module in a client graph.
 *
 * Cookie side-effects (write/clear the session) happen inside the handlers so
 * Set-Cookie headers ride on the same response.
 *
 * Every function returns a serialisable ApiResult<T>; domain errors
 * (AuthError, ConfigurationError) are mapped to stable error codes.
 */

import { createServerFn } from "@tanstack/react-start";
import type { AuthErrorCode } from "@numo/api";
import type {
  ApiResult,
  LoginOutcome,
  MfaSetupStartDto,
  OrdersListDto,
  PortalStatus,
  SecurityOverviewDto,
} from "../lib/api-types.js";
import type { AuthSessionUser, PortalSessionState } from "@numo/api";

/** Runtime shape of the server-only dependencies, loaded lazily per call. */
interface ServerDeps {
  api: typeof import("@numo/api");
  session: typeof import("../lib/session.server.js");
  pb: typeof import("./pb.server.js");
  req: typeof import("../lib/request.server.js");
}

async function loadDeps(): Promise<ServerDeps> {
  const [api, session, pb, req] = await Promise.all([
    import("@numo/api"),
    import("../lib/session.server.js"),
    import("./pb.server.js"),
    import("../lib/request.server.js"),
  ]);
  return { api, session, pb, req };
}

function errorPayload(code: AuthErrorCode, details?: Record<string, string>): { ok: false; error: { code: AuthErrorCode; details?: Record<string, string> } } {
  return details ? { ok: false, error: { code, details } } : { ok: false, error: { code } };
}

/** Maps any thrown value onto a stable, serialisable error payload. */
async function toApiError(error: unknown): Promise<{ ok: false; error: { code: AuthErrorCode; details?: Record<string, string> } }> {
  const { AuthError, ConfigurationError } = await import("@numo/api");
  if (error instanceof AuthError) {
    return errorPayload(error.code, error.details);
  }
  if (error instanceof ConfigurationError) {
    return errorPayload("not_configured");
  }
  console.error("[portal] unexpected server error", error);
  return errorPayload("unexpected");
}

/**
 * Full portal status machine for the current cookie state:
 * unauthenticated | mfa_required | unverified | mfa_setup_required |
 * no_restaurant_access | suspended | active.
 */
export const portalStatusFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<ApiResult<PortalSessionState>> => {
    try {
      const deps = await loadDeps();
      const session = await deps.session.readPortalSession();
      const pb = await deps.pb.superuserPb();
      const state = await deps.api.currentSession(pb, session?.token ?? null);
      return { ok: true, data: state };
    } catch (error) {
      return await toApiError(error);
    }
  },
);

/** Stage 1 + stage 2 of the two-stage sign-in. */
export const loginFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { email: string; password: string })
  .handler(async ({ data }): Promise<ApiResult<LoginOutcome>> => {
    try {
      const deps = await loadDeps();
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.login(pb, { email: data.email, password: data.password }, signals);

      if (result.next === "mfa_required") {
        await deps.session.writePendingMfa(result.pendingToken, result.userId, result.email);
        return { ok: true, data: { next: "mfa_required", email: result.email } };
      }

      await deps.session.clearPendingMfa();
      const state = await deps.api.currentSession(pb, result.token);
      // Carry the member role + restaurant into the session (iteration-15
      // permission matrix — server functions re-check per call).
      await deps.session.writePortalSession(result.token, result.user.id, {
        role: state.role,
        restaurantId: state.restaurant?.id,
      });
      return { ok: true, data: { next: result.next, status: state.status, user: result.user, role: state.role } };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Stage 2 completion: verify the TOTP code against the pending cookie. */
export const verifyMfaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { code: string })
  .handler(async ({ data }): Promise<ApiResult<LoginOutcome>> => {
    try {
      const deps = await loadDeps();
      const pending = await deps.session.readPendingMfa();
      if (!pending) {
        return errorPayload("mfa_challenge_expired");
      }
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.verifyMfaChallenge(pb, pending.token, data.code, signals);

      if (result.next === "mfa_required") {
        // Not reachable (the challenge is verified here), but keep the shape.
        return { ok: true, data: { next: "mfa_required", email: pending.email } };
      }

      await deps.session.clearPendingMfa();
      const state = await deps.api.currentSession(pb, result.token);
      // Carry the member role + restaurant into the session (iteration-15
      // permission matrix — server functions re-check per call).
      await deps.session.writePortalSession(result.token, result.user.id, {
        role: state.role,
        restaurantId: state.restaurant?.id,
      });
      return { ok: true, data: { next: result.next, status: state.status, user: result.user, role: state.role } };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Creates user + draft restaurant + owner membership, sends the verify email. */
export const registerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as {
    name: string;
    restaurantName: string;
    email: string;
    password: string;
    passwordConfirm: string;
  })
  .handler(async ({ data }): Promise<ApiResult<{ emailSent: boolean; email: string }>> => {
    try {
      const deps = await loadDeps();
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.register(pb, data, signals);
      return { ok: true, data: result };
    } catch (error) {
      return await toApiError(error);
    }
  });

/**
 * Starts TOTP enrolment for the signed-in user. Replacing an active
 * enrolment requires the password (mfa_already_setup otherwise).
 */
export const mfaSetupStartFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { password?: string })
  .handler(async ({ data }): Promise<ApiResult<MfaSetupStartDto>> => {
    try {
      const deps = await loadDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        return errorPayload("invalid_credentials");
      }
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.startMfaSetup(pb, session.token, data.password);
      return { ok: true, data: result };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Confirms enrolment: verifies the code against the encrypted handle. */
export const mfaSetupConfirmFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { handle: string; code: string })
  .handler(async ({ data }): Promise<ApiResult<{ replaced: boolean }>> => {
    try {
      const deps = await loadDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        return errorPayload("invalid_credentials");
      }
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.confirmMfaSetup(pb, session.token, data, signals);
      return { ok: true, data: result };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Auto-confirms a verification link token (bound to the "unverified" state). */
export const verifyEmailFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { token: string })
  .handler(async ({ data }): Promise<ApiResult<{ verified: true }>> => {
    try {
      const deps = await loadDeps();
      const pb = await deps.pb.superuserPb();
      const result = await deps.api.verifyEmail(pb, data.token);
      return { ok: true, data: result };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Neutral resend (never reveals whether the account exists). */
export const resendVerificationFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { email: string })
  .handler(async ({ data }): Promise<ApiResult<{ sent: true }>> => {
    try {
      const deps = await loadDeps();
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      await deps.api.resendVerification(pb, data.email, signals);
      return { ok: true, data: { sent: true } };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Neutral forgot-password (always succeeds from the caller's perspective). */
export const forgotPasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { email: string })
  .handler(async ({ data }): Promise<ApiResult<{ sent: true }>> => {
    try {
      const deps = await loadDeps();
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      await deps.api.requestPasswordReset(pb, data, signals);
      return { ok: true, data: { sent: true } };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Completes a password reset with the emailed HMAC token. */
export const resetPasswordFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { token: string; password: string; passwordConfirm: string })
  .handler(async ({ data }): Promise<ApiResult<{ reset: true }>> => {
    try {
      const deps = await loadDeps();
      const signals = deps.req.requestSignals();
      const pb = await deps.pb.superuserPb();
      await deps.api.resetPassword(pb, data, signals);
      return { ok: true, data: { reset: true } };
    } catch (error) {
      return await toApiError(error);
    }
  });

/** Signs out: records the event best-effort and drops both cookies. */
export const signOutFn = createServerFn({ method: "POST" }).handler(async (): Promise<ApiResult<{ signedOut: true }>> => {
  try {
    const deps = await loadDeps();
    const session = await deps.session.readPortalSession();
    if (session) {
      const pb = await deps.pb.superuserPb();
      await deps.api.signOut(pb, session.token, session.userId).catch(() => undefined);
    }
    await deps.session.clearAllPortalCookies();
    return { ok: true, data: { signedOut: true } };
  } catch (error) {
    // Signing out must always succeed from the client's perspective.
    try {
      const deps = await loadDeps();
      await deps.session.clearAllPortalCookies();
    } catch {
      // ignore
    }
    return await toApiError(error);
  }
});

/** Security activity feed for the settings panel. */
export const securityOverviewFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<ApiResult<SecurityOverviewDto>> => {
    try {
      const deps = await loadDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        return errorPayload("invalid_credentials");
      }
      const pb = await deps.pb.superuserPb();
      const overview = await deps.api.securityOverview(pb, session.token);
      return { ok: true, data: overview };
    } catch (error) {
      return await toApiError(error);
    }
  },
);

/**
 * Order list for the signed-in user's restaurant (user token; rules decide
 * read access). Iteration 6: optional search filters — order-reference
 * substring, date range and status/channel facets. The filter payload is
 * built by lib/order-filters.ts (validated client-side, re-normalised here);
 * all facet values are sanitised before they touch the PocketBase filter
 * string (quotes/backslashes stripped).
 */
export const ordersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => (input ?? {}) as { query?: string; from?: string; to?: string; status?: string; channel?: string })
  .handler(async ({ data }): Promise<ApiResult<import("../lib/api-types.js").OrdersFilteredDto>> => {
    try {
      const deps = await loadDeps();
      const session = await deps.session.readPortalSession();
      if (!session) {
        return errorPayload("invalid_credentials");
      }
      const { PB_COLLECTIONS } = await import("@numo/types");
      const suPb = await deps.pb.superuserPb();
      const membership = await deps.api.loadMembership(suPb, session.userId);
      if (!membership) {
        return { ok: true, data: { orders: [], restaurantName: null, total: 0 } };
      }

      // Normalise the filter facets defensively (the client builder has
      // already validated them — never trust that blindly).
      const clean = (value: unknown, max: number): string =>
        String(value ?? "")
          .replace(/["\\]/g, "")
          .trim()
          .slice(0, max);
      const query = clean(data?.query, 40);
      const from = clean(data?.from, 10);
      const to = clean(data?.to, 10);
      const status = clean(data?.status, 40);
      const channel = clean(data?.channel, 40);
      const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
      const validFrom = DATE_RE.test(from) ? from : "";
      const validTo = DATE_RE.test(to) ? to : "";

      const clauses = [`restaurant = "${membership.restaurant.id}"`];
      if (query) clauses.push(`order_reference ~ "${query}"`);
      if (validFrom) clauses.push(`created >= "${validFrom} 00:00:00.000Z"`);
      if (validTo) clauses.push(`created <= "${validTo} 23:59:59.999Z"`);
      if (status) clauses.push(`status = "${status}"`);
      if (channel) clauses.push(`channel = "${channel}"`);
      const filter = clauses.join(" && ");

      // Query orders with the USER's token — collection rules decide read access.
      const pb = deps.pb.userPb(session.token);
      const list = await pb.collection(PB_COLLECTIONS.orders).getList(1, 50, {
        filter,
        sort: "-created",
        requestKey: null,
      });
      // Delivery job status (worker-driven) — superuser read, scoped to the
      // restaurant we have just proven membership for.
      const jobRows = await suPb
        .collection(PB_COLLECTIONS.deliveryJobs)
        .getFullList({
          filter: `restaurant = "${membership.restaurant.id}"`,
          requestKey: null,
        })
        .catch(() => []);
      const jobStatusByOrder = new Map(
        jobRows.map((job) => [String((job as unknown as Record<string, unknown>).order ?? ""), String((job as unknown as Record<string, unknown>).status ?? "")]),
      );
      return {
        ok: true,
        data: {
          restaurantName: membership.restaurant.name,
          total: list.totalItems,
          orders: list.items.map((order) => {
            const r = order as unknown as Record<string, unknown>;
            return {
              id: order.id,
              orderReference: String(r.order_reference ?? ""),
              status: String(r.status ?? ""),
              paymentStatus: String(r.payment_status ?? ""),
              paymentMethod: String(r.payment_method ?? ""),
              channel: String(r.channel ?? ""),
              deliveryMode: String(r.delivery_mode ?? ""),
              isGroupOrder: r.is_group_order === true,
              orderTotalCents: Number(r.order_total_cents ?? 0),
              submittedAt: r.submitted_at ? String(r.submitted_at) : null,
              createdAt: order.created,
              deliveryJobStatus: jobStatusByOrder.get(order.id) ?? null,
            };
          }),
        },
      };
    } catch (error) {
      return await toApiError(error);
    }
  });

export type { PortalStatus, AuthSessionUser };
