/**
 * MANUAL sandbox verification: a tampered webhook amount must be REJECTED
 * (payment stays failed / order unpaid). Uses the real webhook secret to
 * build a correctly-signed payload with a WRONG amount — proving the
 * amount-check-before-write rule, independent of signature validity.
 *
 * Env: PILOT_WEBHOOK_URL (the deployed webhook endpoint), PAYSTACK_WEBHOOK_SECRET,
 *      PILOT_WEBHOOK_REFERENCE (a real payment reference from a paid order).
 * Usage: node scripts/paystack-verify-webhook.mjs
 */

import { createHmac } from "node:crypto";

const URL = process.env.PILOT_WEBHOOK_URL ?? "";
const SECRET = process.env.PAYSTACK_WEBHOOK_SECRET ?? "";
const REF = process.env.PILOT_WEBHOOK_REFERENCE ?? "";
if (!URL || !SECRET) {
  console.error("FAIL: set PILOT_WEBHOOK_URL and PAYSTACK_WEBHOOK_SECRET.");
  process.exit(2);
}
if (!REF) {
  console.error("FAIL: set PILOT_WEBHOOK_REFERENCE (a reference created via initialize; the order behind it must be unpaid).");
  process.exit(2);
}

// Correctly signed, WRONG amount — the signature is valid, the amount lies.
const payload = JSON.stringify({ event: "charge.success", data: { reference: REF, amount: 999999 } });
const signature = createHmac("sha512", SECRET).update(payload).digest("hex");
const res = await fetch(URL, {
  method: "POST",
  headers: { "Content-Type": "application/json", "x-paystack-signature": signature },
  body: payload,
});
console.log(`webhook responded ${res.status}`);
if (res.status >= 400) {
  console.error("FAIL: a signed webhook should be ACCEPTED at the transport layer (the amount check marks the payment failed, it does not reject the request).");
  process.exit(1);
}
console.log("STEP 2: check the order/payments in PocketBase:");
console.log("  payments.status must be 'failed' (amount mismatch) and orders.payment_status must remain 'unpaid'.");
console.log("PASS condition: payments row failed + order unpaid. Any paid flip = CRITICAL bug, do not launch.");
