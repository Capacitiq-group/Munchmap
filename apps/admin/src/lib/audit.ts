/**
 * Pure admin helpers for iteration 6 — shared with the vitest test. No
 * PocketBase imports: builders here are called from server functions AFTER
 * requireStaff, and the tests assert their payloads without a database.
 *
 * ADMIN AUDIT LOG (append-only, schema admin_audit_log):
 *   actor (rel users) · action (7 selects) · target_collection · target_id ·
 *   reason (required, ≤500). Every manual override in this console MUST write
 *   one of these rows via buildAuditLogPayload — that is the point.
 */

// ------------------------------------------------------------ audit payloads

/** The complete action select on admin_audit_log — no other values exist. */
export const AUDIT_ACTIONS = [
  "kyc_override",
  "subscription_waiver",
  "subscription_paid",
  "trial_extended",
  "force_renew",
  "user_suspended",
  "user_reinstated",
] as const;

export type AuditAction = (typeof AUDIT_ACTIONS)[number];

/** Collections this console targets with audit entries. */
export const AUDIT_TARGET_COLLECTIONS = {
  restaurants: "restaurants",
  organisations: "organisations",
  users: "users",
} as const;

/** Human labels for the audit action select. */
export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  kyc_override: "Manual KYC override",
  subscription_waiver: "Pilot billing waiver set",
  subscription_paid: "Subscription marked paid",
  trial_extended: "Trial extended +14 days",
  force_renew: "Forced renewal charge",
  user_suspended: "User account suspended (audit)",
  user_reinstated: "User account reinstated",
};

/** Humanizes an audit action; unknown values pass through. */
export function humanizeAuditAction(action: string): string {
  const known = AUDIT_ACTION_LABELS[action as AuditAction];
  return known ?? (action ? action.replace(/_/g, " ") : "—");
}

export interface AuditLogPayload {
  actor: string;
  action: AuditAction;
  target_collection: string;
  target_id: string;
  reason: string;
}

export type AuditLogBuild =
  | { ok: true; payload: AuditLogPayload }
  | { ok: false; error: string };

/**
 * Builds an admin_audit_log create payload. The reason is REQUIRED (schema
 * select + product rule): a manual override without a stated reason is
 * rejected before it can reach the database.
 */
export function buildAuditLogPayload(input: {
  actor: string;
  action: string;
  targetCollection: string;
  targetId: string;
  reason: string;
}): AuditLogBuild {
  const actor = String(input.actor ?? "").trim();
  if (!actor || !/^[a-zA-Z0-9]+$/.test(actor)) {
    return { ok: false, error: "audit entry requires an actor (staff user id)" };
  }
  if (!AUDIT_ACTIONS.includes(input.action as AuditAction)) {
    return {
      ok: false,
      error: `unknown audit action "${input.action}" — allowed: ${AUDIT_ACTIONS.join(", ")}`,
    };
  }
  const targetCollection = String(input.targetCollection ?? "").trim();
  if (!targetCollection) {
    return { ok: false, error: "audit entry requires a target_collection" };
  }
  const targetId = String(input.targetId ?? "").trim();
  if (!targetId || !/^[a-zA-Z0-9]+$/.test(targetId)) {
    return { ok: false, error: "audit entry requires a target_id (PocketBase record id)" };
  }
  const reason = String(input.reason ?? "").trim();
  if (!reason) {
    return { ok: false, error: "reason is required for every audit entry" };
  }
  return {
    ok: true,
    payload: {
      actor,
      action: input.action as AuditAction,
      target_collection: targetCollection,
      target_id: targetId,
      reason: reason.slice(0, 500),
    },
  };
}

// ----------------------------------------------------- KYC override payload

export interface KycOverridePayload {
  didit_status: "Approved";
  overall_status: "approved";
  is_live: true;
  coa_status: "approved";
  premises_status: "approved";
  /** Only set when CREATING the kyc_verifications row (trader_type is required). */
  trader_type?: "sole_trader";
}

/**
 * Builds the kyc_verifications write payload for a manual KYC override:
 * Didit "Approved", overall "approved", live, and both document selects
 * approved. When no kyc row exists yet (creatingKycRow) trader_type is
 * included because the schema requires it — "sole_trader" is the honest
 * default and the override reason on the audit row explains the situation.
 */
export function buildKycOverridePayload(opts: { creatingKycRow?: boolean } = {}): KycOverridePayload {
  return {
    didit_status: "Approved",
    overall_status: "approved",
    is_live: true,
    coa_status: "approved",
    premises_status: "approved",
    ...(opts.creatingKycRow ? { trader_type: "sole_trader" as const } : {}),
  };
}

// --------------------------------------------------- support ticket responses

export interface SupportResponsePayload {
  response: string;
  status: "responded";
}

export type SupportResponseBuild =
  | { ok: true; payload: SupportResponsePayload }
  | { ok: false; error: string };

/**
 * Builds the support_tickets update payload for a staff response: the
 * response text (≤2000, matching the schema) and status → "responded".
 */
export function buildSupportResponsePayload(response: string): SupportResponseBuild {
  const trimmed = String(response ?? "").trim();
  if (!trimmed) {
    return { ok: false, error: "A response is required before a ticket can be marked responded." };
  }
  return { ok: true, payload: { response: trimmed.slice(0, 2000), status: "responded" } };
}

/** Minimal HTML escaping for staff/customer text rendered into email HTML. */
export function escapeHtml(text: string): string {
  return String(text ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

export const SUPPORT_CATEGORY_LABELS: Record<string, string> = {
  order_issue: "Order issue",
  payment: "Payment",
  refunds: "Refunds",
  account: "Account",
  feedback: "Feedback",
  other: "Other",
};

/** Humanized support ticket category; unknown values pass through. */
export function humanizeSupportCategory(category: string): string {
  const known = SUPPORT_CATEGORY_LABELS[category];
  return known ?? (category ? category.replace(/_/g, " ") : "Other");
}

export interface SupportEmailInput {
  to: string;
  subject: string;
  html: string;
  text: string;
}

/**
 * Builds the customer-facing reply email for a support ticket response.
 * Plain shape (services/api sendEmail takes SendEmailInput-like objects);
 * the caller decides whether email can actually be sent (RESEND_API_KEY).
 */
export function buildSupportEmail(input: {
  customerEmail: string;
  category: string;
  orderReference?: string;
  response: string;
}): SupportEmailInput {
  const categoryLabel = humanizeSupportCategory(input.category);
  const orderSuffix = input.orderReference ? ` — order ${input.orderReference}` : "";
  const subject = `Re: your MunchMap support request (${categoryLabel})${orderSuffix}`;
  const responseHtml = escapeHtml(String(input.response ?? ""));
  const html =
    `<p>Hi,</p><p>MunchMap support replied to your request (${categoryLabel}${orderSuffix ? escapeHtml(orderSuffix) : ""}):</p>` +
    `<p style="white-space:pre-line;">${responseHtml}</p>` +
    `<p>Reply to this message or open a new ticket in the app if you still need help.</p>`;
  const text = `MunchMap support replied to your request (${categoryLabel}${orderSuffix}):\n\n${input.response}`;
  return { to: input.customerEmail, subject, html, text };
}

// ------------------------------------------------------------ user search

export interface UserRowLike {
  email: string;
}

/**
 * Client/filter-side email-substring search. Case-insensitive, whitespace
 * trimmed; an empty query returns every row unchanged.
 */
export function filterUsersByEmail<T extends UserRowLike>(rows: T[], query: string): T[] {
  const q = String(query ?? "").trim().toLowerCase();
  if (!q) return rows;
  return rows.filter((row) => String(row.email ?? "").toLowerCase().includes(q));
}

/**
 * Escapes a value interpolated into a PocketBase filter string (the `~`
 * substring search). PocketBase filters are quoted strings — quotes and
 * backslashes must be escaped to avoid filter injection.
 */
export function escapePbFilter(value: string): string {
  return String(value ?? "").replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

// ------------------------------------------------- suspension state (audit)

export interface SuspensionAuditRow {
  action: string;
  createdAt?: string;
}

export interface SuspensionState {
  suspended: boolean;
  lastAction: "user_suspended" | "user_reinstated";
  changedAt: string;
}

/**
 * Derives a user's suspension state from admin_audit_log rows. The users
 * collection has NO suspended field (checked in the schema) — suspension is
 * recorded as audit entries only, and enforcement (login rejection) is
 * deferred. The LATEST entry (by createdAt) wins: suspended until a
 * reinstated row is newer. Returns null when the user was never suspended.
 */
export function deriveSuspensionState(rows: SuspensionAuditRow[]): SuspensionState | null {
  const relevant = rows
    .filter((r) => r.action === "user_suspended" || r.action === "user_reinstated")
    .sort((a, b) => String(b.createdAt ?? "").localeCompare(String(a.createdAt ?? "")));
  const latest = relevant[0];
  if (!latest) return null;
  return {
    suspended: latest.action === "user_suspended",
    lastAction: latest.action as "user_suspended" | "user_reinstated",
    changedAt: String(latest.createdAt ?? ""),
  };
}
