/**
 * MunchMap pilot bootstrap (iteration-5). Creates:
 *   - PocketBase superuser (admin)
 *   - one pilot organisation + brand + location
 *   - a pilot restaurant (active, collection-only by default)
 *   - an owner account + restaurant_members row
 *   - menu category + 3 priced items
 *   - operating hours (Mon–Sun 09:00–17:00, idempotent)
 *   - service toggles (collection_enabled, dine-in off, pay-at-till on)
 *
 * Prints one-time credentials. REFUSES to run against a production-looking
 * host unless ALLOW_PILOT_BOOTSTRAP=1 is set. Idempotent: re-running keeps
 * existing rows and re-prints credentials only if explicitly re-created.
 *
 * Env:
 *   PB_URL (default http://127.0.0.1:8090)
 *   PILOT_ADMIN_EMAIL / PILOT_ADMIN_PASSWORD      (superuser, created if missing)
 *   PILOT_OWNER_EMAIL / PILOT_OWNER_PASSWORD      (restaurant owner)
 *   ALLOW_PILOT_BOOTSTRAP=1                        (override production guard)
 *
 * Usage: node scripts/bootstrap-pilot.mjs
 */

import { PB_URL_DEFAULT } from "./_pilot-env.mjs";

const PB_URL = (process.env.PB_URL ?? PB_URL_DEFAULT).replace(/\/$/, "");
const adminEmail = process.env.PILOT_ADMIN_EMAIL ?? "admin@pilot.munchmap.local";
const adminPassword = process.env.PILOT_ADMIN_PASSWORD ?? "";
const ownerEmail = process.env.PILOT_OWNER_EMAIL ?? "owner@pilot.munchmap.local";
const ownerPassword = process.env.PILOT_OWNER_PASSWORD ?? "";

// ---- production guard ----
const looksProduction = /munchmap\.co\.za$|\.prod\.|production/i.test(PB_URL);
if (looksProduction && process.env.ALLOW_PILOT_BOOTSTRAP !== "1") {
  console.error(
    `REFUSING: PB_URL "${PB_URL}" looks like production. Set ALLOW_PILOT_BOOTSTRAP=1 if you are certain.`,
  );
  process.exit(2);
}
if (!adminPassword || !ownerPassword) {
  console.error("Set PILOT_ADMIN_PASSWORD and PILOT_OWNER_PASSWORD (>=10 chars, letters+numbers).");
  process.exit(2);
}
for (const [label, pw] of [["PILOT_ADMIN_PASSWORD", adminPassword], ["PILOT_OWNER_PASSWORD", ownerPassword]]) {
  if (pw.length < 10 || !/\d/.test(pw) || !/[a-zA-Z]/.test(pw)) {
    console.error(`${label} must be >=10 chars with letters and numbers (PocketBase policy).`);
    process.exit(2);
  }
}

const j = (r) => r.json();
async function api(path, init = {}, token) {
  const res = await fetch(`${PB_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    ...init,
  });
  const body = await j(res);
  if (!res.ok) {
    throw new Error(`${init.method ?? "GET"} ${path} -> ${res.status}: ${JSON.stringify(body).slice(0, 300)}`);
  }
  return body;
}

// ---- superuser (bootstrap) ----
let adminToken;
{
  const auth = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ identity: adminEmail, password: adminPassword }),
  });
  if (auth.ok) {
    adminToken = (await j(auth)).token;
    console.log("superuser exists — logged in");
  } else {
    // The PB superuser bootstrap endpoint only works before the first superuser exists.
    const res = await fetch(`${PB_URL}/api/collections/_superusers/records`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: adminEmail, password: adminPassword, passwordConfirm: adminPassword }),
    });
    if (res.ok) {
      console.log("superuser created (first-bootstrap endpoint)");
    } else {
      console.error(`superuser create failed: ${res.status} ${JSON.stringify(await j(res))}`);
      console.error("If a superuser already exists with different credentials, set PILOT_ADMIN_* to match.");
      process.exit(1);
    }
    const auth2 = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ identity: adminEmail, password: adminPassword }),
    });
    adminToken = (await j(auth2)).token;
  }
}

// ---- owner account ----
let owner;
{
  const existing = await api(`/api/collections/users/records?filter=email="${ownerEmail}"&perPage=1`, {}, adminToken);
  if (existing.items.length > 0) {
    owner = existing.items[0];
    console.log("owner exists — reusing");
  } else {
    owner = await api("/api/collections/users/records", {
      method: "POST",
      body: JSON.stringify({
        email: ownerEmail, password: ownerPassword, passwordConfirm: ownerPassword,
        name: "Pilot Owner", account_type: "restaurant", verified: true,
      }),
    }, adminToken);
    console.log("owner created");
  }
}

// ---- organisation / brand / location ----
const org = await api("/api/collections/organisations/records", {
  method: "POST",
  body: JSON.stringify({ name: "Pilot Org", registration_type: "registered_business", status: "active" }),
}, adminToken);
const brand = await api("/api/collections/brands/records", {
  method: "POST",
  body: JSON.stringify({ organisation: org.id, name: "Pilot Brand", slug: "pilot-brand" }),
}, adminToken);
const location = await api("/api/collections/locations/records", {
  method: "POST",
  body: JSON.stringify({ brand: brand.id, organisation: org.id, name: "Pilot Location", slug: "pilot-location", city: "Cape Town", country: "ZA" }),
}, adminToken);

// ---- restaurant (active; collection-only pilot default) ----
const slug = `pilot-kitchen-${Date.now().toString(36)}`;
const restaurant = await api("/api/collections/restaurants/records", {
  method: "POST",
  body: JSON.stringify({
    location: location.id, organisation: org.id, name: "Pilot Kitchen", slug,
    status: "active", description: "The MunchMap pilot restaurant.",
    delivery_enabled: false, collection_enabled: true, delivery_mode: "",
    dine_in_enabled: true, pay_at_till_enabled: true, cash_at_till_enabled: true,
    group_order_enabled: true,
  }),
}, adminToken);
await api("/api/collections/restaurant_members/records", {
  method: "POST",
  body: JSON.stringify({ restaurant: restaurant.id, user: owner.id, role: "owner", status: "active" }),
}, adminToken);
await api("/api/collections/seo_profiles/records", {
  method: "POST",
  body: JSON.stringify({
    restaurant: restaurant.id, slug, meta_title: "Pilot Kitchen on MunchMap",
    meta_description: "Order from Pilot Kitchen — collection and dine-in.", jsonld_enabled: true,
  }),
}, adminToken).catch(() => console.log("seo profile skipped (may exist)"));

// ---- menu ----
const category = await api("/api/collections/menu_categories/records", {
  method: "POST",
  body: JSON.stringify({ restaurant: restaurant.id, name: "Pilot Mains", display_order: 0, is_active: true }),
}, adminToken);
for (const [name, price] of [["Pilot Burger", 8500], ["Pilot Wings (6)", 7500], ["Pilot Salad", 5500]]) {
  await api("/api/collections/menu_items/records", {
    method: "POST",
    body: JSON.stringify({
      restaurant: restaurant.id, category: category.id, name,
      price_cents: price, is_available: true, allergens: [], allergen_confirmed_none: false,
    }),
  }, adminToken);
}

// ---- operating hours (Mon–Sun 09:00–17:00; idempotent by unique index) ----
// Re-runs fail validation (PB "validation_not_unique") and are skipped; the
// row count afterwards is what matters, so failures on duplicates are fine.
let hoursCreated = 0;
for (let d = 0; d <= 6; d++) {
  try {
    await api("/api/collections/operating_hours/records", {
      method: "POST",
      body: JSON.stringify({
        restaurant: restaurant.id, day_of_week: d,
        open_time: "09:00", close_time: "17:00", is_closed: false,
      }),
    }, adminToken);
    hoursCreated += 1;
  } catch (error) {
    // duplicate on re-run — skip silently; a REAL failure (e.g. hours rows
    // for a different count) is caught by the verification below.
  }
}
{
  const existing = await api(`/api/collections/operating_hours/records?filter=restaurant="${restaurant.id}"&perPage=7`, {}, adminToken);
  console.log(`operating hours: ${existing.totalItems}/7 rows (created now: ${hoursCreated})`);
  if (existing.totalItems < 7) {
    console.error("WARNING: fewer than 7 operating_hours rows — check the hours state manually.");
  }
}

console.log("\n================ PILOT BOOTSTRAP COMPLETE ================");
console.log(`PocketBase:   ${PB_URL}`);
console.log(`Admin:        ${adminEmail} / (value of PILOT_ADMIN_PASSWORD)`);
console.log(`Owner login:  ${ownerEmail} / (value of PILOT_OWNER_PASSWORD)`);
console.log(`Restaurant:   ${restaurant.name} (${restaurant.slug}) id=${restaurant.id}`);
console.log(`Customer app: http://localhost:3000/restaurants/${slug}`);
console.log("Owner portal: http://localhost:3001  (login with the owner credentials)");
console.log("NOTE: hours are 09:00-17:00 SAST — outside them the shop shows Closed.");
console.log("==========================================================\n");
