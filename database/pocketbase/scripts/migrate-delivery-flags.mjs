/**
 * One-off data migration: legacy `delivery_mode = "collection"` semantics →
 * the flags + route model (pre-start confirmation #2, iteration 3).
 *
 *   delivery_enabled   = delivery_mode ∈ {uber_direct, restaurant_courier, both}
 *   collection_enabled = delivery_mode ∈ {collection, both}
 *   delivery_mode      = route only ("uber_direct" | "restaurant_courier" | "both" | "")
 *
 * Env: PB_URL, PB_SUPERUSER_EMAIL, PB_SUPERUSER_PASSWORD
 * Usage: node scripts/migrate-delivery-flags.mjs   (from database/pocketbase/)
 * Idempotent: re-running converges to the same state.
 */

import { PB_URL, SUPER, assertEnv } from "./_env.mjs";

assertEnv();
const res = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(SUPER),
});
if (!res.ok) {
  console.error(`superuser auth failed: ${res.status}`);
  process.exit(1);
}
const token = (await res.json()).token;

const list = await fetch(`${PB_URL}/api/collections/restaurants/records?perPage=500`, {
  headers: { Authorization: token },
});
const items = (await list.json()).items ?? [];

let migrated = 0;
for (const r of items) {
  const mode = String(r.delivery_mode ?? "");
  // Already migrated (route-only mode, empty when delivery is off): leave the
  // row untouched — re-deriving from an empty mode would CLEAR
  // collection_enabled on idempotent re-runs.
  if (mode === "") continue;
  const deliveryEnabled = ["uber_direct", "restaurant_courier", "both"].includes(mode);
  const collectionEnabled = ["collection", "both"].includes(mode);
  const route = deliveryEnabled ? mode : "";
  const needsChange =
    Boolean(r.delivery_enabled) !== deliveryEnabled ||
    Boolean(r.collection_enabled) !== collectionEnabled ||
    String(r.delivery_mode ?? "") !== route;
  if (!needsChange) continue;
  const patch = await fetch(`${PB_URL}/api/collections/restaurants/records/${r.id}`, {
    method: "PATCH",
    headers: { Authorization: token, "Content-Type": "application/json" },
    body: JSON.stringify({
      delivery_enabled: deliveryEnabled,
      collection_enabled: collectionEnabled,
      delivery_mode: route,
    }),
  });
  if (!patch.ok) {
    console.error(`failed to migrate restaurant ${r.id}: ${patch.status} ${await patch.text()}`);
    process.exit(1);
  }
  migrated += 1;
}
console.log(`delivery-flags migration complete: ${items.length} restaurants scanned, ${migrated} migrated`);
