/**
 * Client-safe shared types for the portal's server-function results.
 *
 * No runtime imports from server-only packages here — the only @numo/api
 * references are `import type`, which compile away.
 */

import type { AuthErrorCode, AuthSessionUser, PortalSessionState } from "@numo/api";

export type PortalStatus = PortalSessionState["status"];

export type AuthErrorPayload = {
  code: AuthErrorCode;
  details?: Record<string, string>;
};

export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: AuthErrorPayload };

/**
 * Result shape for the iteration-3 domain server functions. Domain error
 * codes are stable strings (profile/order/subscription codes + "forbidden",
 * "not_found", "invalid_status_transition", "unexpected"); `details` carries
 * per-field messages for validation failures.
 */
export type FnError = { code: string; details?: Record<string, string>; message?: string };

export type FnResult<T> = { ok: true; data: T } | { ok: false; error: FnError };

/** Outcome of the two-stage login (and of the MFA challenge step). */
export interface LoginOutcome {
  next: "signed_in" | "unverified" | "mfa_required";
  /** Portal status computed right after the session cookie was written. */
  status?: PortalStatus;
  user?: AuthSessionUser;
  /** Member role (iteration-15 permission matrix). */
  role?: "owner" | "manager" | "staff";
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
  paymentMethod: string;
  channel: string;
  deliveryMode: string;
  isGroupOrder: boolean;
  orderTotalCents: number;
  submittedAt: string | null;
  createdAt: string;
  deliveryJobStatus: string | null;
}

export interface OrdersListDto {
  orders: OrderListItem[];
  restaurantName: string | null;
}

// ---------------------------------------------------------------------------
// order intake (iteration 3)
// ---------------------------------------------------------------------------

/** Integer-cents fee breakdown — money is ALWAYS integer cents (ZAR). */
export interface OrderFeeBreakdownDto {
  foodSubtotalPreDiscountCents: number;
  discountTotalCents: number;
  foodSubtotalPostDiscountCents: number;
  deliveryCents: number;
  lowOrderFeeCents: number;
  coordinationFeeTotalCents: number;
  feesTotalCents: number;
  creditsAppliedCents: number;
  deliveryProcessingFeeCents: number;
  orderTotalCents: number;
}

export interface OrderDetailItemDto {
  id: string;
  name: string;
  quantity: number;
  unitPriceCents: number;
  lineTotalCents: number;
  notes: string;
  participantName: string | null;
}

export interface OrderDetailParticipantDto {
  id: string;
  displayName: string;
  preDiscountFoodSubtotalCents: number;
  discountAllocationCents: number;
  postDiscountFoodSubtotalCents: number;
  coordinationFeeCents: number;
  lowOrderFeeShareCents: number;
  participantTotalCents: number;
}

export interface OrderDetailDto {
  id: string;
  orderReference: string;
  channel: string;
  status: string;
  paymentStatus: string;
  paymentCollectedBy: string;
  paymentMethod: string;
  deliveryMode: string;
  isGroupOrder: boolean;
  currency: string;
  fees: OrderFeeBreakdownDto;
  submittedAt: string | null;
  collectionReference: string | null;
  /** Set when the order was linked to a table session (waiter/QR flow). */
  tableSession: { id: string; tableLabel: string; status: string } | null;
  delivery: {
    contactName: string;
    contactPhone: string;
    addressLine1: string;
    suburb: string;
    city: string;
    notes: string;
  } | null;
  items: OrderDetailItemDto[];
  participants: OrderDetailParticipantDto[];
  deliveryJob: { status: string; provider: string; trackingUrl: string } | null;
}

export interface UpdateOrderStatusDto {
  updated: true;
  status: string;
  adjustmentId: string | null;
}

// ---------------------------------------------------------------------------
// counter / waiter till + tables + KDS (iteration 3)
// ---------------------------------------------------------------------------

export interface ServiceFlagsDto {
  deliveryEnabled: boolean;
  collectionEnabled: boolean;
  deliveryMode: string;
  dineInEnabled: boolean;
  payAtTillEnabled: boolean;
  cashAtTillEnabled: boolean;
  groupOrderEnabled: boolean;
}

export interface OrderingMenuDto {
  restaurantName: string;
  flags: ServiceFlagsDto;
  categories: { id: string; name: string }[];
  items: { id: string; categoryId: string; name: string; priceCents: number }[];
}

export interface TillOrderResultDto {
  orderId: string;
  orderReference: string;
  orderTotalCents: number;
  tableLabel: string | null;
}

/** Items on one order linked to an open table session (staff view). */
export interface SessionOrderDto {
  id: string;
  orderReference: string;
  status: string;
  items: { participantName: string; name: string; quantity: number }[];
}

export interface TablesOverviewDto {
  tables: {
    id: string;
    label: string;
    seats: number;
    isActive: boolean;
    /** QR target `<customer-origin>/table/<id>`; null when no origin is configured. */
    qrTargetUrl: string | null;
  }[];
  sessions: {
    id: string;
    tableLabel: string;
    status: string;
    openedAt: string | null;
    closedAt: string | null;
    participants: { id: string; displayName: string; joinedAt: string | null }[];
    /** Orders linked to this session (only fetched for open sessions). */
    orders: SessionOrderDto[];
  }[];
}

export interface SaveTableDto {
  saved: true;
  tableId: string;
  label: string;
  qrTargetUrl: string | null;
}

export interface OpenSessionDto {
  sessionId: string;
  status: "open";
  openedAt: string | null;
}

export interface CloseSessionDto {
  closed: true;
  sessionId: string;
  closedAt: string | null;
}

// ---------------------------------------------------------------------------
// order search filters (iteration 6)
// ---------------------------------------------------------------------------

export interface OrdersFilteredDto extends OrdersListDto {
  /** Number of rows matching the filters (PocketBase totalItems). */
  total: number;
}

export interface OrdersFilterInput {
  query?: string;
  from?: string;
  to?: string;
  status?: string;
  channel?: string;
}

export interface KdsTicketItemDto {
  participant: string;
  name: string;
  quantity: number;
  notes: string;
}

export interface KdsTicketDto {
  id: string;
  orderId: string;
  status: string;
  createdAt: string;
  items: KdsTicketItemDto[];
}

/**
 * KDS realtime bootstrap. The user's own PocketBase token is returned to
 * their browser (after the session-cookie check) so the client can subscribe
 * to kitchen_tickets and push status updates with the member-guarded rules.
 */
export interface KdsBootstrapDto {
  browserUrl: string;
  token: string;
  restaurantId: string;
  tickets: KdsTicketDto[];
}

// ---------------------------------------------------------------------------
// menu management (iteration 3)
// ---------------------------------------------------------------------------

export interface MenuAdminCategoryDto {
  id: string;
  name: string;
  displayOrder: number;
  isActive: boolean;
}

export interface MenuAdminItemDto {
  id: string;
  categoryId: string;
  name: string;
  description: string;
  priceCents: number;
  isAvailable: boolean;
  isFeatured: boolean;
  dietaryTags: string[];
  imageNames: string[];
  /** Allergen select-multi values (iteration-4 Gap 3). */
  allergens: string[];
  /** Explicit "this item has none of the listed allergens" flag. */
  allergenConfirmedNone: boolean;
}

export interface MenuAdminDto {
  categories: MenuAdminCategoryDto[];
  items: MenuAdminItemDto[];
}

export interface MenuItemImageInput {
  fileName: string;
  mimeType: string;
  base64: string;
  sizeBytes: number;
}

// ---------------------------------------------------------------------------
// website & profile editor (iteration 3)
// ---------------------------------------------------------------------------

/** One day's trading hours. Times are local HH:MM strings ("08:30"). */
export interface DayHours {
  open: string;
  close: string;
  closed: boolean;
}

export type DayKey = "mon" | "tue" | "wed" | "thu" | "fri" | "sat" | "sun";

export type WeeklyHours = Record<DayKey, DayHours>;

export interface BrandTokenOptionDto {
  token: string;
  hex: string;
}

export interface WebsiteMediaAssetDto {
  id: string;
  kind: string;
  fileName: string;
  altText: string;
  rightsConfirmed: boolean;
  isAiGenerated: boolean;
  sizeBytes: number;
  url: string | null;
  /** live | reported | hidden | removed — hidden/removed get an owner badge. */
  moderationStatus: string;
}

/** One operating_hours row (0=Sunday … 6=Saturday, "HH:MM" times). */
export interface OperatingHoursRowDto {
  dayOfWeek: number;
  openTime: string;
  closeTime: string;
  isClosed: boolean;
}

/** One special_hours override row. */
export interface SpecialHoursRowDto {
  id?: string;
  date: string; // "YYYY-MM-DD"
  status: "open" | "closed";
  openTime?: string;
  closeTime?: string;
  note?: string;
}

export interface ContentReportDto {
  id: string;
  reason: string;
  status: string;
  note: string;
  createdAt: string;
}

export interface ProfileVersionDto {
  id: string;
  version: number;
  publishedAt: string | null;
}

export interface WebsiteDataDto {
  restaurant: {
    id: string;
    name: string;
    slug: string;
    status: string;
    description: string;
    logoUrl: string | null;
    coverImageUrl: string | null;
    cuisinesCount: number;
    hasLocation: boolean;
    hasContact: boolean;
    hasMenuWithPricedItems: boolean;
    orderingEnabled: boolean;
    flags: ServiceFlagsDto;
    contact: {
      phone: string;
      contactEmail: string;
      websiteUrl: string;
      instagramUrl: string;
      facebookUrl: string;
    };
  };
  profile: {
    layoutPreset: string;
    sectionOrder: string[];
    brandTokens: { primaryToken?: string; accentToken?: string; backgroundToken?: string };
    typographyPreset: string;
    story: string;
    aiDisclosure: boolean;
    publishStatus: string;
  } | null;
  /** Live operational hours (operating_hours rows) — the hours source since iteration 4. */
  operatingHours: OperatingHoursRowDto[];
  /** Live special_hours overrides. */
  specialHours: SpecialHoursRowDto[];
  versions: ProfileVersionDto[];
  media: WebsiteMediaAssetDto[];
  contentReports: ContentReportDto[];
  completeness: { score: number; indexable: boolean; missing: string[] } | null;
  brandTokenOptions: BrandTokenOptionDto[];
  typographyPresets: string[];
  galleryLimit: number;
}

export interface MediaAssetDto {
  id: string;
  kind: string;
  fileName: string;
  altText: string;
  rightsConfirmed: boolean;
  isAiGenerated: boolean;
  sizeBytes: number;
  moderationStatus: string;
  url: string | null;
}

export interface PublishProfileResultDto {
  version: number;
  publishStatus: "published";
  indexable: boolean;
  completenessScore: number;
  warnings: string[];
}

export interface RollbackResultDto {
  rolledBackTo: number;
  newVersion: number;
  indexable: boolean;
}

export interface SaveServiceFlagsDto {
  saved: true;
}

/** Result of saving the 7-day week + special hours (iteration-4 Gap 4). */
export interface SaveHoursDto {
  saved: true;
  /** Days persisted (one row per day of week). */
  operatingDays: number;
  /** Special-hour overrides persisted. */
  specialDays: number;
}

/** Published review as shown in the read-only portal reviews list (Gap 2). */
export interface RestaurantReviewDto {
  id: string;
  rating: number;
  text: string;
  createdAt: string;
}

export interface ReviewsListDto {
  reviews: RestaurantReviewDto[];
  averageRating: number;
  reviewCount: number;
  restaurantName: string;
}

export interface ReportReviewDto {
  reported: true;
  reportId: string;
}

// ---------------------------------------------------------------------------
// staff management (iteration 6)
// ---------------------------------------------------------------------------

export interface StaffMemberDto {
  id: string;
  userId: string;
  email: string;
  name: string;
  role: string;
  status: string;
  verified: boolean;
}

export interface StaffListDto {
  members: StaffMemberDto[];
  /** The signed-in member's own membership row id (used for self-marking). */
  selfMemberId: string | null;
  restaurantName: string;
}

export interface InviteMemberDto {
  invited: true;
  memberId: string;
  email: string;
  role: string;
  /** Always false in this release — the invite email is deferred (Resend-ready). */
  emailSent: boolean;
}

export interface ChangeMemberRoleDto {
  updated: true;
  memberId: string;
  role: string;
}

export interface RemoveMemberDto {
  updated: true;
  memberId: string;
  status: "revoked";
}

// ---------------------------------------------------------------------------
// promotions (restaurant-funded; vouchers are platform instruments)
// ---------------------------------------------------------------------------

export interface PromotionDto {
  id: string;
  name: string;
  code: string;
  discountType: "percentage" | "fixed";
  percentageBps: number;
  fixedAmountCents: number;
  maxDiscountAmountCents: number;
  minFoodSubtotalCents: number;
  usageLimit: number;
  /** Recorded only — backend enforcement is deferred (enforced for vouchers). */
  perCustomerLimit: number;
  status: string;
  redemptionCount: number;
}

export interface PromotionsListDto {
  promotions: PromotionDto[];
}

export interface SavePromotionDto {
  saved: true;
  promotionId: string;
}

// ---------------------------------------------------------------------------
// dashboard "today" strip (iteration 6)
// ---------------------------------------------------------------------------

export interface TodaySpecialDto {
  date: string;
  special: { date: string; status: "open" | "closed"; openTime?: string; closeTime?: string; note?: string } | null;
}

// ---------------------------------------------------------------------------
// billing (iteration 3)
// ---------------------------------------------------------------------------

export interface SubscriptionDto {
  planId: string;
  status: string;
  priceCents: number;
  trialEndsAt: string | null;
  currentPeriodStart: string | null;
  currentPeriodEnd: string | null;
  graceEndsAt: string | null;
  ordersDisabled: boolean;
  cancelAtPeriodEnd: boolean;
}

export interface BillingOverviewDto {
  organisationName: string | null;
  /** The signed-in member's restaurant role (drives owner-only UI). */
  role: string;
  subscription: SubscriptionDto | null;
  paymentMethod: { masked: string; mock: true } | null;
}

export interface SavePaymentMethodDto {
  saved: true;
  masked: string;
  mock: true;
}
