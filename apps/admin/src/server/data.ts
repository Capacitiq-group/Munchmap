/**
 * Admin READ server functions. Every one re-verifies the staff role before
 * touching the superuser client. Returned shapes are explicit projections:
 * payout account NUMBERS, KYC decision JSON and instrument fingerprints
 * are structurally absent from these payloads.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { collectApprovalChecks, getPocketbaseEnv, feeReport } from "@munchmap/api";
import { PB_COLLECTIONS } from "@munchmap/types";
import { requireStaff } from "./guard";

const tokenSchema = z.object({ token: z.string().optional() });

function requireToken(input: { token?: string }): string | undefined {
  return input.token;
}

// ------------------------------------------------------- verification queue

export interface VerificationQueueRow {
  id: string;
  name: string;
  city: string;
  status: string;
  verificationStatus: string;
  submittedAt: string;
  rating: number;
}

export const verificationQueueFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    const parsed = z
      .object({ token: z.string().optional(), status: z.string().max(40).optional() })
      .parse(input);
    return parsed;
  })
  .handler(async ({ data }): Promise<{ rows: VerificationQueueRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const filter = data.status && data.status !== "all" ? `verification_status = "${data.status}"` : "";
    // NOTE: the bundled PocketBase schema defines no created/updated
    // autodates on restaurants, so server-side date sorting is unavailable
    // here; rows are sorted in memory by KYC submission date instead.
    const restaurants = await pb.collection(PB_COLLECTIONS.restaurants).getFullList({
      filter,
      expand: "location",
      requestKey: null,
    });
    const kycList = await pb.collection(PB_COLLECTIONS.kycVerifications).getFullList({
      requestKey: null,
    });
    const submittedByRestaurant = new Map<string, string>();
    for (const kyc of kycList) {
      submittedByRestaurant.set(String(kyc.restaurant), String(kyc.submitted_at ?? ""));
    }
    const rows: VerificationQueueRow[] = restaurants.map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      city: String(r.expand?.location?.city ?? ""),
      status: String(r.status ?? ""),
      verificationStatus: String(r.verification_status ?? "not_started"),
      submittedAt: submittedByRestaurant.get(String(r.id)) ?? "",
      rating: Number(r.average_rating ?? 0),
    }));
    rows.sort((a, b) => (b.submittedAt || "").localeCompare(a.submittedAt || ""));
    return { rows };
  });

// ------------------------------------------------------------ review screen

export interface RestaurantReviewData {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    city: string;
    status: string;
    verificationStatus: string;
    deliveryMode: string;
    paystackSubaccountPresent: boolean;
    createdAt: string;
  };
  kyc: {
    traderType: string;
    overallStatus: string;
    diditStatus: string;
    coaStatus: string;
    premisesStatus: string;
    rejectionReason: string;
    isLive: boolean;
    submittedAt: string;
    coaFilePresent: boolean;
    premisesFilePresent: boolean;
  } | null;
  payout: {
    bankName: string;
    verifiedAt: string;
  } | null;
  checks: Array<{ requirement: string; met: boolean; detail: string }>;
}

export const restaurantReviewFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ token: z.string().optional(), restaurantId: z.string().min(1) }).parse(input),
  )
  .handler(async ({ data }): Promise<RestaurantReviewData> => {
    const { pb } = await requireStaff(requireToken(data));
    const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(data.restaurantId, {
      expand: "location",
      requestKey: null,
    });
    const kycRecord = await pb
      .collection(PB_COLLECTIONS.kycVerifications)
      .getFirstListItem(`restaurant = "${data.restaurantId}"`, { requestKey: null })
      .catch(() => null);
    const payoutRecord = await pb
      .collection(PB_COLLECTIONS.restaurantPayoutAccounts)
      .getFirstListItem(`restaurant = "${data.restaurantId}"`, { requestKey: null })
      .catch(() => null);
    const checks = await collectApprovalChecks(pb, data.restaurantId);

    return {
      restaurant: {
        id: String(restaurant.id),
        name: String(restaurant.name ?? ""),
        slug: String(restaurant.slug ?? ""),
        city: String(restaurant.expand?.location?.city ?? ""),
        status: String(restaurant.status ?? ""),
        verificationStatus: String(restaurant.verification_status ?? "not_started"),
        deliveryMode: String(restaurant.delivery_mode ?? ""),
        paystackSubaccountPresent: Boolean(restaurant.paystack_subaccount_code),
        createdAt: String(restaurant.created ?? ""),
      },
      // didit_decision JSON is deliberately NOT returned — status select only.
      kyc: kycRecord
        ? {
            traderType: String(kycRecord.trader_type ?? ""),
            overallStatus: String(kycRecord.overall_status ?? ""),
            diditStatus: String(kycRecord.didit_status ?? ""),
            coaStatus: String(kycRecord.coa_status ?? ""),
            premisesStatus: String(kycRecord.premises_status ?? ""),
            rejectionReason: String(kycRecord.rejection_reason ?? ""),
            isLive: Boolean(kycRecord.is_live),
            submittedAt: String(kycRecord.submitted_at ?? ""),
            coaFilePresent: Boolean(kycRecord.certificate_of_acceptability),
            premisesFilePresent: Boolean(kycRecord.premises_photo),
          }
        : null,
      // Bank NAME + verified_at only. Never account numbers / recipient codes.
      payout: payoutRecord
        ? {
            bankName: String(payoutRecord.bank_name ?? ""),
            verifiedAt: String(payoutRecord.verified_at ?? ""),
          }
        : null,
      checks,
    };
  });

// ---------------------------------------------------------------- refunds

export interface RefundLookup {
  found: boolean;
  orderId?: string;
  orderReference?: string;
  restaurantName?: string;
  orderTotalCents?: number;
  paymentStatus?: string;
  status?: string;
}

export const refundLookupFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z.object({ token: z.string().optional(), orderReference: z.string().min(3).max(40) }).parse(input),
  )
  .handler(async ({ data }): Promise<RefundLookup> => {
    const { pb } = await requireStaff(requireToken(data));
    const order = await pb
      .collection(PB_COLLECTIONS.orders)
      .getFirstListItem(`order_reference = "${data.orderReference.trim()}"`, {
        expand: "restaurant",
        requestKey: null,
      })
      .catch(() => null);
    if (!order) return { found: false };
    return {
      found: true,
      orderId: String(order.id),
      orderReference: String(order.order_reference ?? ""),
      restaurantName: String(order.expand?.restaurant?.name ?? "Restaurant"),
      orderTotalCents: Number(order.order_total_cents ?? 0),
      paymentStatus: String(order.payment_status ?? ""),
      status: String(order.status ?? ""),
    };
  });

// ---------------------------------------------------------------- reports

export interface ContentReportRow {
  id: string;
  reason: string;
  status: string;
  restaurantName: string;
  mediaAssetId: string;
  menuItemId: string;
  note: string;
}

export const contentReportsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ rows: ContentReportRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const reports = await pb.collection(PB_COLLECTIONS.contentReports).getFullList({
      filter: 'status = "open"',
      // No created/updated autodates in the bundled schema — default order.
      expand: "restaurant,media_asset,menu_item",
      requestKey: null,
    });
    return {
      rows: reports.map((r) => ({
        id: String(r.id),
        reason: String(r.reason ?? "other"),
        status: String(r.status ?? ""),
        restaurantName: String(r.expand?.restaurant?.name ?? "Unknown restaurant"),
        mediaAssetId: r.media_asset ? String(r.media_asset) : "",
        menuItemId: r.menu_item ? String(r.menu_item) : "",
        note: String(r.note ?? ""),
      })),
    };
  });

// ---------------------------------------------------------- abuse appeals

export interface AbuseAppealRow {
  id: string;
  subjectType: string;
  decision: string;
  reasonCode: string;
  hmacKeyVersion: number;
  appealStatus: string;
  paymentMethodType: string;
  paymentProvider: string;
}

export const abuseAppealsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ rows: AbuseAppealRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    // Fingerprints (payment_method_fingerprint_hmac) are NEVER returned.
    const checks = await pb.collection(PB_COLLECTIONS.abuseChecks).getFullList({
      filter: 'appeal_status = "submitted" || appeal_status = "under_review"',
      // No created/updated autodates in the bundled schema — default order.
      requestKey: null,
    });
    return {
      rows: checks.map((c) => ({
        id: String(c.id),
        subjectType: String(c.subject_type ?? ""),
        decision: String(c.decision ?? ""),
        reasonCode: String(c.reason_code ?? ""),
        hmacKeyVersion: Number(c.hmac_key_version ?? 0),
        appealStatus: String(c.appeal_status ?? ""),
        paymentMethodType: String(c.payment_method_type ?? ""),
        paymentProvider: String(c.payment_provider ?? ""),
      })),
    };
  });

// ------------------------------------------------------------ fee report

export const feeReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().optional(),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      })
      .parse(input),
  )
  .handler(async ({ data }) => {
    const { pb } = await requireStaff(requireToken(data));
    const report = await feeReport(
      pb,
      `${data.from}T00:00:00.000Z`,
      `${data.to}T23:59:59.999Z`,
    );
    return report;
  });
