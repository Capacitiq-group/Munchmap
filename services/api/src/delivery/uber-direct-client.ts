/**
 * Uber Direct real client (iteration-4 §7) — behind UBER_CLIENT_ID /
 * UBER_CLIENT_SECRET / UBER_CUSTOMER_ID. Falls back to the mock provider
 * when unset. No live calls are made anywhere in this repo's tests; contract
 * tests run against a local mock HTTP server.
 */

import type { UberQuote, UberQuoteProvider, QuoteRequest } from "./uber-quotes.js";
import { MockUberQuoteProvider } from "./uber-quotes.js";

export interface UberDirectConfig {
  clientId: string;
  clientSecret: string;
  customerId: string;
  baseUrl: string; // default https://api.uber.com
}

export function uberDirectConfigFromEnv(): UberDirectConfig | null {
  const clientId = process.env.UBER_CLIENT_ID ?? "";
  const clientSecret = process.env.UBER_CLIENT_SECRET ?? "";
  const customerId = process.env.UBER_CUSTOMER_ID ?? "";
  if (!clientId || !clientSecret || !customerId) return null;
  return { clientId, clientSecret, customerId, baseUrl: process.env.UBER_BASE_URL ?? "https://api.uber.com" };
}

/** Real provider: OAuth2 client_credentials → delivery_quotes. */
export class UberDirectHttpClient implements UberQuoteProvider {
  readonly isLive = true;
  private token: string | null = null;
  private tokenExpiresAt = 0;

  constructor(
    private readonly config: UberDirectConfig,
    private readonly fetchImpl: typeof fetch = fetch,
  ) {}

  private async authenticate(): Promise<string> {
    if (this.token && Date.now() < this.tokenExpiresAt - 30_000) return this.token;
    const body = new URLSearchParams({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: "client_credentials",
      scope: "eats.deliveries",
    });
    const res = await this.fetchImpl(`${this.config.baseUrl}/oauth/v2/token`, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    if (!res.ok) {
      throw new Error(`uber oauth failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as { access_token: string; expires_in: number };
    this.token = json.access_token;
    this.tokenExpiresAt = Date.now() + json.expires_in * 1000;
    return this.token;
  }

  async quote(request: QuoteRequest): Promise<UberQuote> {
    const token = await this.authenticate();
    const res = await this.fetchImpl(
      `${this.config.baseUrl}/v1/customers/${this.config.customerId}/delivery_quotes`,
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify({
          pickup_address: request.pickupAddress,
          dropoff_address: request.dropoffAddress,
        }),
      },
    );
    if (!res.ok) {
      throw new Error(`uber quote failed: ${res.status} ${await res.text()}`);
    }
    const json = (await res.json()) as Record<string, unknown>;
    const data = (json.data ?? json) as {
      quote_id?: string;
      fee?: number;
      eta_minutes?: number;
      eta?: number;
      expires_at?: string;
    };
    const feeCents = Math.round(Number(data.fee ?? 0) * 100);
    return {
      quote_id: String(data.quote_id ?? ""),
      fee_cents: feeCents,
      eta_minutes: Number(data.eta_minutes ?? data.eta ?? 0),
      expires_at: String(data.expires_at ?? new Date(Date.now() + 15 * 60_000).toISOString()),
      deliverable: Boolean(data.quote_id) && feeCents > 0,
    };
  }
}

/** Factory: real client when configured, mock otherwise. */
export function createUberQuoteProvider(): UberQuoteProvider {
  const config = uberDirectConfigFromEnv();
  if (!config) return new MockUberQuoteProvider();
  return new UberDirectHttpClient(config);
}
