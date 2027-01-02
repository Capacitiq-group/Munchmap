/**
 * Shared guard + error mapping for the iteration-3 domain server functions.
 *
 * Every function:
 *  1. reads the encrypted session cookie (session.server.ts),
 *  2. loads the PocketBase membership with the superuser client (read-only
 *     domain logic in @numo/api decides whether the user has access),
 *  3. only then touches data — superuser client for locked collections
 *     (orders, restaurant_profiles, media_assets, subscriptions), the
 *     user's own token for rule-filtered reads/writes (menu, tables, tickets).
 *
 * GuardError is thrown internally and mapped by toFnError into a stable,
 * serialisable FnError payload. PocketBase ClientResponseError statuses map
 * onto "forbidden"/"not_found"/"invalid_input" so collection rules that
 * reject a user-token write surface as honest, non-leaky errors.
 */

import type PocketBase from "pocketbase";
import type { FnError } from "../lib/api-types.js";
import { PermissionError, can } from "@numo/api";
import type { AuthSessionRestaurant } from "@numo/api";
import type { PortalSessionPayload } from "../lib/session-core.js";

interface ServerDepsShape {
  api: typeof import("@numo/api");
  session: typeof import("../lib/session.server.js");
  pb: typeof import("./pb.server.js");
  req: typeof import("../lib/request.server.js");
}

export async function loadServerDeps(): Promise<ServerDepsShape> {
  const [api, session, pb, req] = await Promise.all([
    import("@numo/api"),
    import("../lib/session.server.js"),
    import("./pb.server.js"),
    import("../lib/request.server.js"),
  ]);
  return { api, session, pb, req };
}

export class GuardError extends Error {
  constructor(
    public readonly code: string,
    public readonly details?: Record<string, string>,
  ) {
    super(code);
  }
}

export interface GuardedContext {
  deps: ServerDepsShape;
  session: PortalSessionPayload;
  /** Superuser client — use only AFTER the membership check below. */
  suPb: PocketBase;
  /** Rule-filtered client acting as the signed-in user. */
  userPb: PocketBase;
  userId: string;
  restaurantId: string;
  membership: AuthSessionRestaurant;
  /** Member role for capability checks (iteration-16 §1). */
  role: "owner" | "manager" | "staff";
}

/**
 * Session + membership gate shared by every domain server function. Throws
 * GuardError when unauthenticated or not linked to a restaurant.
 */
export async function requireMembership(): Promise<GuardedContext> {
  const deps = await loadServerDeps();
  const session = await deps.session.readPortalSession();
  if (!session) {
    throw new GuardError("invalid_credentials");
  }
  const suPb = await deps.pb.superuserPb();
  const membership = await deps.api.loadMembership(suPb, session.userId);
  if (!membership) {
    throw new GuardError("no_restaurant_access");
  }
  return {
    deps,
    session,
    suPb,
    userPb: deps.pb.userPb(session.token),
    userId: session.userId,
    restaurantId: membership.restaurant.id,
    membership: membership.restaurant,
    role: (membership.role ?? "owner") as "owner" | "manager" | "staff",
  };
}

/**
 * Capability gate (iteration-16 §1): requireMembership + the locked
 * permission matrix. Throws PermissionError when the signed-in member's
 * role may not perform the capability — server-side enforcement, never
 * UI-only.
 */
export async function requireCapability(
  capability: import("@numo/api").Capability,
): Promise<GuardedContext> {
  const ctx = await requireMembership();
  if (!can(ctx.role, capability)) {
    throw new PermissionError(capability);
  }
  return ctx;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

/** Maps any thrown value onto a stable, serialisable failed FnResult payload. */
export async function toFnError(error: unknown): Promise<{ ok: false; error: FnError }> {
  const { ProfileValidationError, OrderValidationError, SubscriptionError } = await import(
    "@numo/api"
  );

  if (error instanceof GuardError) {
    return { ok: false, error: error.details ? { code: error.code, details: error.details } : { code: error.code } };
  }
  if (error instanceof ProfileValidationError) {
    return {
      ok: false,
      error: {
        code: error.code,
        details: error.fieldErrors,
        message: error.fieldErrors ? Object.values(error.fieldErrors)[0] : undefined,
      },
    };
  }
  if (error instanceof OrderValidationError) {
    return {
      ok: false,
      error: {
        code: error.code,
        details: error.fieldErrors,
        message: error.fieldErrors ? Object.values(error.fieldErrors)[0] : undefined,
      },
    };
  }
  if (error instanceof SubscriptionError) {
    return { ok: false, error: { code: error.code } };
  }
  // PocketBase SDK errors (rule rejections, not-found, network).
  if (isRecord(error) && typeof error.status === "number") {
    const status = error.status;
    if (status === 403 || status === 401) return { ok: false, error: { code: "forbidden" } };
    if (status === 404) return { ok: false, error: { code: "not_found" } };
    if (status === 400) {
      const response = isRecord(error.response) ? error.response : {};
      const data = isRecord(response.data) ? response.data : {};
      const details: Record<string, string> = {};
      for (const [field, entry] of Object.entries(data)) {
        if (isRecord(entry) && typeof entry.message === "string") {
          details[field] = entry.message;
        }
      }
      return {
        ok: false,
        error: { code: "invalid_input", details: Object.keys(details).length ? details : undefined },
      };
    }
  }
  console.error("[portal] unexpected server error", error);
  return { ok: false, error: { code: "unexpected" } };
}

/** Builds a successful FnResult payload. */
export function fnOk<T>(data: T): { ok: true; data: T } {
  return { ok: true, data };
}

/** Builds a failed FnResult payload from a code + optional field errors. */
export function fnError(code: string, details?: Record<string, string>): { ok: false; error: FnError } {
  return { ok: false, error: details ? { code, details } : { code } };
}

// ---------------------------------------------------------------------------
// small record helpers shared by the domain functions
// ---------------------------------------------------------------------------

export function str(record: Record<string, unknown>, field: string, fallback = ""): string {
  const value = record[field];
  return value === null || value === undefined ? fallback : String(value);
}

export function num(record: Record<string, unknown>, field: string, fallback = 0): number {
  const value = Number(record[field]);
  return Number.isFinite(value) ? value : fallback;
}

export function bool(record: Record<string, unknown>, field: string): boolean {
  return record[field] === true;
}

export function parseJson(value: unknown): unknown {
  if (typeof value !== "string") return value ?? null;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return null;
  }
}
