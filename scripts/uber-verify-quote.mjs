/**
 * MANUAL sandbox verification: one live Uber Direct quote. Prints
 * quote_id/fee/eta/expires_at/deliverable. Requires real sandbox credentials.
 *
 * Env: UBER_CLIENT_ID, UBER_CLIENT_SECRET, UBER_CUSTOMER_ID,
 *      PILOT_PICKUP_ADDRESS, PILOT_DROPOFF_ADDRESS.
 * Usage: node scripts/uber-verify-quote.mjs
 */

const { UBER_CLIENT_ID: CID, UBER_CLIENT_SECRET: CS, UBER_CUSTOMER_ID: CUST } = process.env;
const PICKUP = process.env.PILOT_PICKUP_ADDRESS ?? "";
const DROPOFF = process.env.PILOT_DROPOFF_ADDRESS ?? "";
if (!CID || !CS || !CUST) {
  console.error("FAIL: set UBER_CLIENT_ID, UBER_CLIENT_SECRET, UBER_CUSTOMER_ID (sandbox).");
  process.exit(2);
}
if (!PICKUP || !DROPOFF) {
  console.error("FAIL: set PILOT_PICKUP_ADDRESS and PILOT_DROPOFF_ADDRESS.");
  process.exit(2);
}
const BASE = process.env.UBER_BASE_URL ?? "https://api.uber.com";

const tokenRes = await fetch(`${BASE}/oauth/v2/token`, {
  method: "POST",
  headers: { "Content-Type": "application/x-www-form-urlencoded" },
  body: new URLSearchParams({ client_id: CID, client_secret: CS, grant_type: "client_credentials", scope: "eats.deliveries" }),
});
if (!tokenRes.ok) {
  console.error(`FAIL: oauth ${tokenRes.status}: ${await tokenRes.text()}`);
  process.exit(1);
}
const { access_token } = await tokenRes.json();
const q = await fetch(`${BASE}/v1/customers/${CUST}/delivery_quotes`, {
  method: "POST",
  headers: { Authorization: `Bearer ${access_token}`, "Content-Type": "application/json" },
  body: JSON.stringify({ pickup_address: PICKUP, dropoff_address: DROPOFF }),
});
if (!q.ok) {
  console.error(`FAIL: quote ${q.status}: ${await q.text()}`);
  process.exit(1);
}
const data = (await q.json()).data ?? {};
console.log("PASS: live quote received:");
console.log(JSON.stringify({
  quote_id: data.quote_id,
  fee_cents: Math.round(Number(data.fee ?? 0) * 100),
  eta_minutes: data.eta_minutes ?? data.eta,
  expires_at: data.expires_at,
  deliverable: Boolean(data.quote_id),
}, null, 2));
console.log("Record the fee/eta in the launch-gate log. Delivery stays disabled in production until the user approves.");
