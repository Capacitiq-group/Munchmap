/**
 * Admin ACTION server functions — thin, staff-guarded proxies over
 * services/api admin-service domain functions (the actual business rules
 * live there, server-side). Status-level writes that admin-service does not
 * cover (restaurant suspension, refund queue decisions, moderation status
 * moves) are implemented here directly on the superuser client — still only
 * reachable through requireStaff.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  AdminError,
  approveRestaurant,
  chargeSubscription,
  findMfa,
  getPaystackConfig,
  getResendConfig,
  initiateRefund,
  isMfaEnabled,
  markMfaUsed,
  moderateContentReport,
  readStoredSecret,
  rejectRestaurant,
  resolveAbuseAppeal,
  reviewDocument,
  sendEmail,
  unpublishReview,
  verifyTotpCode,
  PaystackClient,
} from "@munchmap/api";
import { PB_COLLECTIONS, SUBSCRIPTION_PLANS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import {
  AUDIT_TARGET_COLLECTIONS,
  buildAuditLogPayload,
  buildKycOverridePayload,
  buildSupportEmail,
  buildSupportResponsePayload,
} from "../lib/audit";
import { requireStaff } from "./guard";

const pbIdSchema = z.string().regex(/^[a-zA-Z0-9]+$/, "Invalid record id");

export interface ActionResult {
  ok: boolean;
  code?: string;
  message?: string;
  refundId?: string;
  refundStatus?: string;
}

function toActionResult(err: unknown): ActionResult {
  if (err instanceof AdminError) {
    return { ok: false, code: err.code, message: err.message };
  }
  return { ok: false, code: "action_failed", message: err instanceof Error ? err.message : String(err) };
}

// ---------------------------------------------------------------- approvals

export const approveRestaurantFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), restaurantId: pbIdSchema }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await approveRestaurant(pb, data.restaurantId);
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

export const rejectRestaurantFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), restaurantId: pbIdSchema, reason: z.string().min(1).max(500) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await rejectRestaurant(pb, data.restaurantId, data.reason.trim());
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Suspension is a superuser-side status change (restaurants.status select:
 * draft | pending_review | active | suspended). The reason is recorded on
 * kyc_verifications.rejection_reason so the owner sees why.
 */
async function suspendRestaurantRecord(pb: PocketBase, restaurantId: string, reason: string): Promise<void> {
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, { status: "suspended" });
  const kyc = await pb
    .collection(PB_COLLECTIONS.kycVerifications)
    .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
    .catch(() => null);
  if (kyc) {
    await pb.collection(PB_COLLECTIONS.kycVerifications).update(kyc.id, {
      rejection_reason: reason.slice(0, 500),
    });
  }
}

export const suspendRestaurantFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), restaurantId: pbIdSchema, reason: z.string().min(1).max(500) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await suspendRestaurantRecord(pb, data.restaurantId, data.reason.trim());
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

export const reviewDocumentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        restaurantId: pbIdSchema,
        doc: z.enum(["coa", "premises"]),
        decision: z.enum(["approved", "rejected"]),
        rejectionReason: z.string().max(500).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await reviewDocument(pb, data.restaurantId, data.doc, data.decision, data.rejectionReason);
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ------------------------------------------------------------------ refunds

export const initiateRefundFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        orderId: pbIdSchema,
        amountCents: z.number().int().positive().optional(),
        reason: z.string().min(1).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const paystack = new PaystackClient(getPaystackConfig());
      const result = await initiateRefund(pb, paystack, {
        orderId: data.orderId,
        ...(data.amountCents ? { amountCents: data.amountCents } : {}),
        reason: data.reason.trim(),
        initiatedBy: staffUserId,
      });
      return { ok: true, refundId: result.refundId, refundStatus: result.status };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Approve a PENDING refund queue row.
 *
 * Two cases (double-refund guard):
 *  - The row has no Paystack refund id yet (a staged request): approve runs
 *    it through admin-service `initiateRefund` (Paystack call + canonical
 *    refunds row), then reconciles the Paystack refund id back onto THIS row
 *    and removes the duplicate row initiateRefund wrote.
 *  - The row already carries a Paystack refund id (initiateRefund /
 *    refundOrderPayment already charged): approving again would refund twice,
 *    so approval just confirms the row as processed.
 */
export const approveRefundFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), refundId: pbIdSchema }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const refund = await pb.collection(PB_COLLECTIONS.refunds).getOne(data.refundId, { requestKey: null });
      if (String(refund.status ?? "") !== "pending") {
        return { ok: false, code: "not_pending", message: "Only pending refunds can be approved." };
      }
      let paystackRefundId = String(refund.paystack_refund_id ?? "");
      if (!paystackRefundId) {
        const paystack = new PaystackClient(getPaystackConfig());
        const result = await initiateRefund(pb, paystack, {
          orderId: String(refund.order),
          amountCents: Math.round(Number(refund.amount_cents ?? 0)),
          reason: String(refund.reason ?? "") || "Approved from the staff refund queue",
          initiatedBy: staffUserId,
        });
        // initiateRefund wrote its own pending refunds row; keep ONE record:
        // carry the Paystack refund id onto the approved row and drop the
        // duplicate (the Paystack charge itself is NOT duplicated).
        const created = await pb.collection(PB_COLLECTIONS.refunds).getOne(result.refundId, { requestKey: null });
        paystackRefundId = String(created.paystack_refund_id ?? "");
        await pb.collection(PB_COLLECTIONS.refunds).delete(result.refundId).catch(() => undefined);
      }
      await pb.collection(PB_COLLECTIONS.refunds).update(data.refundId, {
        status: "processed",
        processed_at: new Date().toISOString(),
        paystack_refund_id: paystackRefundId,
      });
      return { ok: true, refundId: data.refundId, refundStatus: "processed" };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Reject a PENDING refund queue row. refunds.status only allows
 * pending | processed | failed | reversed — a staff-rejected refund is
 * recorded as "failed" with the rejection note folded into the reason.
 */
export const rejectRefundFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), refundId: pbIdSchema, note: z.string().max(500).optional() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      const refund = await pb.collection(PB_COLLECTIONS.refunds).getOne(data.refundId, { requestKey: null });
      if (String(refund.status ?? "") !== "pending") {
        return { ok: false, code: "not_pending", message: "Only pending refunds can be rejected." };
      }
      const note = (data.note ?? "").trim();
      const existing = String(refund.reason ?? "").trim();
      const rejection = `Rejected by staff${note ? `: ${note}` : ""}`;
      await pb.collection(PB_COLLECTIONS.refunds).update(data.refundId, {
        status: "failed",
        reason: `${existing ? `${existing} — ` : ""}${rejection}`.slice(0, 500),
      });
      return { ok: true, refundId: data.refundId, refundStatus: "failed" };
    } catch (err) {
      return toActionResult(err);
    }
  });

// -------------------------------------------------- reports + abuse appeals

export const moderateContentReportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        reportId: pbIdSchema,
        decision: z.enum(["actioned", "dismissed"]),
        note: z.string().max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await moderateContentReport(pb, data.reportId, data.decision, data.note.trim());
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Request correction: moves the report to `reviewing` with a staff note.
 * Nothing is hidden or deleted at this stage.
 */
export const requestCorrectionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), reportId: pbIdSchema, note: z.string().min(1).max(500) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.contentReports).update(data.reportId, {
        status: "reviewing",
        note: data.note.trim().slice(0, 500),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Hide the flagged media (never delete): menu_item → is_available=false;
 * media_asset → moderation_status="hidden" (iteration-4 Gap 5: the proper
 * column, replacing the old alt-text marker hack — public surfaces filter
 * on the column). The report itself is recorded as actioned with a note.
 */
export const hideReportedMediaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), reportId: pbIdSchema, note: z.string().max(500).optional() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      const report = await pb.collection(PB_COLLECTIONS.contentReports).getOne(data.reportId, { requestKey: null });
      const staffNote = (data.note ?? "").trim();
      let hiddenWhat = "";
      if (report.menu_item) {
        await pb.collection(PB_COLLECTIONS.menuItems).update(String(report.menu_item), { is_available: false });
        hiddenWhat = "menu item hidden (is_available = false)";
      } else if (report.media_asset) {
        await pb.collection(PB_COLLECTIONS.mediaAssets).update(String(report.media_asset), {
          moderation_status: "hidden",
        });
        hiddenWhat = "media asset hidden (moderation_status = hidden)";
      } else if (report.review) {
        // Reviews are unpublished through the review service (recomputes the
        // aggregate rating) — "hide media" on a review report = unpublish.
        await unpublishReview(pb, String(report.review));
        hiddenWhat = "review unpublished (published = false)";
      }
      await pb.collection(PB_COLLECTIONS.contentReports).update(data.reportId, {
        status: "actioned",
        note: [hiddenWhat, staffNote].filter(Boolean).join(" — ").slice(0, 500),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Unpublish a reported review (iteration-4 Gap 2): sets published=false via
 * services/api unpublishReview, which recomputes the restaurant's aggregate
 * rating. Staff-guarded; the report is recorded as actioned.
 */
export const unpublishReviewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), reportId: pbIdSchema, note: z.string().max(500).optional() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      const report = await pb.collection(PB_COLLECTIONS.contentReports).getOne(data.reportId, { requestKey: null });
      const reviewId = String(report.review ?? "");
      if (!reviewId) {
        return { ok: false, code: "no_review", message: "This report does not target a review." };
      }
      await unpublishReview(pb, reviewId);
      await pb.collection(PB_COLLECTIONS.contentReports).update(data.reportId, {
        status: "actioned",
        note: ["review unpublished", (data.note ?? "").trim()].filter(Boolean).join(" — ").slice(0, 500),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * Suspend the reported restaurant AND record the report as actioned.
 * restaurants.status is a superuser-side status change; the reason lands on
 * kyc_verifications.rejection_reason.
 */
export const suspendFromReportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), reportId: pbIdSchema, reason: z.string().min(1).max(500) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      const report = await pb.collection(PB_COLLECTIONS.contentReports).getOne(data.reportId, { requestKey: null });
      const restaurantId = String(report.restaurant ?? "");
      if (!restaurantId) {
        return { ok: false, code: "no_restaurant", message: "The report has no linked restaurant." };
      }
      await suspendRestaurantRecord(pb, restaurantId, data.reason.trim());
      await pb.collection(PB_COLLECTIONS.contentReports).update(data.reportId, {
        status: "actioned",
        note: `Restaurant suspended — ${data.reason.trim()}`.slice(0, 500),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

export const resolveAbuseAppealFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        checkId: pbIdSchema,
        outcome: z.enum(["upheld", "rejected"]),
        note: z.string().max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await resolveAbuseAppeal(pb, data.checkId, data.outcome, data.note.trim());
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/** Manual review: move a submitted appeal into the under_review state. */
export const markAppealUnderReviewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), checkId: pbIdSchema }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.abuseChecks).update(data.checkId, {
        appeal_status: "under_review",
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ---------------------------------------------------------------- MFA step

export interface MfaRequirement {
  mfaRequired: boolean;
}

/**
 * Does this staff account have an active TOTP enrolment (restaurant_mfa)?
 * Checked server-side because enrolment state lives in a rule-protected
 * collection; the caller uses this to decide whether to show the challenge.
 */
export const staffMfaRequiredFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => z.object({ token: z.string().min(1) }).parse(input))
  .handler(async ({ data }): Promise<MfaRequirement> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    const mfa = await findMfa(pb, staffUserId);
    return { mfaRequired: isMfaEnabled(mfa) };
  });

/**
 * Verify a staff TOTP challenge — reuses services/api auth helpers
 * (findMfa + readStoredSecret + verifyTotpCode + markMfaUsed), mirroring
 * verifyMfaChallenge in the portal auth service.
 */
export const verifyStaffMfaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), code: z.string().regex(/^[0-9]{6}$/) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    try {
      const { pb, staffUserId, email } = await requireStaff(data.token);
      const mfa = await findMfa(pb, staffUserId);
      if (!mfa || !mfa.active) {
        return { ok: false, code: "mfa_not_active", message: "No active MFA enrolment for this account." };
      }
      const record = await pb.collection(PB_COLLECTIONS.restaurantMfa).getOne(mfa.id, { requestKey: null });
      const ok = verifyTotpCode(
        readStoredSecret({ ...mfa, secretEncrypted: String(record.secret_encrypted ?? "") }),
        email,
        data.code,
      );
      if (!ok) {
        return { ok: false, code: "mfa_code_invalid", message: "That code is not valid — check your authenticator." };
      }
      await markMfaUsed(pb, mfa.id);
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// =========================================================== iteration 6 ===

const DAY_MS = 24 * 60 * 60 * 1000;
const STARTER_PRICE_CENTS =
  SUBSCRIPTION_PLANS.find((p) => p.id === "starter")?.monthlyPriceCents ?? 39900;

/**
 * Appends a row to the append-only admin_audit_log. EVERY manual override in
 * this console goes through here; the payload builder (lib/audit) enforces
 * the 7-action select and the required reason. Never edited, never deleted.
 */
async function writeAuditEntry(
  pb: PocketBase,
  staffUserId: string,
  action: string,
  targetCollection: string,
  targetId: string,
  reason: string,
): Promise<void> {
  const built = buildAuditLogPayload({ actor: staffUserId, action, targetCollection, targetId, reason });
  if (!built.ok) {
    throw new AdminError("audit_payload_invalid", built.error);
  }
  await pb.collection(PB_COLLECTIONS.adminAuditLog).create(built.payload);
}

// ---------------------------------------------------- manual KYC override

/**
 * MANUAL KYC OVERRIDE (pilot unblock): sets the kyc_verifications row to the
 * full approved state (Didit "Approved", overall "approved", live, COA +
 * premises "approved") — creating the row when none exists — and writes an
 * admin_audit_log entry (action kyc_override, target restaurants/<id>, the
 * required reason). This deliberately bypasses the Didit verification flow:
 * the banner on the page reminds staff overrides are temporary.
 */
export const kycOverrideFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), restaurantId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const kyc = await pb
        .collection(PB_COLLECTIONS.kycVerifications)
        .getFirstListItem(`restaurant = "${data.restaurantId}"`, { requestKey: null })
        .catch(() => null);
      const payload = buildKycOverridePayload({ creatingKycRow: !kyc });
      if (kyc) {
        await pb.collection(PB_COLLECTIONS.kycVerifications).update(kyc.id, payload);
      } else {
        await pb.collection(PB_COLLECTIONS.kycVerifications).create({
          restaurant: data.restaurantId,
          ...payload,
        });
      }
      await writeAuditEntry(
        pb,
        staffUserId,
        "kyc_override",
        AUDIT_TARGET_COLLECTIONS.restaurants,
        data.restaurantId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ------------------------------------------------- subscription management

/**
 * Finds the org-anchored subscription row (one per organisation). Returns
 * null when the organisation has none — waivers work without a row, the
 * other actions report honestly that there is nothing to act on.
 */
async function findSubscriptionByOrg(pb: PocketBase, organisationId: string) {
  return pb
    .collection(PB_COLLECTIONS.subscriptions)
    .getFirstListItem(`organisation = "${organisationId}"`, { requestKey: null })
    .catch(() => null);
}

/**
 * SET PILOT WAIVER: records the waiver ONLY in admin_audit_log
 * (subscription_waiver, target organisations/<id>) — no subscriptions row is
 * created or changed. The console displays waiver state derived from the
 * audit log.
 */
export const setPilotWaiverFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), organisationId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.organisations).getOne(data.organisationId, { requestKey: null });
      await writeAuditEntry(
        pb,
        staffUserId,
        "subscription_waiver",
        AUDIT_TARGET_COLLECTIONS.organisations,
        data.organisationId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * MARK PAID: creates (or updates) the subscriptions row as active with
 * current_period_end = +30 days, plus an admin_audit_log entry
 * (subscription_paid). This is a manual billing override — no Paystack
 * charge runs here; use Force renew for that.
 */
export const markSubscriptionPaidFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), organisationId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const now = Date.now();
      const periodEnd = new Date(now + 30 * DAY_MS).toISOString();
      const existing = await findSubscriptionByOrg(pb, data.organisationId);
      if (existing) {
        await pb.collection(PB_COLLECTIONS.subscriptions).update(existing.id, {
          status: "active",
          current_period_start: new Date(now).toISOString(),
          current_period_end: periodEnd,
          grace_ends_at: "",
          orders_disabled: false,
        });
      } else {
        await pb.collection(PB_COLLECTIONS.subscriptions).create({
          organisation: data.organisationId,
          plan_id: "starter",
          status: "active",
          billing_cycle: "monthly",
          price_cents: STARTER_PRICE_CENTS,
          current_period_start: new Date(now).toISOString(),
          current_period_end: periodEnd,
          orders_disabled: false,
          cancel_at_period_end: false,
        });
      }
      await writeAuditEntry(
        pb,
        staffUserId,
        "subscription_paid",
        AUDIT_TARGET_COLLECTIONS.organisations,
        data.organisationId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * EXTEND TRIAL +14 DAYS: pushes trial_ends_at (and the period end) out by 14
 * days from the later of now / the existing trial end, resets the status to
 * trial, and writes the trial_extended audit entry. Requires an existing
 * subscriptions row — there is nothing to extend otherwise (report that
 * honestly instead of inventing a row).
 */
export const extendTrialFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), organisationId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const sub = await findSubscriptionByOrg(pb, data.organisationId);
      if (!sub) {
        return {
          ok: false,
          code: "no_subscription",
          message: "No subscription row exists for this organisation yet — use 'Mark paid' or set a pilot waiver.",
        };
      }
      const now = Date.now();
      const currentTrialEnd = new Date(String(sub.trial_ends_at ?? "")).getTime();
      const base = Number.isFinite(currentTrialEnd) ? Math.max(now, currentTrialEnd) : now;
      const trialEnd = new Date(base + 14 * DAY_MS).toISOString();
      await pb.collection(PB_COLLECTIONS.subscriptions).update(sub.id, {
        status: "trial",
        trial_ends_at: trialEnd,
        current_period_start: new Date(now).toISOString(),
        current_period_end: trialEnd,
        grace_ends_at: "",
        orders_disabled: false,
      });
      await writeAuditEntry(
        pb,
        staffUserId,
        "trial_extended",
        AUDIT_TARGET_COLLECTIONS.organisations,
        data.organisationId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/**
 * FORCE RENEW: runs the renewal charge through the services/api subscription
 * service — chargeSubscription(pb, null, subId), i.e. the Paystack MOCK
 * path (paystack = null → offline mock billing, no real charge) — and writes
 * the force_renew audit entry. Requires an existing subscriptions row.
 */
export const forceRenewFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), organisationId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const sub = await findSubscriptionByOrg(pb, data.organisationId);
      if (!sub) {
        return {
          ok: false,
          code: "no_subscription",
          message: "No subscription row exists for this organisation — force renew needs something to renew.",
        };
      }
      await chargeSubscription(pb, null, sub.id);
      await writeAuditEntry(
        pb,
        staffUserId,
        "force_renew",
        AUDIT_TARGET_COLLECTIONS.organisations,
        data.organisationId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// -------------------------------------------------- special hours override

const DATE_SCHEMA = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD");
const TIME_SCHEMA = z.string().regex(/^\d{2}:\d{2}$/, "Use HH:MM");

/** Adds a special_hours row for any restaurant (date + open/closed + times + note). */
export const addSpecialHoursFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        restaurantId: pbIdSchema,
        date: DATE_SCHEMA,
        status: z.enum(["open", "closed"]),
        openTime: TIME_SCHEMA.optional(),
        closeTime: TIME_SCHEMA.optional(),
        note: z.string().max(300).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.specialHours).create({
        restaurant: data.restaurantId,
        date: `${data.date} 00:00:00.000Z`,
        status: data.status,
        // A closure carries no times; an opening needs both (validator UX
        // lives on the page, the server still double-checks).
        open_time: data.status === "open" ? (data.openTime ?? "") : "",
        close_time: data.status === "open" ? (data.closeTime ?? "") : "",
        note: (data.note ?? "").trim().slice(0, 300),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

export const deleteSpecialHoursFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), specialHoursId: pbIdSchema }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.specialHours).delete(data.specialHoursId);
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ------------------------------------------------------ user suspension

/**
 * SUSPEND USER (audit-only — see the documented limitation): the users
 * collection has NO suspended field, so suspension is RECORDED in the
 * append-only admin_audit_log (user_suspended, target users/<id>) and the
 * console derives a "SUSPENDED (audit)" badge from those rows. Enforcement
 * (login rejection / order gating) is DEFERRED until a real suspended field
 * lands in the schema — do not treat the badge as a hard block.
 */
export const suspendUserFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), userId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const user = await pb.collection(PB_COLLECTIONS.users).getOne(data.userId, { requestKey: null });
      if (String(user.account_type ?? "") === "staff") {
        return { ok: false, code: "staff_protected", message: "Staff accounts cannot be suspended from this console." };
      }
      // Iteration-7 §4: the field is now ENFORCED (login/order/review gates)
      // alongside the audit record.
      await pb.collection(PB_COLLECTIONS.users).update(data.userId, { suspended: true });
      await writeAuditEntry(
        pb,
        staffUserId,
        "user_suspended",
        AUDIT_TARGET_COLLECTIONS.users,
        data.userId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

/** REINSTATE USER: writes the user_reinstated audit entry (no field change). */
export const reinstateUserFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), userId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.users).update(data.userId, { suspended: false });
      await writeAuditEntry(
        pb,
        staffUserId,
        "user_reinstated",
        AUDIT_TARGET_COLLECTIONS.users,
        data.userId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ------------------------------------------------------- support tickets

export interface SupportRespondResult extends ActionResult {
  /** true when the reply email actually went out via Resend. */
  emailSent?: boolean;
  /** Honest note when email could not be sent (e.g. RESEND_API_KEY unset). */
  emailNote?: string;
}

/**
 * RESPOND to a support ticket: writes the response text + status=responded,
 * then emails the customer via services/api sendEmail. When RESEND_API_KEY
 * is not configured the send is skipped and logged honestly
 * ("email skipped (not configured)") — the response is still saved.
 */
export const respondSupportTicketFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().min(1), ticketId: pbIdSchema, response: z.string().min(1).max(2000) })
      .parse(input),
  )
  .handler(async ({ data }): Promise<SupportRespondResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      const built = buildSupportResponsePayload(data.response);
      if (!built.ok) {
        return { ok: false, code: "response_required", message: built.error };
      }
      const ticket = await pb
        .collection(PB_COLLECTIONS.supportTickets)
        .getOne(data.ticketId, { expand: "customer,order", requestKey: null });
      await pb.collection(PB_COLLECTIONS.supportTickets).update(data.ticketId, built.payload);

      const customerEmail = String(ticket.expand?.customer?.email ?? "");
      let emailSent = false;
      let emailNote: string | undefined;
      if (!customerEmail) {
        emailNote = "email skipped (customer has no email address)";
        console.log(`[support] email skipped for ticket ${data.ticketId}: customer has no email`);
      } else {
        const result = await sendEmail(
          getResendConfig(),
          buildSupportEmail({
            customerEmail,
            category: String(ticket.category ?? "other"),
            orderReference: String(ticket.expand?.order?.order_reference ?? ""),
            response: built.payload.response,
          }),
        );
        if (result.ok) {
          emailSent = true;
        } else if (result.reason === "not_configured") {
          emailNote = "email skipped (not configured — RESEND_API_KEY is not set)";
          console.log(`[support] email skipped (not configured) for ticket ${data.ticketId}`);
        } else {
          emailNote = `email not delivered (${result.reason}) — the response IS saved on the ticket`;
          console.error(`[support] email ${result.reason} for ticket ${data.ticketId}`);
        }
      }
      return { ok: true, emailSent, emailNote };
    } catch (err) {
      return toActionResult(err);
    }
  });

/** CLOSE a support ticket (status=closed; keeps the response text). */
export const closeSupportTicketFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), ticketId: pbIdSchema }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.supportTickets).update(data.ticketId, { status: "closed" });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });

// ------------------------------------------------------- chargeback decision

/**
 * Record a chargeback decision (won | lost | resolved) with a required
 * resolution note. NOTE: admin_audit_log's action select does NOT cover
 * dispute outcomes (it lists the seven manual overrides only), so the
 * decision is recorded on the chargebacks row itself (status +
 * resolution_note) — visible on /disputes and the restaurant page.
 */
export const chargebackDecisionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        chargebackId: pbIdSchema,
        decision: z.enum(["won", "lost", "resolved"]),
        resolutionNote: z.string().min(1).max(500),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb } = await requireStaff(data.token);
    try {
      await pb.collection(PB_COLLECTIONS.chargebacks).update(data.chargebackId, {
        status: data.decision,
        stage: "closed",
        resolution_note: data.resolutionNote.trim().slice(0, 500),
      });
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });


/** RESET MFA (iteration-7 §5): clears the enrolment, audited (mfa_reset). */
export const resetMfaFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), userId: pbIdSchema, reason: z.string().min(1).max(500) }).parse(input),
  )
  .handler(async ({ data }): Promise<ActionResult> => {
    const { pb, staffUserId } = await requireStaff(data.token);
    try {
      const { adminResetMfa } = await import("@munchmap/api");
      await adminResetMfa(pb, data.userId);
      await writeAuditEntry(
        pb,
        staffUserId,
        "mfa_reset",
        AUDIT_TARGET_COLLECTIONS.users,
        data.userId,
        data.reason.trim(),
      );
      return { ok: true };
    } catch (err) {
      return toActionResult(err);
    }
  });
