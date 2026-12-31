/**
 * Admin READ server functions. Every one re-verifies the staff role before
 * touching the superuser client. Returned shapes are explicit projections:
 * payout account NUMBERS, KYC decision JSON and instrument fingerprints
 * are structurally absent from these payloads.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import {
  collectApprovalChecks,
  DEFAULT_CREDIT_BUDGET,
  feeReport,
  getPocketbaseEnv,
  getCreditBudgetStatus,
  monthKeyFor,
} from "@munchmap/api";
import { PB_COLLECTIONS } from "@munchmap/types";
import { requireStaff } from "./guard";

const tokenSchema = z.object({ token: z.string().optional() });

function requireToken(input: { token?: string }): string | undefined {
  return input.token;
}

/** PocketBase record ids are 15 chars of [a-zA-Z0-9] — guard filter interpolation. */
const pbIdSchema = z.string().regex(/^[a-zA-Z0-9]+$/, "Invalid record id");

// ------------------------------------------------------- verification queue

export interface VerificationQueueRow {
  id: string;
  name: string;
  city: string;
  /** restaurants.status (draft | pending_review | active | suspended). */
  status: string;
  verificationStatus: string;
  submittedAt: string;
  rating: number;
  deliveryEnabled: boolean;
  collectionEnabled: boolean;
  cuisineCount: number;
}

const QUEUE_STATUS_VALUES = [
  "pending_review",
  "in_progress",
  "not_started",
  "approved",
  "rejected",
  "suspended",
  "all",
] as const;

export const verificationQueueFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => {
    return z
      .object({ token: z.string().optional(), status: z.enum(QUEUE_STATUS_VALUES).optional() })
      .parse(input);
  })
  .handler(async ({ data }): Promise<{ rows: VerificationQueueRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    // "suspended" filters restaurants.status (a superuser-side status), every
    // other tab filters the verification_status workflow select.
    const filter =
      !data.status || data.status === "all"
        ? ""
        : data.status === "suspended"
          ? 'status = "suspended"'
          : `verification_status = "${data.status}"`;
    const restaurants = await pb.collection(PB_COLLECTIONS.restaurants).getFullList({
      filter,
      expand: "location",
      requestKey: null,
    });
    const [kycList, cuisineLinks] = await Promise.all([
      pb.collection(PB_COLLECTIONS.kycVerifications).getFullList({ requestKey: null }),
      pb.collection(PB_COLLECTIONS.restaurantCuisines).getFullList({ requestKey: null }),
    ]);
    const submittedByRestaurant = new Map<string, string>();
    for (const kyc of kycList) {
      submittedByRestaurant.set(String(kyc.restaurant), String(kyc.submitted_at ?? ""));
    }
    const cuisineCounts = new Map<string, number>();
    for (const link of cuisineLinks) {
      const key = String(link.restaurant);
      cuisineCounts.set(key, (cuisineCounts.get(key) ?? 0) + 1);
    }
    const rows: VerificationQueueRow[] = restaurants.map((r) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      city: String(r.expand?.location?.city ?? ""),
      status: String(r.status ?? ""),
      verificationStatus: String(r.verification_status ?? "not_started"),
      submittedAt: submittedByRestaurant.get(String(r.id)) ?? "",
      rating: Number(r.average_rating ?? 0),
      deliveryEnabled: Boolean(r.delivery_enabled),
      collectionEnabled: Boolean(r.collection_enabled),
      cuisineCount: cuisineCounts.get(String(r.id)) ?? 0,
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
    deliveryEnabled: boolean;
    collectionEnabled: boolean;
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
    z.object({ token: z.string().optional(), restaurantId: pbIdSchema }).parse(input),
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
        deliveryEnabled: Boolean(restaurant.delivery_enabled),
        collectionEnabled: Boolean(restaurant.collection_enabled),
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

export interface OrderAdjustmentRow {
  id: string;
  adjustmentType: string;
  amountCents: number;
  reason: string;
  createdAt: string;
}

export interface RefundQueueRow {
  id: string;
  orderId: string;
  orderReference: string;
  restaurantName: string;
  amountCents: number;
  mechanism: string;
  status: string;
  reason: string;
  initiatedAt: string;
  processedAt: string;
  paystackRefundPresent: boolean;
  adjustments: OrderAdjustmentRow[];
}

export const refundsListFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ rows: RefundQueueRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const refunds = await pb.collection(PB_COLLECTIONS.refunds).getFullList({
      sort: "-created",
      expand: "order,order.restaurant",
      requestKey: null,
    });
    // Linked order_adjustments rows for the refunds' orders, newest first.
    const orderIds = [...new Set(refunds.map((r) => String(r.order)).filter(Boolean))];
    const adjustmentsByOrder = new Map<string, OrderAdjustmentRow[]>();
    if (orderIds.length > 0) {
      const adjustments = await pb
        .collection(PB_COLLECTIONS.orderAdjustments)
        .getFullList({ filter: orderIds.map((id) => `order = "${id}"`).join(" || "), sort: "-created", requestKey: null })
        .catch(() => []);
      for (const a of adjustments) {
        const key = String(a.order);
        const list = adjustmentsByOrder.get(key) ?? [];
        list.push({
          id: String(a.id),
          adjustmentType: String(a.adjustment_type ?? ""),
          amountCents: Math.round(Number(a.amount_cents ?? 0)),
          reason: String(a.reason ?? ""),
          createdAt: String(a.created ?? ""),
        });
        adjustmentsByOrder.set(key, list);
      }
    }
    return {
      rows: refunds.map((r) => {
        const order = r.expand?.order as Record<string, unknown> | undefined;
        return {
          id: String(r.id),
          orderId: String(r.order ?? ""),
          orderReference: String(order?.order_reference ?? ""),
          restaurantName: String(r.expand?.order?.expand?.restaurant?.name ?? ""),
          amountCents: Math.round(Number(r.amount_cents ?? 0)),
          mechanism: String(r.mechanism ?? ""),
          status: String(r.status ?? ""),
          reason: String(r.reason ?? ""),
          initiatedAt: String(r.initiated_at ?? ""),
          processedAt: String(r.processed_at ?? ""),
          paystackRefundPresent: Boolean(r.paystack_refund_id),
          adjustments: adjustmentsByOrder.get(String(r.order)) ?? [],
        };
      }),
    };
  });

export interface ChargebackRow {
  id: string;
  orderReference: string;
  restaurantName: string;
  amountCents: number;
  status: string;
  stage: string;
  evidenceDueAt: string;
  resolutionNote: string;
}

/** Read-only chargeback tracking (open | under_review | won | lost | resolved). */
export const chargebacksFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ rows: ChargebackRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const chargebacks = await pb.collection(PB_COLLECTIONS.chargebacks).getFullList({
      sort: "-created",
      expand: "order,order.restaurant",
      requestKey: null,
    });
    return {
      rows: chargebacks.map((c) => ({
        id: String(c.id),
        orderReference: String(c.expand?.order?.order_reference ?? ""),
        restaurantName: String(c.expand?.order?.expand?.restaurant?.name ?? ""),
        amountCents: Math.round(Number(c.amount_cents ?? 0)),
        status: String(c.status ?? ""),
        stage: String(c.stage ?? ""),
        evidenceDueAt: String(c.evidence_due_at ?? ""),
        resolutionNote: String(c.resolution_note ?? ""),
      })),
    };
  });

// ---------------------------------------------------------------- reports

export interface ContentReportRow {
  id: string;
  reason: string;
  status: string;
  restaurantId: string;
  restaurantName: string;
  mediaAssetId: string;
  menuItemId: string;
  reviewId: string;
  /** profile_header | image_lightbox | menu_item | review | other (Gap 2). */
  targetType: string;
  /** moderation_status of the flagged media asset ("" when none). */
  mediaModerationStatus: string;
  /** Flagged review summary ("" when the target is not a review). */
  reviewRating: number;
  reviewText: string;
  reviewPublished: boolean;
  note: string;
  createdAt: string;
}

const REPORT_STATUS_FILTERS = ["queue", "all", "open", "reviewing", "actioned", "dismissed"] as const;

export const contentReportsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().optional(), status: z.enum(REPORT_STATUS_FILTERS).optional() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ rows: ContentReportRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const status = data.status ?? "queue";
    // "queue" = the moderation inbox: open + reviewing reports.
    const filter =
      status === "queue"
        ? 'status = "open" || status = "reviewing"'
        : status === "all"
          ? ""
          : `status = "${status}"`;
    const reports = await pb.collection(PB_COLLECTIONS.contentReports).getFullList({
      filter,
      sort: "-created",
      expand: "restaurant,media_asset,menu_item,review",
      requestKey: null,
    });
    return {
      rows: reports.map((r) => {
        const media = (r.expand?.media_asset ?? null) as Record<string, unknown> | null;
        const review = (r.expand?.review ?? null) as Record<string, unknown> | null;
        return {
          id: String(r.id),
          reason: String(r.reason ?? "other"),
          status: String(r.status ?? ""),
          restaurantId: String(r.restaurant ?? ""),
          restaurantName: String(r.expand?.restaurant?.name ?? "Unknown restaurant"),
          mediaAssetId: r.media_asset ? String(r.media_asset) : "",
          menuItemId: r.menu_item ? String(r.menu_item) : "",
          reviewId: r.review ? String(r.review) : "",
          targetType: String(r.target_type ?? "other"),
          mediaModerationStatus: media ? String(media.moderation_status ?? "live") : "",
          reviewRating: review ? Number(review.rating ?? 0) : 0,
          reviewText: review ? String(review.text ?? "") : "",
          reviewPublished: review ? review.published === true : false,
          note: String(r.note ?? ""),
          createdAt: String(r.created ?? ""),
        };
      }),
    };
  });

// ---------------------------------------------------------- abuse appeals

export interface AbuseAppealRow {
  id: string;
  subjectType: string;
  subjectUserName: string;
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
      expand: "subject_user",
      requestKey: null,
    });
    return {
      rows: checks.map((c) => ({
        id: String(c.id),
        subjectType: String(c.subject_type ?? ""),
        subjectUserName: String(c.expand?.subject_user?.name ?? c.expand?.subject_user?.email ?? ""),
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

export interface FeeReportTotals {
  lowOrderFeeCents: number;
  coordinationFeeCents: number;
  commissionCents: number;
  individualServiceFeeCents: number;
  ordersCount: number;
  from: string;
  to: string;
}

export interface FeeReportResult {
  totals: FeeReportTotals;
  perIdentifier: Array<{ identifier: string; count: number; totalCents: number }>;
  perChannel: Array<{ channel: string; orders: number; totalCents: number }>;
}

const FEE_IDENTIFIER_VALUES = [
  "GROUP_ORDER_COORDINATION_FEE",
  "LOW_ORDER_FEE",
  "RESTAURANT_COMMISSION",
  "INDIVIDUAL_SERVICE_FEE",
] as const;

const ORDER_CHANNEL_VALUES = [
  "MARKETPLACE_DELIVERY",
  "MARKETPLACE_COLLECTION",
  "QR_TABLE",
  "DINE_IN",
  "COUNTER",
  "WAITER",
  "CATERING",
] as const;

export const feeReportFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({
        token: z.string().optional(),
        from: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        to: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        feeIdentifier: z.enum([...FEE_IDENTIFIER_VALUES, "all"]).optional(),
        restaurantId: pbIdSchema.optional(),
        channel: z.enum([...ORDER_CHANNEL_VALUES, "all"]).optional(),
      })
      .parse(input),
  )
  .handler(async ({ data }): Promise<FeeReportResult> => {
    const { pb } = await requireStaff(requireToken(data));
    const fromIso = `${data.from}T00:00:00.000Z`;
    const toIso = `${data.to}T23:59:59.999Z`;

    // identifier/restaurant filters run server-side; the channel filter is
    // applied in memory over the order join (PB filters cannot reach
    // expanded fields).
    const parts = [`created >= "${fromIso}"`, `created <= "${toIso}"`, 'charged = true'];
    if (data.feeIdentifier && data.feeIdentifier !== "all") {
      parts.push(`fee_identifier = "${data.feeIdentifier}"`);
    }
    if (data.restaurantId) {
      parts.push(`restaurant = "${data.restaurantId}"`);
    }
    const lines = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: parts.join(" && "),
      expand: "order",
      requestKey: null,
    });
    const scoped =
      data.channel && data.channel !== "all"
        ? lines.filter((l) => String((l.expand?.order as Record<string, unknown> | undefined)?.channel ?? "") === data.channel)
        : lines;

    const sumByIdentifier = new Map<string, { count: number; totalCents: number }>();
    const sumByChannel = new Map<string, { orders: Set<string>; totalCents: number }>();
    for (const line of scoped) {
      const identifier = String(line.fee_identifier ?? "");
      const cents = Math.round(Number(line.amount_cents ?? 0));
      const bucket = sumByIdentifier.get(identifier) ?? { count: 0, totalCents: 0 };
      bucket.count += 1;
      bucket.totalCents += cents;
      sumByIdentifier.set(identifier, bucket);
      const channel = String((line.expand?.order as Record<string, unknown> | undefined)?.channel ?? "");
      const channelBucket = sumByChannel.get(channel) ?? { orders: new Set<string>(), totalCents: 0 };
      channelBucket.orders.add(String(line.order ?? ""));
      channelBucket.totalCents += cents;
      sumByChannel.set(channel, channelBucket);
    }
    const sumOf = (identifier: string) => sumByIdentifier.get(identifier)?.totalCents ?? 0;

    // Unfiltered run: totals come from the canonical services/api feeReport
    // aggregate (identical sums; kept as the domain-layer source of truth).
    let totals: FeeReportTotals;
    if (!data.feeIdentifier && !data.channel && !data.restaurantId) {
      totals = await feeReport(pb, fromIso, toIso);
    } else {
      totals = {
        lowOrderFeeCents: sumOf("LOW_ORDER_FEE"),
        coordinationFeeCents: sumOf("GROUP_ORDER_COORDINATION_FEE"),
        // Mirror services/api feeReport: the raw sums are reported but the
        // totals table renders them locked at zero (feeReportRows).
        commissionCents: sumOf("RESTAURANT_COMMISSION"),
        individualServiceFeeCents: sumOf("INDIVIDUAL_SERVICE_FEE"),
        ordersCount: new Set(scoped.map((l) => String(l.order ?? ""))).size,
        from: fromIso,
        to: toIso,
      };
    }
    return {
      totals,
      perIdentifier: [...sumByIdentifier.entries()]
        .map(([identifier, bucket]) => ({ identifier, count: bucket.count, totalCents: bucket.totalCents }))
        .sort((a, b) => b.totalCents - a.totalCents),
      perChannel: [...sumByChannel.entries()]
        .map(([channel, bucket]) => ({ channel, orders: bucket.orders.size, totalCents: bucket.totalCents }))
        .sort((a, b) => b.totalCents - a.totalCents),
    };
  });

// ------------------------------------------------------ champion credits

export interface ChampionCreditRow {
  id: string;
  userName: string;
  orderReference: string;
  entryType: string;
  amountCents: number;
  expiresAt: string;
  createdAt: string;
}

const CHAMPION_ENTRY_TYPES = ["earned", "spent", "expired", "reversed", "all"] as const;

export const championCreditLedgerFn = createServerFn({ method: "GET" })
  .validator((input: unknown) =>
    z
      .object({ token: z.string().optional(), entryType: z.enum(CHAMPION_ENTRY_TYPES).optional() })
      .parse(input),
  )
  .handler(async ({ data }): Promise<{ rows: ChampionCreditRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const filter =
      data.entryType && data.entryType !== "all" ? `entry_type = "${data.entryType}"` : "";
    const entries = await pb.collection(PB_COLLECTIONS.championCreditLedger).getFullList({
      filter,
      sort: "-created",
      expand: "user,order",
      requestKey: null,
    });
    return {
      rows: entries.map((e) => ({
        id: String(e.id),
        userName: String(e.expand?.user?.name ?? e.expand?.user?.email ?? "Unknown user"),
        orderReference: String(e.expand?.order?.order_reference ?? ""),
        entryType: String(e.entry_type ?? ""),
        amountCents: Math.round(Number(e.amount_cents ?? 0)),
        expiresAt: String(e.expires_at ?? ""),
        createdAt: String(e.created ?? ""),
      })),
    };
  });

// ------------------------------------------------- credits ledger + budget

export interface CreditLedgerRow {
  id: string;
  source: string;
  userName: string;
  amountCents: number;
  createdAt: string;
  note: string;
}

export interface CreditsDashboardData {
  budget: {
    monthKey: string;
    capCents: number;
    issuedCents: number;
    remainingCents: number;
    paused: boolean;
    mrrCents: number;
  };
  issuanceBySource: Array<{ source: string; cents: number }>;
  recent: CreditLedgerRow[];
}

const ISSUANCE_SOURCES = ["welcome_credit", "referral", "champion_credit"] as const;

export const creditsDashboardFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<CreditsDashboardData> => {
    const { pb } = await requireStaff(requireToken(data));
    // Budget: issued (this month) vs cap = max(R200 floor, 5% of active/trial MRR).
    const budget = await getCreditBudgetStatus(pb, DEFAULT_CREDIT_BUDGET);
    const [issuanceEntries, allEntries] = await Promise.all([
      pb
        .collection(PB_COLLECTIONS.creditsLedger)
        .getFullList({
          filter: ISSUANCE_SOURCES.map((s) => `source = "${s}"`).join(" || "),
          requestKey: null,
        }),
      pb
        .collection(PB_COLLECTIONS.creditsLedger)
        .getFullList({ sort: "-created", expand: "user", requestKey: null }),
    ]);
    const monthKey = monthKeyFor(new Date());
    const issuanceBySource = ISSUANCE_SOURCES.map((source) => {
      let cents = 0;
      for (const entry of issuanceEntries) {
        if (String(entry.source ?? "") !== source) continue;
        const created = new Date(String(entry.created ?? "")).getTime();
        if (!Number.isFinite(created) || monthKeyFor(new Date(created)) !== monthKey) continue;
        const amount = Math.round(Number(entry.amount_cents ?? 0));
        if (amount > 0) cents += amount;
      }
      return { source, cents };
    });
    const recent: CreditLedgerRow[] = allEntries.slice(0, 12).map((e) => ({
      id: String(e.id),
      source: String(e.source ?? ""),
      userName: String(e.expand?.user?.name ?? e.expand?.user?.email ?? "Unknown user"),
      amountCents: Math.round(Number(e.amount_cents ?? 0)),
      createdAt: String(e.created ?? ""),
      note: String(e.note ?? ""),
    }));
    return {
      budget: {
        monthKey: budget.monthKey,
        capCents: budget.capCents,
        issuedCents: budget.issuedCents,
        remainingCents: budget.remainingCents,
        paused: budget.paused,
        mrrCents: budget.mrrCents,
      },
      issuanceBySource,
      recent,
    };
  });

// ---------------------------------------------------------- subscriptions

export interface SubscriptionRow {
  id: string;
  organisationName: string;
  restaurantName: string;
  planId: string;
  status: string;
  priceCents: number;
  currentPeriodEnd: string;
  ordersDisabled: boolean;
  cancelAtPeriodEnd: boolean;
}

export const subscriptionsFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ rows: SubscriptionRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const subs = await pb.collection(PB_COLLECTIONS.subscriptions).getFullList({
      sort: "-created",
      expand: "organisation,restaurant",
      requestKey: null,
    });
    return {
      rows: subs.map((s) => ({
        id: String(s.id),
        organisationName: String(s.expand?.organisation?.name ?? "Unknown organisation"),
        restaurantName: String(s.expand?.restaurant?.name ?? ""),
        planId: String(s.plan_id ?? ""),
        status: String(s.status ?? ""),
        priceCents: Math.round(Number(s.price_cents ?? 0)),
        currentPeriodEnd: String(s.current_period_end ?? ""),
        ordersDisabled: Boolean(s.orders_disabled),
        cancelAtPeriodEnd: Boolean(s.cancel_at_period_end),
      })),
    };
  });

// ------------------------------------------- promotions + vouchers (RO)

export interface PromotionRow {
  id: string;
  restaurantName: string;
  name: string;
  code: string;
  discountType: string;
  percentageBps: number;
  fixedAmountCents: number;
  status: string;
  redemptionCount: number;
  attributedRevenueCents: number;
}

export interface VoucherRow {
  id: string;
  code: string;
  type: string;
  valueCents: number;
  status: string;
  expiresAt: string;
}

export const promotionsVouchersFn = createServerFn({ method: "GET" })
  .validator((input: unknown) => tokenSchema.parse(input))
  .handler(async ({ data }): Promise<{ promotions: PromotionRow[]; vouchers: VoucherRow[] }> => {
    const { pb } = await requireStaff(requireToken(data));
    const [promotions, vouchers] = await Promise.all([
      pb
        .collection(PB_COLLECTIONS.promotions)
        .getFullList({ sort: "-created", expand: "restaurant", requestKey: null }),
      pb.collection(PB_COLLECTIONS.vouchers).getFullList({ sort: "-created", requestKey: null }),
    ]);
    return {
      promotions: promotions.map((p) => ({
        id: String(p.id),
        restaurantName: String(p.expand?.restaurant?.name ?? "Unknown restaurant"),
        name: String(p.name ?? ""),
        code: String(p.code ?? ""),
        discountType: String(p.discount_type ?? ""),
        percentageBps: Math.round(Number(p.percentage_bps ?? 0)),
        fixedAmountCents: Math.round(Number(p.fixed_amount_cents ?? 0)),
        status: String(p.status ?? ""),
        redemptionCount: Math.round(Number(p.redemption_count ?? 0)),
        attributedRevenueCents: Math.round(Number(p.attributed_revenue_cents ?? 0)),
      })),
      vouchers: vouchers.map((v) => ({
        id: String(v.id),
        code: String(v.code ?? ""),
        type: String(v.type ?? ""),
        valueCents: Math.round(Number(v.value_cents ?? 0)),
        status: String(v.status ?? ""),
        expiresAt: String(v.expires_at ?? ""),
      })),
    };
  });
