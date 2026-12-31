/**
 * Platform admin operations (Phase 8). Runs server-side with a superuser
 * client after the calling app has verified the actor is platform staff.
 *
 * Ported from the official repo's AdminController with its bugs fixed:
 *  - approval no longer depends on Paystack preauthorization captures
 *    (no payment hold in the new platform); the gate is KYC/KYB + documents.
 *  - admin endpoints never return raw user records (no password hash leaks):
 *    owner contact is projected explicitly.
 *  - all analytics are scoped and auth-gated (the official repo's
 *    unauthenticated /debug-orders endpoints are gone).
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import { PaystackClient } from "../payments/paystack.js";

export class AdminError extends Error {
  constructor(
    public readonly code: string,
    message?: string,
  ) {
    super(message ?? code);
  }
}

// ---------------------------------------------------------------- approvals

export interface ApprovalCheck {
  requirement: string;
  met: boolean;
  detail: string;
}

export async function collectApprovalChecks(pb: PocketBase, restaurantId: string): Promise<ApprovalCheck[]> {
  const kyc = await pb
    .collection(PB_COLLECTIONS.kycVerifications)
    .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
    .catch(() => null);
  const checks: ApprovalCheck[] = [
    {
      requirement: "kyc_approved",
      met: Boolean(kyc && kyc.didit_status === "Approved"),
      detail: kyc ? `Didit status: ${kyc.didit_status}` : "No verification session started",
    },
    {
      requirement: "documents_approved",
      met: Boolean(kyc && kyc.coa_status === "approved" && kyc.premises_status === "approved"),
      detail: kyc
        ? `COA ${kyc.coa_status}, premises ${kyc.premises_status}`
        : "No documents submitted",
    },
    {
      requirement: "payout_account_verified",
      met: Boolean(
        (await pb
          .collection(PB_COLLECTIONS.restaurantPayoutAccounts)
          .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
          .catch(() => null)),
      ),
      detail: "Bank details captured (no payment hold in this platform)",
    },
  ];
  return checks;
}

export async function approveRestaurant(pb: PocketBase, restaurantId: string): Promise<{ approved: true }> {
  const checks = await collectApprovalChecks(pb, restaurantId);
  const unmet = checks.filter((c) => !c.met);
  if (unmet.length > 0) {
    throw new AdminError("requirements_unmet", unmet.map((c) => c.requirement).join(", "));
  }
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    status: "active",
    verification_status: "approved",
  });
  if (await pb.collection(PB_COLLECTIONS.kycVerifications).getList(1, 1, { filter: `restaurant = "${restaurantId}"`, requestKey: null }).then((r) => r.items.length > 0)) {
    const kyc = await pb.collection(PB_COLLECTIONS.kycVerifications).getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null });
    await pb.collection(PB_COLLECTIONS.kycVerifications).update(kyc.id, { overall_status: "approved", is_live: true });
  }
  return { approved: true };
}

export async function rejectRestaurant(pb: PocketBase, restaurantId: string, reason: string): Promise<{ rejected: true }> {
  if (!reason.trim()) throw new AdminError("reason_required");
  await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
    status: "draft",
    verification_status: "rejected",
  });
  const kyc = await pb
    .collection(PB_COLLECTIONS.kycVerifications)
    .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
    .catch(() => null);
  if (kyc) {
    await pb.collection(PB_COLLECTIONS.kycVerifications).update(kyc.id, {
      overall_status: "rejected",
      is_live: false,
      rejection_reason: reason.slice(0, 500),
    });
  }
  return { rejected: true };
}

export async function reviewDocument(
  pb: PocketBase,
  restaurantId: string,
  doc: "coa" | "premises",
  decision: "approved" | "rejected",
  rejectionReason?: string,
): Promise<void> {
  const kyc = await pb
    .collection(PB_COLLECTIONS.kycVerifications)
    .getFirstListItem(`restaurant = "${restaurantId}"`, { requestKey: null })
    .catch(() => null);
  if (!kyc) throw new AdminError("kyc_not_found");
  const patch =
    doc === "coa"
      ? { coa_status: decision, rejection_reason: decision === "rejected" ? rejectionReason?.slice(0, 500) ?? "" : kyc.rejection_reason }
      : { premises_status: decision, rejection_reason: decision === "rejected" ? rejectionReason?.slice(0, 500) ?? "" : kyc.rejection_reason };
  await pb.collection(PB_COLLECTIONS.kycVerifications).update(kyc.id, patch);
}

// ------------------------------------------------------------------ refunds

/**
 * Refund through Paystack where possible; when the transaction has already
 * settled, the caller follows docs/refund-dispute-policy.md
 * (clawback / invoice / settlement hold — never a wallet).
 */
export async function initiateRefund(
  pb: PocketBase,
  paystack: PaystackClient,
  input: { orderId: string; amountCents?: number; reason: string; initiatedBy: string },
): Promise<{ refundId: string; status: string }> {
  const payment = await pb
    .collection(PB_COLLECTIONS.payments)
    .getFirstListItem(`order = "${input.orderId}" && status = "success"`, { requestKey: null })
    .catch(() => null);
  if (!payment) throw new AdminError("no_successful_payment");

  const result = await paystack.createRefund({
    paystackReference: String(payment.paystack_reference),
    amountCents: input.amountCents,
    merchantNote: input.reason.slice(0, 300),
  });
  const refund = await pb.collection(PB_COLLECTIONS.refunds).create({
    order: input.orderId,
    restaurant: String(payment.order ? (await pb.collection(PB_COLLECTIONS.orders).getOne(String(payment.order), { requestKey: null })).restaurant : ""),
    payment: payment.id,
    paystack_refund_id: result.id,
    amount_cents: input.amountCents ?? Number(payment.amount_cents),
    reason: input.reason.slice(0, 500),
    status: "pending",
    initiated_by: input.initiatedBy,
    initiated_at: new Date().toISOString(),
  });
  return { refundId: refund.id, status: result.status };
}

// -------------------------------------------------- reports + abuse appeals

export async function moderateContentReport(
  pb: PocketBase,
  reportId: string,
  decision: "actioned" | "dismissed",
  note: string,
): Promise<void> {
  const report = await pb.collection(PB_COLLECTIONS.contentReports).getOne(reportId, { requestKey: null });
  await pb.collection(PB_COLLECTIONS.contentReports).update(reportId, {
    status: decision,
    note: note.slice(0, 500),
  });
  // Gap 5: hiding an image moderation sets the proper field (no marker hacks).
  if (decision === "actioned" && report.target_type === "image_lightbox" && report.media_asset) {
    await pb.collection(PB_COLLECTIONS.mediaAssets).update(String(report.media_asset), {
      moderation_status: "hidden",
    });
  }
}

/** Report action on media: increments reported_count, sets status 'reported'. */
export async function flagMediaReported(pb: PocketBase, mediaAssetId: string): Promise<number> {
  const asset = await pb.collection(PB_COLLECTIONS.mediaAssets).getOne(mediaAssetId, { requestKey: null });
  const count = Number(asset.reported_count ?? 0) + 1;
  await pb.collection(PB_COLLECTIONS.mediaAssets).update(mediaAssetId, {
    reported_count: count,
    moderation_status: asset.moderation_status === "hidden" || asset.moderation_status === "removed"
      ? String(asset.moderation_status)
      : "reported",
  });
  return count;
}

/** Review reports increment reported_count on the review (moderation queue decides). */
export async function flagReviewReported(pb: PocketBase, reviewId: string): Promise<number> {
  const review = await pb.collection(PB_COLLECTIONS.reviews).getOne(reviewId, { requestKey: null });
  const count = Number(review.reported_count ?? 0) + 1;
  await pb.collection(PB_COLLECTIONS.reviews).update(reviewId, { reported_count: count });
  return count;
}

/** Filter helper for public surfaces: only live/reported media are public. */
export function filterPublicMedia<T extends { moderationStatus?: string }>(assets: T[]): T[] {
  return assets.filter((a) => (a.moderationStatus ?? "live") !== "hidden" && (a.moderationStatus ?? "live") !== "removed");
}

export async function resolveAbuseAppeal(
  pb: PocketBase,
  checkId: string,
  outcome: "upheld" | "rejected",
  note: string,
): Promise<void> {
  await pb.collection(PB_COLLECTIONS.abuseChecks).update(checkId, {
    appeal_status: outcome,
    appeal_note: note.slice(0, 500),
  });
}

// ------------------------------------------------------------ fee reporting

export interface FeeReport {
  lowOrderFeeCents: number;
  coordinationFeeCents: number;
  commissionCents: number;
  individualServiceFeeCents: number;
  ordersCount: number;
  from: string;
  to: string;
}

/**
 * Scoped fee report for a date range. commissionCents and
 * individualServiceFeeCents are always 0 — the report exists to PROVE it.
 */
export async function feeReport(pb: PocketBase, fromIso: string, toIso: string, restaurantId?: string): Promise<FeeReport> {
  let filter = `created >= "${fromIso}" && created <= "${toIso}" && charged = true`;
  if (restaurantId) filter += ` && restaurant = "${restaurantId}"`;
  const lines = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({ filter, requestKey: null });
  const sum = (id: string) =>
    lines.filter((l) => l.fee_identifier === id).reduce((s, l) => s + Number(l.amount_cents ?? 0), 0);
  return {
    lowOrderFeeCents: sum("LOW_ORDER_FEE"),
    coordinationFeeCents: sum("GROUP_ORDER_COORDINATION_FEE"),
    commissionCents: sum("RESTAURANT_COMMISSION"),
    individualServiceFeeCents: sum("INDIVIDUAL_SERVICE_FEE"),
    ordersCount: new Set(lines.map((l) => l.order)).size,
    from: fromIso,
    to: toIso,
  };
}
