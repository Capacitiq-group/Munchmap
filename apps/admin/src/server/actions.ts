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
  findMfa,
  getPaystackConfig,
  initiateRefund,
  isMfaEnabled,
  markMfaUsed,
  moderateContentReport,
  readStoredSecret,
  rejectRestaurant,
  resolveAbuseAppeal,
  reviewDocument,
  unpublishReview,
  verifyTotpCode,
  PaystackClient,
} from "@munchmap/api";
import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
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
