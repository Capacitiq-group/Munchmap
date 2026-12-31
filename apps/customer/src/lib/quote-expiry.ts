/**
 * Client-side quote expiry check for the checkout re-quote rule (iteration 3
 * §5): if the Uber quote's expires_at passed before the customer taps
 * "Place order", re-quote first. The server ALSO validates the quote
 * (validateQuoteForCheckout in @munchmap/api) — this mirror only decides
 * whether the client should fetch a fresh quote, so the client bundle does
 * not need the @munchmap/api barrel (which is server-only: node:crypto).
 */
export interface ExpiringQuote {
  expires_at: string;
}

/** True when the quote is missing, unparsable, or its expiry has passed. */
export function quoteExpired(quote: ExpiringQuote | null | undefined, now: number = Date.now()): boolean {
  if (!quote) return true;
  const expires = new Date(quote.expires_at).getTime();
  return !Number.isFinite(expires) || expires <= now;
}

/** Minutes left before expiry (0 when already expired/unparsable). */
export function quoteMinutesLeft(quote: ExpiringQuote | null | undefined, now: number = Date.now()): number {
  if (!quote) return 0;
  const expires = new Date(quote.expires_at).getTime();
  if (!Number.isFinite(expires)) return 0;
  return Math.max(0, Math.floor((expires - now) / 60000));
}
