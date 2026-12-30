import { createHmac } from "node:crypto";
import { describe, expect, it, beforeEach } from "vitest";

import {
  PaystackClient,
  PaystackError,
  estimateFeeSplit,
  _resetMockCharges,
} from "../src/payments/paystack.js";

const SECRET = "sk_test_webhook_signature_key";

describe("paystack mock adapter (no live keys)", () => {
  beforeEach(() => _resetMockCharges());

  it("initializes a transaction and verifies it, returning the actual fee", async () => {
    const client = new PaystackClient({ secretKey: "sk_test_mock", baseUrl: "https://api.paystack.test", mock: true });
    const init = await client.initializeTransaction({
      email: "buyer@example.com",
      amountCents: 29700,
      currency: "ZAR",
      reference: "MM-TEST0001",
      callbackUrl: "https://app.test/order-status",
      bearerType: "all-proportional",
      splits: [{ subaccount: "ACCT_rest", amount: 28500 }],
    });
    expect(init.mock).toBe(true);
    expect(init.authorizationUrl).toContain("MM-TEST0001");

    const verify = await client.verifyTransaction("MM-TEST0001");
    expect(verify.status).toBe("success");
    expect(verify.amountCents).toBe(29700);
    expect(verify.feesCents).toBeGreaterThan(0);
    expect(Number.isInteger(verify.feesCents)).toBe(true);
  });

  it("rejects non-positive amounts", async () => {
    const client = new PaystackClient({ secretKey: "sk_test_mock", baseUrl: "", mock: true });
    await expect(
      client.initializeTransaction({
        email: "x@y.z",
        amountCents: 0,
        currency: "ZAR",
        reference: "MM-ZERO",
        callbackUrl: "https://app.test",
        bearerType: "all-proportional",
      }),
    ).rejects.toBeInstanceOf(PaystackError);
  });

  it("refunds create pending refunds in mock mode", async () => {
    const client = new PaystackClient({ secretKey: "sk_test_mock", baseUrl: "", mock: true });
    const refund = await client.createRefund({ paystackReference: "MM-TEST0001" });
    expect(refund.status).toBe("pending");
    expect(refund.id).toMatch(/^mock_rfnd_/);
  });
});

describe("webhook signature (HMAC-SHA512, timing-safe)", () => {
  const client = new PaystackClient({ secretKey: SECRET, baseUrl: "", mock: true });

  it("accepts a correctly signed body", () => {
    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: "MM-1" } }));
    const signature = createHmac("sha512", SECRET).update(raw).digest("hex");
    expect(client.verifyWebhookSignature(raw, signature)).toBe(true);
  });

  it("rejects a forged or wrong-length signature", () => {
    const raw = Buffer.from(JSON.stringify({ event: "charge.success" }));
    expect(client.verifyWebhookSignature(raw, "deadbeef")).toBe(false);
    expect(client.verifyWebhookSignature(raw, "")).toBe(false);
  });

  it("rejects a signature computed with a different key", () => {
    const raw = Buffer.from("payload");
    const wrong = createHmac("sha512", "other-key").update(raw).digest("hex");
    expect(client.verifyWebhookSignature(raw, wrong)).toBe(false);
  });
});

describe("fee split estimation (pre-flight only)", () => {
  it("splits proportionally with the remainder to the larger share", () => {
    const split = estimateFeeSplit(29700, 28500, 1200, 890);
    expect(split.restaurantBearerCents).toBe(855);
    expect(split.munchmapBearerCents).toBe(35);
  });

  it("restaurant bears everything when MunchMap share is zero (in-restaurant)", () => {
    const split = estimateFeeSplit(28500, 28500, 0, 855);
    expect(split.restaurantBearerCents).toBe(855);
    expect(split.munchmapBearerCents).toBe(0);
  });
});
