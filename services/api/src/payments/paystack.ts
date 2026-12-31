/**
 * Paystack adapter.
 *
 * - Split payments: `bearer_type: "all-proportional"` where supported —
 *   restaurants bear processing cost on their share; MunchMap bears it on
 *   its fees.
 * - The ACTUAL fee Paystack returns is recorded per transaction
 *   (payments.paystack_fee_cents). NEVER hardcode 2.9% + R1 for accounting.
 * - Mock mode: enabled when no secret key is configured (or PAYSTACK_MOCK=1),
 *   so the whole flow is testable without live keys. Documented gate for
 *   live sandbox/live keys lives in docs/payment-flow.md.
 * - Webhooks: HMAC-SHA512 over the raw body, timing-safe compare.
 */

import { createHmac, timingSafeEqual, randomBytes } from "node:crypto";

export interface PaystackConfig {
  secretKey: string;
  baseUrl: string;
  mock: boolean;
}

export interface InitializeTransactionInput {
  email: string;
  /** Integer cents. */
  amountCents: number;
  currency: "ZAR";
  reference: string;
  callbackUrl: string;
  /** Restaurant Paystack subaccount code, when a restaurant share exists. */
  subaccountCode?: string;
  /** bearer_type for split transactions (all-proportional). */
  bearerType: "all-proportional" | "account" | "subaccount" | "all";
  splits?: Array<{ subaccount: string; amount: number }>;
  metadata?: Record<string, unknown>;
}

export interface InitializeTransactionResult {
  authorizationUrl: string | null;
  accessCode: string | null;
  reference: string;
  mock: boolean;
}

export class PaystackError extends Error {
  constructor(
    public readonly status: number,
    public readonly body: unknown,
  ) {
    super(`Paystack returned ${status}`);
  }
}

export class PaystackClient {
  constructor(private readonly config: PaystackConfig) {}

  get isMock(): boolean {
    return this.config.mock;
  }

  async initializeTransaction(input: InitializeTransactionInput): Promise<InitializeTransactionResult> {
    if (this.config.mock) {
      return mockInitializeTransaction(input);
    }
    const body: Record<string, unknown> = {
      email: input.email,
      amount: input.amountCents,
      currency: input.currency,
      reference: input.reference,
      callback_url: input.callbackUrl,
      bearer: input.bearerType,
      metadata: input.metadata ?? {},
    };
    if (input.subaccountCode) body.subaccount = input.subaccountCode;
    if (input.splits?.length) {
      body.split = { type: "flat", bearer_type: input.bearerType, subaccounts: input.splits };
    }
    const res = await fetch(`${this.config.baseUrl}/transaction/initialize`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify(body),
    });
    const json = (await res.json()) as { status?: boolean; message?: string; data?: { authorization_url?: string; access_code?: string; reference?: string } };
    if (!res.ok || json.status === false) {
      throw new PaystackError(res.status, json);
    }
    return {
      authorizationUrl: json.data?.authorization_url ?? null,
      accessCode: json.data?.access_code ?? null,
      reference: json.data?.reference ?? input.reference,
      mock: false,
    };
  }

  async createRefund(input: { paystackReference: string; amountCents?: number; merchantNote?: string }): Promise<{ id: string; status: string; mock: boolean }> {
    if (this.config.mock) {
      return { id: `mock_rfnd_${randomBytes(6).toString("hex")}`, status: "pending", mock: true };
    }
    const res = await fetch(`${this.config.baseUrl}/refund`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        transaction: input.paystackReference,
        ...(input.amountCents ? { amount: input.amountCents } : {}),
        ...(input.merchantNote ? { merchant_note: input.merchantNote } : {}),
      }),
    });
    const json = (await res.json()) as { status?: boolean; data?: { id?: number | string; status?: string } };
    if (!res.ok || json.status === false) {
      throw new PaystackError(res.status, json);
    }
    return { id: String(json.data?.id ?? ""), status: String(json.data?.status ?? "pending"), mock: false };
  }

  /**
   * Token charge with a saved authorization (iteration-8 §2):
   * POST /transaction/charge_authorization — repeat payment without card
   * re-entry. Returns the charge status + the authorization for re-save.
   */
  async chargeAuthorization(input: {
    email: string;
    amountCents: number;
    currency: "ZAR";
    authorizationCode: string;
    reference: string;
    metadata?: Record<string, unknown>;
  }): Promise<{ status: string; reference: string; feesCents: number; authorization: { authorization_code?: string; reusable?: boolean; last4?: string; brand?: string; exp_month?: string; exp_year?: string; bin?: string } | null; mock: boolean }> {
    if (this.config.mock) {
      const declined = mockCharges.get(`declined:${input.authorizationCode}`)?.status === "declined";
      if (declined) {
        throw new PaystackError(400, { status: false, message: "card declined", code: "declined" });
      }
      const feesCents = Math.floor(input.amountCents * 0.029) + 100;
      mockCharges.set(input.reference, {
        reference: input.reference,
        amountCents: input.amountCents,
        feesCents,
        status: "success",
        createdAt: Date.now(),
      });
      return {
        status: "success",
        reference: input.reference,
        feesCents,
        authorization: {
          authorization_code: input.authorizationCode,
          reusable: true,
          last4: "4081",
          brand: "visa",
          exp_month: "12",
          exp_year: "2030",
          bin: "408408",
        },
        mock: true,
      };
    }
    const res = await fetch(`${this.config.baseUrl}/transaction/charge_authorization`, {
      method: "POST",
      headers: this.headers(),
      body: JSON.stringify({
        email: input.email,
        amount: input.amountCents,
        currency: input.currency,
        authorization_code: input.authorizationCode,
        reference: input.reference,
        metadata: input.metadata ?? {},
      }),
    });
    const json = (await res.json()) as {
      status?: boolean;
      data?: { status?: string; reference?: string; fees?: number; authorization?: Record<string, unknown> };
      message?: string;
    };
    if (!res.ok || json.status === false) {
      throw new PaystackError(res.status, json);
    }
    return {
      status: String(json.data?.status ?? "success"),
      reference: String(json.data?.reference ?? input.reference),
      feesCents: Number(json.data?.fees ?? 0),
      authorization: (json.data?.authorization ?? null) as never,
      mock: false,
    };
  }

  /**
   * Verifies a transaction and returns the ACTUAL fee Paystack charged
   * (data.fees) plus amount — used to record real fees for accounting.
   */
  async verifyTransaction(reference: string): Promise<{ amountCents: number; feesCents: number; status: string; mock: boolean }> {
    if (this.config.mock) {
      return mockVerifyTransaction(reference);
    }
    const res = await fetch(`${this.config.baseUrl}/transaction/verify/${encodeURIComponent(reference)}`, {
      headers: this.headers(),
    });
    const json = (await res.json()) as {
      status?: boolean;
      data?: { amount?: number; fees?: number; status?: string };
    };
    if (!res.ok || json.status === false) {
      throw new PaystackError(res.status, json);
    }
    return {
      amountCents: Number(json.data?.amount ?? 0),
      feesCents: Number(json.data?.fees ?? 0),
      status: String(json.data?.status ?? "unknown"),
      mock: false,
    };
  }

  headers(): Record<string, string> {
    return {
      Authorization: `Bearer ${this.config.secretKey}`,
      "Content-Type": "application/json",
    };
  }

  /** HMAC-SHA512 over the RAW body with the secret key (Paystack webhooks). */
  verifyWebhookSignature(rawBody: Buffer, signatureHeader: string): boolean {
    const expected = createHmac("sha512", this.config.secretKey).update(rawBody).digest("hex");
    const a = Buffer.from(signatureHeader);
    const b = Buffer.from(expected);
    if (a.length !== b.length) return false;
    return timingSafeEqual(a, b);
  }
}

// ---------------------------------------------------------------------------
// mock implementation (no live keys)
// ---------------------------------------------------------------------------

interface MockCharge {
  reference: string;
  amountCents: number;
  feesCents: number;
  status: "success" | "failed" | "declined";
  createdAt: number;
}

const mockCharges = new Map<string, MockCharge>();

/** Test helper. */
export function _resetMockCharges(): void {
  mockCharges.clear();
}

/** Test helper: marks an authorization as declined for charge_authorization. */
export function _setMockDecline(authorizationCode: string): void {
  mockCharges.set(`declined:${authorizationCode}`, {
    reference: `declined:${authorizationCode}`,
    amountCents: 0, feesCents: 0, status: "declined", createdAt: Date.now(),
  });
}

/**
 * Mock fee model FOR TESTS ONLY: a simple 2.9% + R1 approximation, rounded
 * down. The accounting rule is that the fee RECORDED must come from
 * verifyTransaction — in mock mode this is our deterministic stand-in, in
 * live mode it is the real value from Paystack.
 */
function mockFeeFor(amountCents: number): number {
  return Math.floor(amountCents * 0.029) + 100;
}

function mockInitializeTransaction(input: InitializeTransactionInput): InitializeTransactionResult {
  if (input.amountCents <= 0) {
    throw new PaystackError(400, { status: false, message: "amount must be positive" });
  }
  const feesCents = mockFeeFor(input.amountCents);
  mockCharges.set(input.reference, {
    reference: input.reference,
    amountCents: input.amountCents,
    feesCents,
    status: "success",
    createdAt: Date.now(),
  });
  return {
    authorizationUrl: `https://checkout.paystack.test/mock/${input.reference}`,
    accessCode: `mock_ac_${randomBytes(6).toString("hex")}`,
    reference: input.reference,
    mock: true,
  };
}

function mockVerifyTransaction(reference: string): { amountCents: number; feesCents: number; status: string; mock: boolean } {
  const charge = mockCharges.get(reference);
  if (!charge) {
    throw new PaystackError(404, { status: false, message: "transaction not found" });
  }
  return { amountCents: charge.amountCents, feesCents: charge.feesCents, status: charge.status, mock: true };
}

/**
 * Estimates the fee split BEFORE charging (for pre-flight display only).
 * Accounting always uses the recorded ACTUAL fee.
 */
export function estimateFeeSplit(
  chargeCents: number,
  subaccountAmountCents: number,
  mainAccountAmountCents: number,
  estimatedFeeCents: number,
): { restaurantBearerCents: number; munchmapBearerCents: number } {
  if (chargeCents <= 0) return { restaurantBearerCents: 0, munchmapBearerCents: 0 };
  const restaurantRaw = Math.floor((estimatedFeeCents * subaccountAmountCents) / chargeCents);
  const mainRaw = Math.floor((estimatedFeeCents * mainAccountAmountCents) / chargeCents);
  const remainder = estimatedFeeCents - restaurantRaw - mainRaw;
  const restaurantBearerCents =
    remainder > 0 && subaccountAmountCents > mainAccountAmountCents ? restaurantRaw + remainder : restaurantRaw;
  return {
    restaurantBearerCents,
    munchmapBearerCents: estimatedFeeCents - restaurantBearerCents,
  };
}
