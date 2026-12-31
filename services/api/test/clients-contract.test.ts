/**
 * Real-client contract tests (iteration-4 §7) — no live network: each client
 * runs against a local HTTP server and verifies request shape + error
 * handling. Mock fallbacks verified too.
 */

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { PaystackClient } from "../src/payments/paystack.js";
import { sendEmail } from "../src/email/resend.js";
import { UberDirectHttpClient, uberDirectConfigFromEnv, createUberQuoteProvider } from "../src/delivery/uber-direct-client.js";

let server: Server;
let baseUrl = "";
let lastRequest: { method: string; url: string; headers: Record<string, string | undefined>; body: string } | null = null;
let respond: (req: { status: number; body: string; contentType?: string }) => void;

beforeAll(async () => {
  server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      lastRequest = {
        method: req.method ?? "",
        url: req.url ?? "",
        headers: { authorization: req.headers.authorization, "content-type": req.headers["content-type"] },
        body: Buffer.concat(chunks).toString("utf8"),
      };
      const r = { status: 200, body: "{}", contentType: "application/json" };
      respond(r);
      res.writeHead(r.status, { "Content-Type": r.contentType });
      res.end(r.body);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const addr = server.address();
  baseUrl = `http://127.0.0.1:${typeof addr === "object" ? addr!.port : 0}`;
});

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
});

describe("Paystack real client (contract)", () => {
  it("initializeTransaction sends the all-proportional split payload and parses the response", async () => {
    respond = (set) => {
      set.status = 200;
      set.body = JSON.stringify({ status: true, data: { authorization_url: "https://pay.test/a", access_code: "ac_1", reference: "PM_1" } });
    };
    const client = new PaystackClient({ secretKey: "sk_test_contract", baseUrl, mock: false });
    const result = await client.initializeTransaction({
      email: "b@t.co.za", amountCents: 29700, currency: "ZAR", reference: "PM_1",
      callbackUrl: "http://app/order", bearerType: "all-proportional",
      subaccountCode: "ACCT_1", splits: [{ subaccount: "ACCT_1", amount: 28500 }],
    });
    expect(result.authorizationUrl).toBe("https://pay.test/a");
    const req = lastRequest!;
    expect(req.url).toBe("/transaction/initialize");
    expect(req.headers.authorization).toBe("Bearer sk_test_contract");
    const body = JSON.parse(req.body);
    expect(body.bearer).toBe("all-proportional");
    expect(body.subaccount).toBe("ACCT_1");
    expect(body.split).toEqual({ type: "flat", bearer_type: "all-proportional", subaccounts: [{ subaccount: "ACCT_1", amount: 28500 }] });
    expect(body.amount).toBe(29700);
  });

  it("verifyTransaction parses fees; refund posts amount; errors throw PaystackError", async () => {
    respond = (set) => {
      set.status = 200;
      set.body = JSON.stringify({ status: true, data: { amount: 29700, fees: 1105, status: "success" } });
    };
    const client = new PaystackClient({ secretKey: "sk_test_contract", baseUrl, mock: false });
    const verify = await client.verifyTransaction("PM_1");
    expect(verify.feesCents).toBe(1105);
    expect(verify.amountCents).toBe(29700);

    respond = (set) => {
      set.status = 200;
      set.body = JSON.stringify({ status: true, data: { id: 99, status: "pending" } });
    };
    const refund = await client.createRefund({ paystackReference: "PM_1", amountCents: 5500, merchantNote: "test" });
    expect(refund.id).toBe("99");
    const req = lastRequest!;
    expect(req.url).toBe("/refund");
    expect(JSON.parse(req.body)).toEqual({ transaction: "PM_1", amount: 5500, merchant_note: "test" });

    respond = (set) => {
      set.status = 400;
      set.body = JSON.stringify({ status: false, message: "bad" });
    };
    await expect(client.verifyTransaction("PM_X")).rejects.toMatchObject({ status: 400 });
  });
});

describe("Resend real client (contract)", () => {
  it("sends verification-shaped email with from/reply-to; falls back when unconfigured", async () => {
    respond = (set) => {
      set.status = 200;
      set.body = JSON.stringify({ id: "email_1" });
    };
    const result = await sendEmail(
      { apiKey: "re_test", fromEmail: "no-reply@t.co.za", fromName: "MunchMap", baseUrl },
      { to: "c@t.co.za", subject: "Confirm your email address", html: "<p>hi</p>", text: "hi", replyTo: "support@t.co.za" },
    );
    expect(result).toMatchObject({ ok: true, id: "email_1" });
    const req = lastRequest!;
    expect(req.url).toBe("/emails");
    expect(req.headers.authorization).toBe("Bearer re_test");
    const body = JSON.parse(req.body);
    expect(body.from).toBe("MunchMap <no-reply@t.co.za>");
    expect(body.to).toEqual(["c@t.co.za"]);
    expect(body.reply_to).toBe("support@t.co.za");

    // not configured → no network, honest reason
    const unconfigured = await sendEmail({ apiKey: "", fromEmail: "", fromName: "" }, { to: "x", subject: "s", html: "h" });
    expect(unconfigured).toMatchObject({ ok: false, reason: "not_configured" });

    // provider rejection → rejected, never throws
    respond = (set) => {
      set.status = 422;
      set.body = JSON.stringify({ message: "invalid" });
    };
    const rejected = await sendEmail({ apiKey: "re_test", fromEmail: "f@t", fromName: "M", baseUrl }, { to: "x", subject: "s", html: "h" });
    expect(rejected).toMatchObject({ ok: false, reason: "rejected" });
  });
});

describe("Uber Direct real client (contract)", () => {
  it("authenticates then quotes; parses fee to cents; delivers the quote shape", async () => {
    // first call: oauth token; second: quote
    const responses: Array<{ status: number; body: string }> = [
      { status: 200, body: JSON.stringify({ access_token: "ubertok", expires_in: 3600 }) },
      { status: 200, body: JSON.stringify({ data: { quote_id: "Q1", fee: 12, eta_minutes: 35, expires_at: "2026-12-31T23:00:00Z" } }) },
    ];
    let call = 0;
    respond = (set) => {
      const r = responses[Math.min(call, responses.length - 1)]!;
      call += 1;
      set.status = r.status;
      set.body = r.body;
    };
    const client = new UberDirectHttpClient({ clientId: "cid", clientSecret: "cs", customerId: "cust", baseUrl });
    const quote = await client.quote({ pickupAddress: "A", dropoffAddress: "B" });
    expect(quote).toEqual({
      quote_id: "Q1",
      fee_cents: 1200,
      eta_minutes: 35,
      expires_at: "2026-12-31T23:00:00Z",
      deliverable: true,
    });
    expect(lastRequest!.url).toContain("/v1/customers/cust/delivery_quotes");
    expect(lastRequest!.headers.authorization).toBe("Bearer ubertok");

    // error path
    respond = (set) => {
      set.status = 500;
      set.body = "boom";
    };
    call = 99; // reuse token branch (cached) → quote request fails
    await expect(client.quote({ pickupAddress: "A", dropoffAddress: "B" })).rejects.toThrow(/quote failed/);
  });

  it("falls back to the mock provider when env vars are unset; factory honours config", () => {
    const had = { id: process.env.UBER_CLIENT_ID, sec: process.env.UBER_CLIENT_SECRET, cust: process.env.UBER_CUSTOMER_ID };
    delete process.env.UBER_CLIENT_ID;
    delete process.env.UBER_CLIENT_SECRET;
    delete process.env.UBER_CUSTOMER_ID;
    expect(uberDirectConfigFromEnv()).toBeNull();
    const provider = createUberQuoteProvider();
    expect(provider.isLive).toBe(false);
    if (had.id) process.env.UBER_CLIENT_ID = had.id;
    if (had.sec) process.env.UBER_CLIENT_SECRET = had.sec;
    if (had.cust) process.env.UBER_CUSTOMER_ID = had.cust;
  });
});
