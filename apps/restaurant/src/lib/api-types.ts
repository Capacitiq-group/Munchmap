/**
 * Client-safe shared types for the portal's server-function results.
 *
 * No runtime imports from server-only packages here — the only @munchmap/api
 * references are `import type`, which compile away.
 */

import type { AuthErrorCode, AuthSessionUser, PortalSessionState } from "@munchmap/api";

export type PortalStatus = PortalSessionState["status"];

export type AuthErrorPayload = {
  code: AuthErrorCode;
  details?: Record<string, string>;
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AuthErrorPayload };

/** Outcome of the two-stage login (and of the MFA challenge step). */
export interface LoginOutcome {
  next: "signed_in" | "unverified" | "mfa_required";
  /** Portal status computed right after the session cookie was written. */
  status?: PortalStatus;
  user?: AuthSessionUser;
  /** Present only while next === "mfa_required". */
  email?: string;
}

export interface MfaSetupStartDto {
  secret: string;
  handle: string;
  qrDataUrl: string;
  replacing: boolean;
}

export interface SecurityActivityDto {
  id: string;
  event: string;
  deviceSummary: string;
  approximateLocation: string;
  unfamiliar: boolean;
  createdAt: string;
}

export interface SecurityOverviewDto {
  user: AuthSessionUser;
  mfaEnabled: boolean;
  mfaConfirmedAt: string | null;
  membership: { restaurant: { id: string; name: string; status: string; slug: string; role: string } } | null;
  activity: SecurityActivityDto[];
}

export interface OrderListItem {
  id: string;
  orderReference: string;
  status: string;
  paymentStatus: string;
  orderTotalCents: number;
  submittedAt: string | null;
}

export interface OrdersListDto {
  orders: OrderListItem[];
  restaurantName: string | null;
}
