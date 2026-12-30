/**
 * Admin ACTION server functions — thin, staff-guarded proxies over
 * services/api admin-service domain functions (the actual business rules
 * live there, server-side).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  AdminError,
  approveRestaurant,
  getPaystackConfig,
  initiateRefund,
  moderateContentReport,
  rejectRestaurant,
  resolveAbuseAppeal,
  reviewDocument,
  PaystackClient,
} from "@munchmap/api";
import { requireStaff } from "./guard";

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

export const approveRestaurantFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z.object({ token: z.string().min(1), restaurantId: z.string().min(1) }).parse(input),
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
      .object({ token: z.string().min(1), restaurantId: z.string().min(1), reason: z.string().min(1).max(500) })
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

export const reviewDocumentFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        restaurantId: z.string().min(1),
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

export const initiateRefundFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        orderId: z.string().min(1),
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

export const moderateContentReportFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        reportId: z.string().min(1),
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

export const resolveAbuseAppealFn = createServerFn({ method: "POST" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().min(1),
        checkId: z.string().min(1),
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
