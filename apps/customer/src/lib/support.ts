/**
 * Support tickets (iteration 6 §B4) — pure payload builder + labels.
 *
 * support_tickets schema: customer (relation, required), order (relation,
 * optional), category (select: order_issue|payment|refunds|account|
 * feedback|other), description (required), status
 * (open|responded|closed), response. The customer app only ever CREATES
 * with status "open" and reads its own rows (list rule scopes to
 * customer = @request.auth.id). There is no client-side status mutation —
 * staff respond through the admin app.
 */

export const SUPPORT_CATEGORIES = [
  "order_issue",
  "payment",
  "refunds",
  "account",
  "feedback",
  "other",
] as const;

export type SupportCategory = (typeof SUPPORT_CATEGORIES)[number];

export const SUPPORT_CATEGORY_LABELS: Record<SupportCategory, string> = {
  order_issue: "Order issue",
  payment: "Payment",
  refunds: "Refunds",
  account: "Account",
  feedback: "Feedback",
  other: "Something else",
};

/** Honest fallback contact — no live mailroom at launch (constant, .env-ish). */
export const SUPPORT_CONTACT_EMAIL = "support@munchmap.example.com";

export type SupportTicketBuildResult =
  | {
      ok: true;
      payload: {
        category: SupportCategory;
        description: string;
        orderReference?: string;
      };
    }
  | { ok: false; error: string };

/**
 * Builds the create-ticket request: category MUST be one of the six locked
 * schema values, description 20..2000 chars (a one-word ticket is not
 * answerable), order reference optional but validated to the platform's
 * MM-XXXXXX reference shape when given.
 */
export function buildSupportTicket(input: {
  category: unknown;
  description: unknown;
  orderReference?: unknown;
}): SupportTicketBuildResult {
  const category = typeof input.category === "string" && (SUPPORT_CATEGORIES as readonly string[]).includes(input.category)
    ? (input.category as SupportCategory)
    : null;
  if (!category) return { ok: false, error: "Pick a category for your request." };

  const description = (typeof input.description === "string" ? input.description : "").trim();
  if (description.length < 20) {
    return { ok: false, error: "Describe the issue in at least 20 characters so support can help." };
  }
  if (description.length > 2000) {
    return { ok: false, error: "Keep the description under 2000 characters." };
  }

  const orderReference = (typeof input.orderReference === "string" ? input.orderReference : "").trim();
  if (orderReference) {
    // Platform order references are "MM-" + 6 alphanumerics (see create-order).
    if (!/^MM-[A-Z0-9]{4,10}$/i.test(orderReference)) {
      return { ok: false, error: "Order references look like MM-ABC123 — leave the field empty if unsure." };
    }
  }

  return {
    ok: true,
    payload: {
      category,
      description,
      ...(orderReference ? { orderReference: orderReference.toUpperCase() } : {}),
    },
  };
}

export interface SupportTicketRow {
  id: string;
  category: SupportCategory | string;
  description: string;
  status: "open" | "responded" | "closed" | string;
  response: string;
  orderReference: string;
  createdAt: string;
}

export const SUPPORT_STATUS_LABELS: Record<string, string> = {
  open: "Open",
  responded: "Support responded",
  closed: "Closed",
};
