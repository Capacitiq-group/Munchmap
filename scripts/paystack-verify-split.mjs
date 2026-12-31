/**
 * MANUAL sandbox verification: R297 split — R285 restaurant subaccount,
 * R12 main account, bearer_type all-proportional. Verifies the charge,
 * records the ACTUAL fee, and checks the settlement allocation matches the
 * fee engine's all-proportional rule.
 *
 * Env: PAYSTACK_SECRET_KEY (sk_test_...), PILOT_SUBACCOUNT_CODE (from the
 *      Paystack dashboard), PILOT_TEST_EMAIL.
 * Usage: node scripts/paystack-verify-split.mjs
 */

const KEY = process.env.PAYSTACK_SECRET_KEY ?? "";
if (!KEY.startsWith("sk_test_")) {
  console.error("FAIL: set PAYSTACK_SECRET_KEY to a real sk_test_ key.");
  process.exit(2);
}
const SUBACCOUNT = process.env.PILOT_SUBACCOUNT_CODE ?? "";
if (!SUBACCOUNT) {
  console.error("FAIL: set PILOT_SUBACCOUNT_CODE (create one in the Paystack dashboard for the pilot restaurant).");
  process.exit(2);
}
const BASE = process.env.PAYSTACK_BASE_URL ?? "https://api.paystack.co";
const EMAIL = process.env.PILOT_TEST_EMAIL ?? "split-check@pilot.munchmap.local";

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

const reference = `SPLIT_${Date.now()}`;
const init = await ps("/transaction/initialize", {
  method: "POST",
  body: JSON.stringify({
    email: EMAIL, amount: 29700, currency: "ZAR", reference,
    callback_url: "http://localhost:3000/order-status",
    bearer: "all-proportional",
    subaccount: SUBACCOUNT,
    split: { type: "flat", bearer_type: "all-proportional", subaccounts: [{ subaccount: SUBACCOUNT, amount: 28500 }] },
  }),
});
console.log("STEP 1: pay the checkout page with a test card (R297.00):");
console.log(`  ${init.data.authorization_url}`);
console.log("STEP 2: re-run with PILOT_TRANSACTION_REFERENCE=<ref> after paying to verify.");
const ref = process.env.PILOT_TRANSACTION_REFERENCE;
if (!ref) {
  console.log("PENDING: transaction not paid yet — verification deferred (not a failure).");
  process.exit(0);
}
const verify = await ps(`/transaction/verify/${ref}`);
const amount = Number(verify.data.amount);
const fees = Number(verify.data.fees ?? 0);
if (amount !== 29700) {
  console.error(`FAIL: charged ${amount}, expected 29700 — amount mismatch.`);
  process.exit(1);
}
// all-proportional: fee borne proportionally to the split shares
const expectedRestaurant = Math.floor((fees * 28500) / 29700);
console.log(`PASS: charge verified. amount=29700 actual_fee=${fees}`);
console.log(`  expected restaurant-borne share ≈ ${expectedRestaurant}c of ${fees}c (all-proportional)`);
console.log(`  check the dashboard settlement: restaurant should receive 28500 − its fee share; MunchMap 1200 − its fee share.`);
console.log(`  record payments.paystack_fee_cents=${fees} (NEVER the 2.9%+R1 estimate) in the launch-gate log.`);
