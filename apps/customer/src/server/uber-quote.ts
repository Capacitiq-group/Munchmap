/**
 * Uber Direct delivery quotes (iteration 3 §5).
 *
 * DEV/MOCK provider: MockUberQuoteProvider from @munchmap/api, injected with
 * a realistic deterministic quote keyed by restaurant + delivery address
 * hash. The LOCKED rule stands — marketplace Uber delivery amounts come only
 * from a quote; the flat configured-fee path is gone. When a LIVE provider
 * is configured (UBER_DELIVERY_LIVE=1) and none is wired up yet, the
 * provider refuses with no_live_quote and the UI offers collection.
 *
 * Quoting is debounced client-side (a button + address blur, never
 * per-keystroke). The quote is validated again at checkout by
 * createOrder (validateQuoteForCheckout).
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { createHash } from "node:crypto";
import { MockUberQuoteProvider, QuoteError, PASS_THROUGH_DISCLOSURE_TEXT } from "@munchmap/api";
import type { UberQuote } from "@munchmap/api";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, getSuperuserClient } from "@munchmap/types";

const inputSchema = z.object({
  restaurantId: z.string().min(1).max(30),
  addressLine1: z.string().min(1).max(200),
  city: z.string().min(1).max(120),
});

export interface UberQuoteOutcome {
  ok: boolean;
  code?: string;
  message?: string;
  quote?: UberQuote;
  /** Separate checkout line disclosure for the delivery pass-through. */
  passThroughDisclosureText: string;
  passThroughLineLabel: string;
}

export const PASS_THROUGH_LINE_LABEL = "Payment processing fee (delivery)";

/** Deterministic quote id keyed by restaurant + address. */
function routeHash(restaurantId: string, addressLine1: string, city: string): string {
  return createHash("sha256").update(`${restaurantId}|${addressLine1.trim().toLowerCase()}|${city.trim().toLowerCase()}`).digest("hex");
}

export const fetchUberQuoteFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<UberQuoteOutcome> => {
    const base = {
      passThroughDisclosureText: PASS_THROUGH_DISCLOSURE_TEXT,
      passThroughLineLabel: PASS_THROUGH_LINE_LABEL,
    };
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);
    const restaurant = await pb
      .collection(PB_COLLECTIONS.restaurants)
      .getOne(data.restaurantId, { requestKey: null })
      .catch(() => null);
    if (!restaurant || restaurant.status !== "active") {
      return { ok: false, code: "restaurant_not_found", message: "Restaurant is not live.", ...base };
    }
    if (!restaurant.delivery_enabled || String(restaurant.delivery_mode ?? "") === "") {
      return {
        ok: false,
        code: "delivery_disabled",
        message: "This restaurant does not offer delivery right now — try collection.",
        ...base,
      };
    }

    const provider = new MockUberQuoteProvider();
    const liveMode = process.env.UBER_DELIVERY_LIVE === "1";
    if (!liveMode) {
      // Realistic injected dev quote: deterministic per restaurant+address.
      const hash = routeHash(data.restaurantId, data.addressLine1, data.city);
      const expiresAt = new Date(Date.now() + 15 * 60 * 1000).toISOString();
      provider.injectQuote({
        quote_id: `mock_uber_${hash.slice(0, 16)}`,
        fee_cents: 1200,
        eta_minutes: 35,
        expires_at: expiresAt,
        deliverable: true,
      });
    }
    // liveMode leaves the provider un-injected: the locked refuse-without-
    // quote behaviour until a live Uber client is wired up.

    try {
      const quote = await provider.quote({
        pickupAddress: String(restaurant.name ?? "restaurant"),
        dropoffAddress: `${data.addressLine1}, ${data.city}`,
      });
      return { ok: true, quote, ...base };
    } catch (err) {
      const code = err instanceof QuoteError ? err.code : "quote_unavailable";
      const message =
        code === "not_deliverable" || code === "no_live_quote"
          ? "Delivery unavailable — try collection."
          : "Could not get a delivery quote — try again shortly or use collection.";
      return { ok: false, code, message, ...base };
    }
  });
