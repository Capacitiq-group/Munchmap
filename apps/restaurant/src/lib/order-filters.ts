/**
 * Order search & filter payload builder (iteration 6). Pure functions —
 * unit-tested in src/lib/__tests__/order-filters.test.ts.
 *
 * The server function applies these filters to the PocketBase query; the
 * builder normalises + validates the raw UI state and drops anything invalid
 * so a malformed filter can never become a broken query string.
 */

export const ORDER_CHANNELS = [
  "MARKETPLACE_DELIVERY",
  "MARKETPLACE_COLLECTION",
  "QR_TABLE",
  "DINE_IN",
  "COUNTER",
  "WAITER",
  "CATERING",
] as const;

export const ORDER_CHANNEL_LABELS: Record<(typeof ORDER_CHANNELS)[number], string> = {
  MARKETPLACE_DELIVERY: "Marketplace delivery",
  MARKETPLACE_COLLECTION: "Marketplace collection",
  QR_TABLE: "QR table",
  DINE_IN: "Dine-in",
  COUNTER: "Counter",
  WAITER: "Waiter",
  CATERING: "Catering",
};

/** Status vocabulary from the order lifecycle (order-flow.ts transitions). */
export const ORDER_STATUSES = [
  "submitted",
  "confirmed",
  "preparing",
  "ready_for_delivery",
  "out_for_delivery",
  "ready_for_collection",
  "awaiting_payment_at_till",
  "paid_at_till",
  "collected",
  "completed",
  "cancelled",
] as const;

export interface OrderFilterInput {
  query?: string;
  from?: string;
  to?: string;
  status?: string;
  channel?: string;
}

export interface OrderFilters {
  query: string;
  from: string;
  to: string;
  status: string;
  channel: string;
}

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_QUERY_LENGTH = 40;

/** PocketBase filter strings are quoted — strip the characters that could break out. */
function sanitiseFragment(value: string): string {
  return value.replace(/["\\]/g, "").trim();
}

export type OrderFilterBuild =
  | { ok: true; filters: OrderFilters }
  | { ok: false; error: string };

/**
 * Normalises the filter UI state into the payload sent to the server:
 *  - `query` → order-reference substring (trimmed, quotes/backslashes stripped);
 *  - `from`/`to` → YYYY-MM-DD dates, `to` never before `from`;
 *  - `status`/`channel` → must be in the fixed vocabularies.
 * Blank strings mean "no filter" for that facet.
 */
export function buildOrderFilters(input: OrderFilterInput): OrderFilterBuild {
  const query = sanitiseFragment(String(input.query ?? "")).slice(0, MAX_QUERY_LENGTH);

  const from = String(input.from ?? "").trim();
  if (from && !DATE_RE.test(from)) {
    return { ok: false, error: "The from date must be YYYY-MM-DD." };
  }
  const to = String(input.to ?? "").trim();
  if (to && !DATE_RE.test(to)) {
    return { ok: false, error: "The to date must be YYYY-MM-DD." };
  }
  if (from && to && to < from) {
    return { ok: false, error: "The to date can't be before the from date." };
  }

  const status = String(input.status ?? "").trim();
  if (status && !(ORDER_STATUSES as readonly string[]).includes(status)) {
    return { ok: false, error: "Unknown order status." };
  }
  const channel = String(input.channel ?? "").trim();
  if (channel && !(ORDER_CHANNELS as readonly string[]).includes(channel)) {
    return { ok: false, error: "Unknown order channel." };
  }

  return {
    ok: true,
    filters: {
      query,
      from,
      to,
      status: (ORDER_STATUSES as readonly string[]).includes(status as never) ? status : "",
      channel: (ORDER_CHANNELS as readonly string[]).includes(channel as never) ? channel : "",
    },
  };
}

/** True when at least one facet is set (drives the "clear filters" button). */
export function hasActiveFilters(filters: OrderFilters): boolean {
  return Boolean(filters.query || filters.from || filters.to || filters.status || filters.channel);
}

/** "3 orders match" / "1 order matches" / "No orders match" — the results count line. */
export function describeFilterResults(count: number): string {
  if (count <= 0) return "No orders match these filters.";
  if (count === 1) return "1 order matches.";
  return `${count} orders match.`;
}
