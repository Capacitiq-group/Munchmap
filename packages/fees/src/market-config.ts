/**
 * Market configuration (iteration-10 §3): every number, currency, tax rate,
 * threshold and window comes from a market_config row — launch seeds ZA only.
 * Rules (fee identifiers, enums, allocation rules, immutability) stay constants.
 * Money is integer minor units; documented minor-unit exponents:
 * JPY 0 · ZAR/USD/EUR 2 · KWD 3.
 */

export interface CoordinationTier {
  /** Upper bound of this tier's post-discount food subtotal (minor units), null = no upper bound. */
  up_to_minor: number | null;
  fee_minor: number;
}

export interface MarketConfig {
  code: string;
  country_code: string;
  currency: string;
  locale: string;
  timezone: string;
  tax_inclusive_pricing: boolean;
  default_tax_rate: number;
  platform_vat_registered: boolean;
  low_order_fee_threshold_minor: number;
  low_order_fee_amount_minor: number;
  coordination_fee_tiers: CoordinationTier[];
  processing_fee_pass_through: {
    scope: "delivery_only";
    vat_on_fee: number;
    rates: Record<"card" | "eft" | "intl_card", { pct: number; fixed_minor: number }>;
  };
  welcome_credit: { amount_minor: number; min_orders: number; combined_minor: number; window_days: number; expiry_days: number };
  referral: { referrer_min_completed_minor: number; referred_first_order_minor: number; reward_each_minor: number; window_days: number; expiry_days: number; monthly_cap: number };
  champion: {
    tiers: Array<{ min_minor: number; max_minor: number | null; credit_minor: number }>;
    expiry_days: number;
    cap_at_fees: boolean;
  };
  credit_budget_cap_pct_of_mrr: number;
  subscriptions: { starter_minor: number; growth_minor: number; business_minor: number; trial_days: number; grace_days: number };
  catering_lead_unlock_minor: number;
  order_accept_timeout_seconds: number;
  order_accept_warn_seconds: number;
  busy_mode_auto_off_minutes: number;
  review_edit_window_hours: number;
  version: number;
}

/** The ZA launch seed. The ONLY place these numbers may live outside tests. */
export const ZA_MARKET_CONFIG: MarketConfig = {
  code: "ZA",
  country_code: "ZA",
  currency: "ZAR",
  locale: "en-ZA",
  timezone: "Africa/Johannesburg",
  tax_inclusive_pricing: true,
  default_tax_rate: 0.15,
  platform_vat_registered: false,
  low_order_fee_threshold_minor: 7000,
  low_order_fee_amount_minor: 600,
  coordination_fee_tiers: [
    { up_to_minor: 7999, fee_minor: 300 },
    { up_to_minor: 12000, fee_minor: 400 },
    { up_to_minor: null, fee_minor: 500 },
  ],
  processing_fee_pass_through: {
    scope: "delivery_only",
    vat_on_fee: 0.15,
    rates: {
      card: { pct: 0.029, fixed_minor: 100 },
      eft: { pct: 0.02, fixed_minor: 0 },
      intl_card: { pct: 0.031, fixed_minor: 100 },
    },
  },
  welcome_credit: { amount_minor: 5000, min_orders: 2, combined_minor: 40000, window_days: 30, expiry_days: 30 },
  referral: {
    referrer_min_completed_minor: 20000,
    referred_first_order_minor: 20000,
    reward_each_minor: 2500,
    window_days: 30,
    expiry_days: 30,
    monthly_cap: 5,
  },
  champion: {
    // Tiers based on the COORDINATION FEE AMOUNT collected on the order
    // (not food subtotal). A business only earns the credit if its
    // coordination fees reach the tier threshold.
    tiers: [
      { min_minor: 2000, max_minor: 2999, credit_minor: 2000 },
      { min_minor: 3000, max_minor: 3999, credit_minor: 3000 },
      { min_minor: 4000, max_minor: null, credit_minor: 4000 },
    ],
    expiry_days: 30,
    cap_at_fees: true,
  },
  credit_budget_cap_pct_of_mrr: 0.05,
  subscriptions: { starter_minor: 39900, growth_minor: 79900, business_minor: 149900, trial_days: 30, grace_days: 7 },
  catering_lead_unlock_minor: 7900,
  order_accept_timeout_seconds: 300,
  order_accept_warn_seconds: 120,
  busy_mode_auto_off_minutes: 120,
  review_edit_window_hours: 24,
  version: 1,
};

/** Resolves the coordination tier for a post-discount subtotal from config. */
export function coordinationFeeFromConfig(
  postDiscountSubtotalCents: number,
  config: MarketConfig,
): number {
  for (const tier of config.coordination_fee_tiers) {
    if (tier.up_to_minor === null || postDiscountSubtotalCents <= tier.up_to_minor) {
      return tier.fee_minor;
    }
  }
  return config.coordination_fee_tiers[config.coordination_fee_tiers.length - 1]!.fee_minor;
}

/** Money formatting via Intl with marketConfig locale/currency. */
export function formatMoney(amountMinor: number, config: Pick<MarketConfig, "currency" | "locale">): string {
  return new Intl.NumberFormat(config.locale, { style: "currency", currency: config.currency }).format(amountMinor / Math.pow(10, minorUnitExponent(config.currency)));
}

/** Documented minor-unit exponents: JPY 0, KWD 3, most 2. */
export function minorUnitExponent(currency: string): number {
  if (currency === "JPY") return 0;
  if (currency === "KWD" || currency === "BHD" || currency === "OMR") return 3;
  return 2;
}

/** Arithmetic refuses mixed currencies. */
export function addMoney(a: { amountMinor: number; currency: string }, b: { amountMinor: number; currency: string }): { amountMinor: number; currency: string } {
  if (a.currency !== b.currency) {
    throw new Error(`mixed-currency arithmetic refused: ${a.currency} vs ${b.currency}`);
  }
  return { amountMinor: a.amountMinor + b.amountMinor, currency: a.currency };
}
