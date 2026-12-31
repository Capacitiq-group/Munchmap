/**
 * Boot-time env validation (iteration-8 §9). Run BEFORE starting services;
 * exits non-zero with a clear message when required vars are missing.
 * Profile via PILOT_PROFILE: free (default) needs no payment keys.
 */
const profile = process.env.PILOT_PROFILE ?? "free";
const REQUIRED = {
  core: ["POCKETBASE_URL", "SESSION_SECRET", "MFA_ENCRYPTION_KEY", "HMAC_FINGERPRINT_KEY"],
  paid: ["PAYSTACK_SECRET_KEY"],
  email: [], // optional: RESEND_API_KEY (skips gracefully)
  delivery: [], // optional: UBER_CLIENT_ID / SECRET / CUSTOMER_ID
};
const missing = [];
for (const group of REQUIRED.core) {
  if (!process.env[group]) missing.push(`${group} (core)`);
}
if (profile === "paid") {
  for (const group of REQUIRED.paid) missing.push = missing; // computed below
}
if (profile === "paid" && !process.env.PAYSTACK_SECRET_KEY) missing.push("PAYSTACK_SECRET_KEY (paid profile)");
if (process.env.SESSION_SECRET && process.env.SESSION_SECRET.length < 32) missing.push("SESSION_SECRET (must be >=32 chars)");
if (process.env.MFA_ENCRYPTION_KEY && process.env.MFA_ENCRYPTION_KEY.length < 32) missing.push("MFA_ENCRYPTION_KEY (must be >=32 chars)");
if (missing.length) {
  console.error("ENV VALIDATION FAILED — missing/invalid:\n - " + missing.join("\n - "));
  process.exit(1);
}
console.log(`env OK (profile: ${profile})`);
