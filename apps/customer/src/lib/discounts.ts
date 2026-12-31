/**
 * ONE-DISCOUNT RULE (checkout): an order may carry either a code (restaurant
 * promotion or voucher) OR Munch Credits — never a promotion AND a
 * voucher/credit-code stacked.
 *
 * The server enforces this authoritatively (services/api createOrder resolves
 * at most one discount; credits are a payment tender, not a second discount).
 * This helper keeps the UI honest client-side: applying one discount source
 * clears the other.
 */
export type DiscountSelection =
  | { source: "none" }
  | { source: "code"; code: string }
  | { source: "credits"; creditsAppliedCents: number };

/**
 * Applies a new discount selection and clears the other source:
 *  - selecting a code clears credits;
 *  - enabling credits clears any typed code;
 *  - clearing one leaves the other untouched.
 * An empty/whitespace code is treated as "no code".
 */
export function applyDiscountSelection(
  current: DiscountSelection,
  next:
    | { source: "code"; code: string }
    | { source: "credits"; creditsAppliedCents: number }
    | { source: "none" },
): DiscountSelection {
  if (next.source === "code") {
    const code = next.code.trim();
    if (!code) return { source: "none" };
    return { source: "code", code };
  }
  if (next.source === "credits") {
    const amount = Math.max(0, Math.floor(next.creditsAppliedCents));
    if (amount <= 0) return { source: "none" };
    return { source: "credits", creditsAppliedCents: amount };
  }
  return { source: "none" };
}

/** True when a code selection and a credits selection would both be active. */
export function wouldStackDiscounts(a: DiscountSelection, b: DiscountSelection): boolean {
  const hasCode = (s: DiscountSelection) => s.source === "code";
  const hasCredits = (s: DiscountSelection) => s.source === "credits";
  return (hasCode(a) && hasCredits(b)) || (hasCredits(a) && hasCode(b));
}

/**
 * What the server actually receives:
 *  - a code selection maps to the single `discountCode` field;
 *  - credits map to `creditsToApplyCents` (payment tender);
 *  - both are never set together (enforced by applyDiscountSelection).
 */
export function toOrderDiscountInputs(selection: DiscountSelection): {
  discountCode?: string;
  creditsToApplyCents?: number;
} {
  if (selection.source === "code") return { discountCode: selection.code };
  if (selection.source === "credits") return { creditsToApplyCents: selection.creditsAppliedCents };
  return {};
}
