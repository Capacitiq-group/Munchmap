/**
 * Imports schema/collections.json into a running PocketBase instance.
 *
 * Env:
 *   PB_URL                 e.g. http://127.0.0.1:8099
 *   PB_SUPERUSER_EMAIL     superuser identity
 *   PB_SUPERUSER_PASSWORD  superuser password
 *
 * Usage: node scripts/import-schema.mjs   (from database/pocketbase/)
 *
 * CI note: the validate-schema.mjs gate runs without a server. This import
 * runs in CI only when a PocketBase binary is provisioned (see .github/workflows/ci.yml),
 * or locally against `./pocketbase serve`.
 */

import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, "..");

const PB_URL = (process.env.PB_URL ?? "http://127.0.0.1:8099").replace(/\/$/, "");
const EMAIL = process.env.PB_SUPERUSER_EMAIL;
const PASSWORD = process.env.PB_SUPERUSER_PASSWORD;

if (!EMAIL || !PASSWORD) {
  console.error("Set PB_SUPERUSER_EMAIL and PB_SUPERUSER_PASSWORD (and optionally PB_URL).");
  process.exit(2);
}

const collections = JSON.parse(readFileSync(join(root, "schema", "collections.json"), "utf8"));

// 1. superuser auth (current PocketBase: _superusers collection)
const authRes = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify({ identity: EMAIL, password: PASSWORD }),
});
if (!authRes.ok) {
  console.error(`superuser auth failed: ${authRes.status} ${await authRes.text()}`);
  process.exit(1);
}
const token = (await authRes.json()).token;

// 2. import collections (deleteMissing=false: never drops collections absent
//    from the file — schema growth is additive)
const importRes = await fetch(`${PB_URL}/api/collections/import`, {
  method: "PUT",
  headers: { "Content-Type": "application/json", Authorization: token },
  body: JSON.stringify({ collections, deleteMissing: false }),
});
const body = await importRes.text();
if (!importRes.ok) {
  console.error(`import failed: ${importRes.status}\n${body}`);
  process.exit(1);
}

// 3. verify: count collections and spot-check locked rules survived
const listRes = await fetch(`${PB_URL}/api/collections?perPage=200`, {
  headers: { Authorization: token },
});
const list = (await listRes.json()).items ?? [];
const names = list.map((c) => c.name);
console.log(`imported; server now has ${list.length} collections`);
const restaurants = list.find((c) => c.name === "restaurants");
if (!restaurants?.updateRule?.includes("@request.body.status:isset = false")) {
  console.error("POST-IMPORT CHECK FAILED: restaurants.status lock not present after import");
  process.exit(1);
}
console.log("post-import check passed: restaurants.status locked from client writes");
console.log(`sample: ${names.slice(0, 8).join(", ")} …`);
