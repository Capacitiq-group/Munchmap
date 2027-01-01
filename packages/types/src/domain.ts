/**
 * Shared NUMO domain types (DTOs between apps and services/api).
 * Money is ALWAYS integer cents (ZAR) in these types.
 */

// ---------------------------------------------------------------- channels

export type OrderChannel =
  | "MARKETPLACE_DELIVERY"
  | "MARKETPLACE_COLLECTION"
  | "QR_TABLE"
  | "DINE_IN"
  | "COUNTER"
  | "WAITER"
  | "CATERING";

export type InRestaurantChannel = "QR_TABLE" | "DINE_IN" | "COUNTER" | "WAITER";

export type PaymentCollectedBy = "numo_paystack" | "restaurant_counter";

export type PaymentMethod =
  | "none"
  | "card"
  | "eft"
  | "munch_credits"
  | "credits_plus_card"
  | "till_cash"
  | "till_card"
  | "till_wallet"
  | "till_other";

export type DeliveryMode = "uber_direct" | "restaurant_courier" | "collection" | "none";

export type OrderStatus =
  | "draft"
  | "submitted"
  | "confirmed"
  | "preparing"
  | "ready_for_delivery"
  | "out_for_delivery"
  | "ready_for_collection"
  | "collected"
  | "completed"
  | "cancelled"
  | "disputed";

export type PaymentStatus = "unpaid" | "paid" | "partially_refunded" | "refunded" | "not_required";

// ------------------------------------------------------------------ orders

export interface CartItemInput {
  menuItemId: string;
  quantity: number;
  notes?: string;
}

export interface OrderParticipantInput {
  userId?: string;
  displayName: string;
  items: CartItemInput[];
}

export interface DeliveryDetailsInput {
  contactName: string;
  contactPhone: string;
  addressLine1: string;
  suburb?: string;
  city: string;
  notes?: string;
}

export interface CreateOrderInput {
  restaurantId: string;
  channel: OrderChannel;
  isGroupOrder: boolean;
  participants: OrderParticipantInput[];
  /** At most ONE discount per order (no stacking). */
  discountCode?: string;
  deliveryMode: DeliveryMode;
  delivery?: DeliveryDetailsInput;
  /** Numo Credits tendered as payment. */
  creditsToApplyCents?: number;
  /** Pay-at-till channels only. */
  tillMethod?: "till_cash" | "till_card" | "till_wallet" | "till_other";
}

export interface OrderFeeSummary {
  foodSubtotalPreDiscountCents: number;
  discountTotalCents: number;
  foodSubtotalPostDiscountCents: number;
  deliveryCents: number;
  lowOrderFeeCents: number;
  coordinationFeeTotalCents: number;
  feesTotalCents: number;
  creditsAppliedCents: number;
  orderTotalCents: number;
  currency: "ZAR";
}

export interface OrderParticipantSummary {
  participantId: string;
  displayName: string;
  preDiscountFoodSubtotalCents: number;
  discountAllocationCents: number;
  postDiscountFoodSubtotalCents: number;
  coordinationFeeCents: number;
}

export interface OrderDto {
  id: string;
  orderReference: string;
  restaurantId: string;
  restaurantName: string;
  channel: OrderChannel;
  status: OrderStatus;
  paymentStatus: PaymentStatus;
  paymentCollectedBy: PaymentCollectedBy;
  paymentMethod: PaymentMethod;
  deliveryMode: DeliveryMode;
  isGroupOrder: boolean;
  fees: OrderFeeSummary;
  participants: OrderParticipantSummary[];
  collectionReference?: string;
  submittedAt?: string;
}

// ------------------------------------------------------------------ credits

export type CreditsLedgerSource =
  | "welcome_credit"
  | "referral"
  | "champion_credit"
  | "refund_reversal"
  | "spend"
  | "expiry";

export interface CreditsBalance {
  balanceCents: number;
  entries: Array<{
    source: CreditsLedgerSource;
    amountCents: number;
    expiresAt?: string;
    note?: string;
    createdAt: string;
  }>;
}

// -------------------------------------------------------------- promotions

export interface PublicRestaurantDto {
  id: string;
  name: string;
  slug: string;
  description: string;
  city: string;
  cuisines: string[];
  logoUrl?: string;
  coverImageUrl?: string;
  averageRating: number;
  reviewCount: number;
  isOpen: boolean;
  /** Delivery/collection are NOT mutually exclusive (pre-start #2). */
  deliveryEnabled: boolean;
  collectionEnabled: boolean;
  /** Delivery ROUTE when delivery is enabled (uber_direct | restaurant_courier | both). */
  deliveryMode: DeliveryMode;
  deliveryPriceCents: number;
  estimatedPreparationMinutes: number;
  dineInEnabled: boolean;
  payAtTillEnabled: boolean;
  cashAtTillEnabled: boolean;
  /** Busy Mode (iteration-11 §4.2): advisory banner + extended ETA. */
  busyMode: boolean;
  busyModeSetAt?: string;
}

/**
 * PUBLIC projection of a restaurant. Bank details, KYC, documents, owner
 * data, paystack codes and internal statuses are structurally absent —
 * services/api maps restaurant records through this shape (fixes the
 * official repo's full-record leak).
 */
export type PublicMenuItemDto = {
  id: string;
  name: string;
  description: string;
  priceCents: number;
  isAvailable: boolean;
  isFeatured: boolean;
  dietaryTags: string[];
  imageUrls: string[];
  categoryId: string;
  categoryName: string;
};

// ------------------------------------------------------------ mini-website

export const LAYOUT_PRESETS = ["editorial", "menu_first", "gallery", "contemporary"] as const;
export type LayoutPreset = (typeof LAYOUT_PRESETS)[number];

/**
 * Bounded section vocabulary (iteration-3 §7). Same semantic structure across
 * all four presets for SEO; only visual arrangement and theme tokens differ.
 */
export const PROFILE_SECTIONS = [
  "hero",
  "story",
  "featured_dishes",
  "menu_categories",
  "gallery",
  "promotions",
  "reviews",
  "hours_location",
  "contact_socials",
  "delivery_cta",
  "collection_cta",
  "dine_in_cta",
  "group_order_cta",
] as const;
export type ProfileSection = (typeof PROFILE_SECTIONS)[number];

export const SECTION_ORDER_BY_PRESET: Record<LayoutPreset, ProfileSection[]> = {
  editorial: [
    "hero", "story", "featured_dishes", "menu_categories", "gallery", "promotions",
    "reviews", "hours_location", "contact_socials", "delivery_cta", "collection_cta",
    "dine_in_cta", "group_order_cta",
  ],
  menu_first: [
    "menu_categories", "featured_dishes", "hero", "promotions", "gallery", "reviews",
    "hours_location", "contact_socials", "delivery_cta", "collection_cta",
    "dine_in_cta", "group_order_cta",
  ],
  gallery: [
    "gallery", "hero", "featured_dishes", "menu_categories", "promotions", "reviews",
    "hours_location", "contact_socials", "delivery_cta", "collection_cta",
    "dine_in_cta", "group_order_cta",
  ],
  contemporary: [
    "hero", "gallery", "featured_dishes", "menu_categories", "story", "promotions",
    "reviews", "hours_location", "contact_socials", "delivery_cta", "collection_cta",
    "dine_in_cta", "group_order_cta",
  ],
};

// ------------------------------------------------------------ subscriptions

export interface SubscriptionPlan {
  id: "starter" | "growth" | "business" | "enterprise";
  name: string;
  monthlyPriceCents: number;
  /** Proposed-only plans are visible but flagged unvalidated. */
  validated: boolean;
  softwareFeatures: string[];
}

/**
 * Plans differ by SOFTWARE FEATURES only — never by fees (commission is 0 on
 * every plan; nothing here gates order intake, payments, KYC, QR/counter
 * ordering, group orders or delivery). Starter is validated; Growth and
 * Business are proposed, unvalidated and configurable; Enterprise is custom
 * pricing.
 */
export const SUBSCRIPTION_PLANS: SubscriptionPlan[] = [
  {
    id: "starter",
    name: "Starter",
    monthlyPriceCents: 39900,
    validated: true,
    softwareFeatures: [
      "menu management",
      "order intake (all channels)",
      "payments + payouts ledger",
      "restaurant mini-website",
      "basic reporting",
    ],
  },
  {
    id: "growth",
    name: "Growth",
    monthlyPriceCents: 79900,
    validated: false,
    softwareFeatures: [
      "everything in Starter",
      "advanced reporting",
      "recipe costing tools",
      "promotions suite",
    ],
  },
  {
    id: "business",
    name: "Business",
    monthlyPriceCents: 149900,
    validated: false,
    softwareFeatures: [
      "everything in Growth",
      "multi-location dashboard",
      "API access",
    ],
  },
  {
    id: "enterprise",
    name: "Enterprise / Franchise",
    monthlyPriceCents: 0, // custom pricing
    validated: false,
    softwareFeatures: ["organisation/brand/location management", "custom pricing", "franchise reporting"],
  },
];

/** 14-day trial, 7-day grace, then orders disabled; history stays readable. */
export const SUBSCRIPTION_RULES = {
  billingCycle: "monthly_in_advance",
  trialDays: 14,
  graceDays: 7,
  newOrdersDisabledAfterGrace: true,
  historicalOrdersReadOnlyAfterCancellation: true,
  gatesNeverApplied: [
    "basic order intake",
    "payments",
    "receiving orders",
    "QR/counter/waiter ordering",
    "group orders",
    "delivery",
    "KYC",
  ],
} as const;
