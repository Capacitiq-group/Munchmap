/**
 * Uber Direct quote adapter.
 *
 * LOCKED RULES (iteration 2):
 * - The adapter must REFUSE to quote delivery without a live Uber quote.
 *   The old flat-configured-fee path for Uber Direct is REMOVED: marketplace
 *   Uber delivery amounts come only from a quote.
 *   (Restaurant-courier delivery keeps the restaurant's own listed price —
 *   that is the restaurant's own charge, not Uber.)
 * - Quote shape: { quote_id, fee_cents, eta_minutes, expires_at, deliverable }.
 * - Quotes are stored on order checkout (orders.delivery_quote_id) and on the
 *   delivery job. If expires_at passed before delivery creation, re-quote.
 * - Not-deliverable → order creation refuses with `delivery_unavailable`
 *   (the UI offers collection). Quoting is debounced client-side (no
 *   per-keystroke calls) — enforced at the app layer, noted here.
 * - Other Uber fees (wait time, cancellation, return trip) are recorded as
 *   separate fields on delivery_jobs — they are MunchMap costs, never
 *   deducted from restaurant settlement.
 * - No live Uber calls in this iteration: the mock provider returns
 *   deliverable=false unless a quote was explicitly injected by the test.
 */

export interface UberQuote {
  quote_id: string;
  fee_cents: number;
  eta_minutes: number;
  expires_at: string;
  deliverable: boolean;
}

export interface QuoteRequest {
  pickupAddress: string;
  dropoffAddress: string;
}

export interface UberQuoteProvider {
  /** Returns a live quote, or a deliverable:false result when Uber cannot serve the route. */
  quote(request: QuoteRequest): Promise<UberQuote>;
  /** True when configured for live calls (never in tests/mock). */
  readonly isLive: boolean;
}

export class QuoteError extends Error {
  constructor(
    public readonly code: "no_live_quote" | "quote_expired" | "not_deliverable" | "invalid_quote",
    message?: string,
  ) {
    super(message ?? code);
  }
}

/**
 * Mock provider for tests/mock mode. It holds NO quote by default — calling
 * quote() throws no_live_quote, which is the locked refuse-without-quote
 * behaviour. Tests inject a quote to simulate a live Uber response.
 */
export class MockUberQuoteProvider implements UberQuoteProvider {
  readonly isLive = false;
  private injected: UberQuote | null = null;
  private quoteCalls = 0;

  injectQuote(quote: UberQuote | null): void {
    this.injected = quote;
  }

  get callCount(): number {
    return this.quoteCalls;
  }

  async quote(_request: QuoteRequest): Promise<UberQuote> {
    this.quoteCalls += 1;
    if (!this.injected) {
      // The locked behaviour: no live quote, no delivery pricing.
      throw new QuoteError("no_live_quote", "no live Uber quote available (mock has none injected)");
    }
    return this.injected;
  }
}

/**
 * Validates a quote at checkout: known shape, deliverable, not expired,
 * positive fee. Throws QuoteError with a stable code otherwise.
 */
export function validateQuoteForCheckout(quote: UberQuote, now: number = Date.now()): UberQuote {
  if (!quote || typeof quote !== "object") {
    throw new QuoteError("invalid_quote", "a live Uber quote is required for Uber Direct delivery");
  }
  if (!quote.deliverable) {
    throw new QuoteError("not_deliverable", "Uber cannot deliver this route; offer collection");
  }
  if (!quote.quote_id || typeof quote.quote_id !== "string") {
    throw new QuoteError("invalid_quote", "quote is missing quote_id");
  }
  if (!Number.isInteger(quote.fee_cents) || quote.fee_cents < 0) {
    throw new QuoteError("invalid_quote", "quote fee_cents must be a non-negative integer");
  }
  const expires = new Date(quote.expires_at).getTime();
  if (!Number.isFinite(expires) || expires <= now) {
    throw new QuoteError("quote_expired", "quote expired; re-quote before checkout");
  }
  return quote;
}

/** Whether a quote still needs re-quoting before creating the delivery job. */
export function quoteNeedsRefresh(quote: UberQuote, now: number = Date.now()): boolean {
  const expires = new Date(quote.expires_at).getTime();
  return !Number.isFinite(expires) || expires <= now;
}
