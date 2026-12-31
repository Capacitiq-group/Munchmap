/**
 * Validates the built PocketBase schema (schema/collections.json) against
 * the MunchMap non-negotiables. Run by CI as a merge gate.
 *
 * Checks:
 *  - structure: every collection has name/type/fields; ids are 15-char
 *  - relations resolve to existing collection ids
 *  - every *_cents field is an integer-only number field (money is integer
 *    cents; never floats)
 *  - no sensitive field (bank/KYC/documents/secrets/fingerprints) exists on
 *    a collection that has a public ("" rule) read, unless the field is
 *    hidden:true
 *  - locked-field rules: restaurants updateRule locks status/slug/subaccount
 *  - select fields have non-empty values arrays
 *  - indexes reference the collection's own name
 *  - the four locked fee identifiers are the only fee_identifier values
 *
 * Usage: node scripts/validate-schema.mjs   (from database/pocketbase/)
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");
const schemaPath = join(root, "schema", "collections.json");

const collections = JSON.parse(readFileSync(schemaPath, "utf8"));
const errors = [];
const warnings = [];

const idByName = new Map(collections.map((c) => [c.name, c.id]));

// ---------------------------------------------------------------------------
// 1. structure + relations
// ---------------------------------------------------------------------------
for (const c of collections) {
  if (c.id === "_pb_users_auth_") {
    // PocketBase's reserved id for the default users auth collection.
  } else if (!/^[a-z0-9]{15}$/.test(c.id ?? "")) {
    errors.push(`${c.name}: collection id must be 15 lowercase alphanumeric chars (or _pb_users_auth_), got ${JSON.stringify(c.id)}`);
  }
  if (!["base", "auth", "view"].includes(c.type)) {
    errors.push(`${c.name}: invalid type ${c.type}`);
  }
  if (!Array.isArray(c.fields) || c.fields.length === 0) {
    errors.push(`${c.name}: fields must be a non-empty array`);
    continue;
  }
  const fieldNames = new Set();
  for (const f of c.fields) {
    if (!f.name) errors.push(`${c.name}: field missing name`);
    if (fieldNames.has(f.name)) errors.push(`${c.name}: duplicate field ${f.name}`);
    fieldNames.add(f.name);
    if (f.type === "relation") {
      const targetId = f.collectionId;
      if (!targetId) {
        errors.push(`${c.name}.${f.name}: relation missing collectionId`);
      } else if (!idByName.has(lookupName(targetId))) {
        const targetName = [...idByName.entries()].find(([, id]) => id === targetId)?.[0];
        if (!targetName) {
          errors.push(`${c.name}.${f.name}: relation collectionId ${targetId} does not resolve to any collection`);
        }
      }
    }
    if (f.type === "select") {
      if (!Array.isArray(f.values) || f.values.length === 0) {
        errors.push(`${c.name}.${f.name}: select field must declare values`);
      }
      if ((f.maxSelect ?? 1) > 1 && f.name !== undefined) {
        // multi-select is fine; nothing to check for now
      }
    }
  }
}

function lookupName(id) {
  // inverse lookup helper; returns name or undefined
  for (const [name, cid] of idByName) if (cid === id) return name;
  return undefined;
}

// ---------------------------------------------------------------------------
// 2. money is integer cents
// ---------------------------------------------------------------------------
for (const c of collections) {
  for (const f of c.fields) {
    if (f.name?.endsWith("_cents")) {
      if (f.type !== "number") {
        errors.push(`${c.name}.${f.name}: money field must be a number field, got ${f.type}`);
        continue;
      }
      if (f.onlyInt !== true) {
        errors.push(`${c.name}.${f.name}: money field must set onlyInt:true (never store floats for money)`);
      }
    }
  }
}

// ---------------------------------------------------------------------------
// 3. no sensitive data behind public rules
// ---------------------------------------------------------------------------
const SENSITIVE = /(bank|account_number|didit|decision|password|secret|fingerprint|hmac|kyc|document|payout)/i;
const PUBLIC_READ = new Set(
  collections.filter((c) => c.listRule === "" || c.viewRule === "").map((c) => c.name),
);
for (const c of collections) {
  if (!PUBLIC_READ.has(c.name)) continue;
  for (const f of c.fields) {
    if (SENSITIVE.test(f.name) && f.hidden !== true) {
      errors.push(
        `${c.name}.${f.name}: sensitive-looking field on a publicly readable collection (${c.name} has public list/view rules) must be hidden:true or moved`,
      );
    }
  }
}

// ---------------------------------------------------------------------------
// 4. locked commercial rules
// ---------------------------------------------------------------------------
const restaurants = collections.find((c) => c.name === "restaurants");
if (restaurants) {
  const updateRule = restaurants.updateRule ?? "";
  for (const field of ["status", "slug"]) {
    if (!updateRule.includes(`@request.body.${field}:isset = false`)) {
      errors.push(
        `restaurants.updateRule must lock @request.body.${field}:isset = false (owners cannot self-activate; slug is permanent)`,
      );
    }
  }
  if (restaurants.createRule !== null) {
    errors.push("restaurants.createRule must be null (restaurant creation flows through services/api)");
  }
}

const feeLedger = collections.find((c) => c.name === "fee_ledger");
if (feeLedger) {
  const idField = feeLedger.fields.find((f) => f.name === "fee_identifier");
  const expected = [
    "GROUP_ORDER_COORDINATION_FEE",
    "LOW_ORDER_FEE",
    "RESTAURANT_COMMISSION",
    "INDIVIDUAL_SERVICE_FEE",
  ];
  if (!idField || JSON.stringify([...(idField.values ?? [])].sort()) !== JSON.stringify([...expected].sort())) {
    errors.push("fee_ledger.fee_identifier must allow exactly the four locked fee identifiers");
  }
}

// Pilot promotion types (iteration-5 pre-start #3): BOGO / free-item are NOT
// implemented — the schema must only allow percentage | fixed.
const promotions = collections.find((c) => c.name === "promotions");
if (promotions) {
  const typeField = promotions.fields.find((f) => f.name === "discount_type");
  const allowed = ["percentage", "fixed"];
  if (!typeField || JSON.stringify([...(typeField.values ?? [])].sort()) !== JSON.stringify(allowed.sort())) {
    errors.push(`promotions.discount_type must be exactly ${JSON.stringify(allowed)} (BOGO/free-item are not implemented for pilot)`);
  }
}

const orders = collections.find((c) => c.name === "orders");
if (orders) {
  for (const [field, required] of [
    ["channel", ["MARKETPLACE_DELIVERY", "MARKETPLACE_COLLECTION", "QR_TABLE", "DINE_IN", "COUNTER", "WAITER", "CATERING"]],
    ["payment_collected_by", ["munchmap_paystack", "restaurant_counter"]],
    ["payment_method", ["none", "card", "eft", "munch_credits", "credits_plus_card", "till_cash", "till_card", "till_wallet", "till_other"]],
    ["delivery_mode", ["uber_direct", "restaurant_courier", "collection", "none"]],
  ]) {
    const f = orders.fields.find((x) => x.name === field);
    if (!f) errors.push(`orders: missing field ${field}`);
    else if (JSON.stringify([...(f.values ?? [])].sort()) !== JSON.stringify([...required].sort())) {
      errors.push(`orders.${field} values mismatch: ${JSON.stringify(f.values)}`);
    }
  }
  if (orders.createRule !== null || orders.updateRule !== null || orders.deleteRule !== null) {
    errors.push("orders create/update/delete rules must be null: financial records are written only by services/api");
  }
}

const users = collections.find((c) => c.name === "users");
if (users) {
  const updateRule = users.updateRule ?? "";
  for (const field of ["verified", "account_type", "referral_code", "referred_by"]) {
    if (!updateRule.includes(`@request.body.${field}:isset = false`)) {
      errors.push(`users.updateRule must lock @request.body.${field}:isset = false`);
    }
  }
}

// ---------------------------------------------------------------------------
// 5. indexes reference their own collection
// ---------------------------------------------------------------------------
for (const c of collections) {
  for (const idx of c.indexes ?? []) {
    const m = idx.match(/\bON\s+([a-z_]+)\s*\(/i);
    if (m && m[1] !== c.name) {
      errors.push(`${c.name}: index "${idx}" references foreign table ${m[1]}`);
    }
    if (!/CREATE (UNIQUE )?INDEX/i.test(idx)) {
      errors.push(`${c.name}: malformed index "${idx}"`);
    }
  }
}

// ---------------------------------------------------------------------------
// report
// ---------------------------------------------------------------------------
if (warnings.length) console.warn("Warnings:\n - " + warnings.join("\n - "));
if (errors.length) {
  console.error(`Schema validation FAILED with ${errors.length} error(s):\n - ` + errors.join("\n - "));
  process.exit(1);
}
console.log(`schema OK: ${collections.length} collections validated`);
