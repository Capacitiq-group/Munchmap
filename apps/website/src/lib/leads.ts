/**
 * Pure lead helpers for the marketing-site forms: the lead-type vocabulary,
 * the form -> type mapping, payload validation (consent + email + lengths),
 * the normalized PocketBase record builder, the 10-minute duplicate window
 * and the in-memory 5/hour sliding-window rate limiter.
 *
 * Everything here is pure (or injectable-clock) so the rules are unit-testable;
 * the server function in server/leads.ts composes them (the salted ip_hash
 * lives in lib/ip-hash.ts — node:crypto must stay out of the client graph).
 */

// ------------------------------------------------------------- vocabulary

export const LEAD_TYPES = ["customer_waitlist", "restaurant_application", "contact"] as const;
export type LeadType = (typeof LEAD_TYPES)[number];

export const LEAD_STATUSES = ["new", "contacted", "closed"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

/** Marketing form id -> website_leads.type. */
export type LeadFormId = "waitlist" | "for-restaurants" | "contact";

export function leadTypeForForm(formId: LeadFormId): LeadType {
  switch (formId) {
    case "waitlist":
      return "customer_waitlist";
    case "for-restaurants":
      return "restaurant_application";
    case "contact":
    default:
      return "contact";
  }
}

// ------------------------------------------------------------- validation

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export interface LeadInput {
  type: LeadType;
  name: string;
  email: string;
  phone?: string | undefined;
  restaurant_name?: string | undefined;
  area?: string | undefined;
  cuisines?: string[] | undefined;
  message?: string | undefined;
  consent: boolean;
  source?: string | undefined;
}

/**
 * Validates a lead payload. Rules: consent MUST be true, email must look
 * like an email, name 1..120; per-type extras (restaurant applications
 * carry a restaurant name; contact messages are capped hard).
 */
export function validateLeadInput(
  input: LeadInput,
): { ok: true; errors: [] } | { ok: false; errors: string[] } {
  const errors: string[] = [];
  if (!LEAD_TYPES.includes(input.type)) errors.push("Unknown form type.");
  if (!input.consent) errors.push("Consent is required — we can only follow up if you allow it.");
  if (!EMAIL_RE.test(String(input.email ?? "").trim())) errors.push("Enter a valid email address.");
  const name = String(input.name ?? "").trim();
  if (name.length === 0 || name.length > 120) errors.push("Name is required (max 120 characters).");
  if (input.phone && input.phone.trim().length > 32) errors.push("Phone is too long (max 32 characters).");
  if (input.type === "restaurant_application") {
    const restaurant = String(input.restaurant_name ?? "").trim();
    if (!restaurant) errors.push("Restaurant name is required.");
    else if (restaurant.length > 160) errors.push("Restaurant name is too long (max 160 characters).");
  }
  if (input.message && input.message.length > 2000) errors.push("Message is too long (max 2000 characters).");
  if (input.area && input.area.trim().length > 100) errors.push("Area is too long (max 100 characters).");
  if (errors.length === 0) return { ok: true, errors: [] };
  return { ok: false, errors };
}

/** Normalizes a validated payload into the PocketBase record fields. */
export function buildLeadRecord(input: LeadInput): Record<string, unknown> {
  const cuisines = (input.cuisines ?? []).map((c) => String(c).trim()).filter(Boolean).slice(0, 12);
  const phone = String(input.phone ?? "").trim().slice(0, 32);
  const restaurantName = String(input.restaurant_name ?? "").trim().slice(0, 160);
  const area = String(input.area ?? "").trim().slice(0, 100);
  const message = String(input.message ?? "").trim().slice(0, 2000);
  const source = String(input.source ?? "").trim().slice(0, 40);
  return {
    type: input.type,
    name: String(input.name ?? "").trim().slice(0, 120),
    email: String(input.email ?? "").trim().toLowerCase().slice(0, 320),
    ...(phone ? { phone } : {}),
    ...(restaurantName ? { restaurant_name: restaurantName } : {}),
    ...(area ? { area } : {}),
    ...(cuisines.length > 0 ? { cuisines } : {}),
    ...(message ? { message } : {}),
    consent: input.consent === true,
    ...(source ? { source } : {}),
    status: "new",
  };
}

// ---------------------------------------------------------------- abuse

export const RATE_LIMIT_WINDOW_MS = 60 * 60 * 1000; // 1 hour
export const RATE_LIMIT_MAX = 5; // 5 leads per hour per ip_hash
export const DUPLICATE_WINDOW_MS = 10 * 60 * 1000; // 10 minutes

/**
 * True when an existing lead of the same email + type was created inside the
 * duplicate window — the caller answers with a friendly "already received"
 * success instead of storing another row.
 */
export function withinDuplicateWindow(createdAtIso: string, now: number = Date.now()): boolean {
  const created = new Date(createdAtIso).getTime();
  if (!Number.isFinite(created)) return false;
  return created > 0 && now - created < DUPLICATE_WINDOW_MS;
}

/**
 * In-memory sliding-window rate limiter keyed by ip_hash (single-container
 * memory, same caveat as the customer collect limiter). Max 5 leads/hour.
 */
const counters = new Map<string, number[]>();

export type LimiterDecision = { allowed: true } | { allowed: false; retryAfterSeconds: number };

export function consumeLeadAttempt(key: string, now: number = Date.now()): LimiterDecision {
  const recent = (counters.get(key) ?? []).filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
  if (recent.length >= RATE_LIMIT_MAX) {
    const oldest = Math.min(...recent);
    return { allowed: false, retryAfterSeconds: Math.max(1, Math.ceil((oldest + RATE_LIMIT_WINDOW_MS - now) / 1000)) };
  }
  counters.set(key, [...recent, now]);
  if (counters.size > 1000) {
    for (const [k, hits] of counters) {
      const alive = hits.filter((t) => now - t < RATE_LIMIT_WINDOW_MS);
      if (alive.length === 0) counters.delete(k);
      else counters.set(k, alive);
    }
  }
  return { allowed: true };
}

export function _resetLeadLimiter(): void {
  counters.clear();
}
