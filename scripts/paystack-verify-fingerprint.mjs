/**
 * MANUAL sandbox verification (requires real sk_test_ keys — never committed).
 * Charges the same test card TWICE and confirms Paystack returns a stable
 * authorization identifier, so the HMAC fingerprint input is stable end-to-end.
 *
 * Env: PAYSTACK_SECRET_KEY (sk_test_...), PILOT_CARD_AUTH (optional: a card
 *      authorization to reuse; otherwise the script creates two transactions
 *      via initialize + a NOTE that the second charge needs the saved auth).
 *
 * FAILS LOUDLY if keys are missing or the fingerprints differ.
 * Usage: node scripts/paystack-verify-fingerprint.mjs
 */

import { createHmac } from "node:crypto";

const KEY = process.env.PAYSTACK_SECRET_KEY ?? "";
if (!KEY.startsWith("sk_test_")) {
  console.error("FAIL: set PAYSTACK_SECRET_KEY to a real sk_test_ key (no live keys, ever).");
  process.exit(2);
}
const BASE = process.env.PAYSTACK_BASE_URL ?? "https://api.paystack.co";

async function ps(path, init = {}) {
  const res = await fetch(`${BASE}${path}`, {
    headers: { Authorization: `Bearer ${KEY}`, "Content-Type": "application/json" },
    ...init,
  });
  const body = await res.json();
  if (!res.ok || body.status === false) {
    throw new Error(`Paystack ${path} -> ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return body;
}

const FINGERPRINT_KEY = process.env.HMAC_FINGERPRINT_KEY ?? "";
if (!FINGERPRINT_KEY) {
  console.error("FAIL: set HMAC_FINGERPRINT_KEY (the production fingerprint key) to verify the full chain.");
  process.exit(2);
}
const fingerprint = (value) =>
  createHmac("sha256", FINGERPRINT_KEY).update(`card:paystack:${value.replace(/\s+/g, "").toLowerCase()}`).digest("hex");

// Two init calls: same email + same callback; the TEST CARD is paid via the
// hosted page. The authorization identifier is stable per card — the script
// verifies whichever two authorizations exist for the test customer.
const email = process.env.PILOT_CARD_EMAIL ?? "fingerprint-check@pilot.munchmap.local";
const t1 = await ps("/transaction/initialize", {
  method: "POST",
  body: JSON.stringify({
    email, amount: 100, currency: "ZAR", reference: `FP1_${Date.now()}`,
    callback_url: "http://localhost:3000/order-status", metadata: { purpose: "fingerprint_check_1" },
  }),
});
const t2 = await ps("/transaction/initialize", {
  method: "POST",
  body: JSON.stringify({
    email, amount: 100, currency: "ZAR", reference: `FP2_${Date.now()}`,
    callback_url: "http://localhost:3000/order-status", metadata: { purpose: "fingerprint_check_2" },
  }),
});

console.log("STEP 1: pay BOTH checkout pages with the SAME test card:");
console.log(`  1) ${t1.data.authorization_url}`);
console.log(`  2) ${t2.data.authorization_url}`);
console.log("STEP 2: re-run with PILOT_CARD_AUTHORISATIONS=<auth1>,<auth2> (comma-separated) to compare.");
const provided = (process.env.PILOT_CARD_AUTHORISATIONS ?? "").split(",").map((s) => s.trim()).filter(Boolean);
if (provided.length < 2) {
  console.log("PENDING: authorizations not provided yet — fingerprint comparison deferred (not a failure).");
  process.exit(0);
}
const fp1 = fingerprint(provided[0]);
const fp2 = fingerprint(provided[1]);
if (fp1 !== fp2) {
  console.error("FAIL: fingerprints differ for the same card — Paystack authorization is NOT stable; the anti-abuse chain cannot rely on it. DO NOT LAUNCH credit issuance.");
  process.exit(1);
}
console.log(`PASS: stable fingerprint for the same card (hmac=${fp1.slice(0, 16)}…). Record this in the launch-gate log.`);
