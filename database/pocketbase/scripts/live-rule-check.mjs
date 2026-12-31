/**
 * Live rule check against a running PocketBase (needs schema imported first).
 *
 * Env: PB_URL, PB_SUPERUSER_EMAIL, PB_SUPERUSER_PASSWORD
 * Verifies the non-negotiables end-to-end:
 *   1. owner can update content fields of their restaurant
 *   2. owner CANNOT change restaurants.status (no self-activation)
 *   3. superuser CAN change status
 *   4. anonymous can read ACTIVE restaurants, not drafts
 *   5. anonymous cannot create restaurants or users
 *
 * Usage: node scripts/live-rule-check.mjs  (from database/pocketbase/)
 */
const PB = "http://127.0.0.1:8099";
const post = (path, body, token) => fetch(PB + path, { method: "POST", headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) }, body: JSON.stringify(body) });
const patch = (path, body, token) => fetch(PB + path, { method: "PATCH", headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) }, body: JSON.stringify(body) });
const show = async (label, res) => { const t = await res.text(); console.log(label, res.status, t.length > 200 ? t.slice(0, 200) : t); return t; };

const su = await (await post("/api/collections/_superusers/auth-with-password", { identity: "test@example.com", password: "supersecret123" })).json();
console.log("superuser token ok:", !!su.token);
const ts = Date.now();
const org = await (await post("/api/collections/organisations/records", { name: "O" + ts, registration_type: "sole_trader", status: "active" }, su.token)).json();
console.log("org:", org.id ?? org);
const brand = await (await post("/api/collections/brands/records", { organisation: org.id, name: "B" + ts, slug: "b" + ts }, su.token)).json();
console.log("brand:", brand.id ?? brand);
const loc = await (await post("/api/collections/locations/records", { brand: brand.id, organisation: org.id, name: "L" + ts, slug: "l" + ts, city: "Johannesburg", country: "ZA" }, su.token)).json();
console.log("loc:", loc.id ?? loc);
const user = await (await post("/api/collections/users/records", { email: `o${ts}@t.co.za`, password: "passw0rdlong", passwordConfirm: "passw0rdlong", name: "Owner", account_type: "restaurant" }, su.token)).json();
console.log("user:", user.id ?? user);
const rest = await (await post("/api/collections/restaurants/records", { location: loc.id, organisation: org.id, name: "Test Kitchen", slug: "test-kitchen-" + ts, status: "draft", delivery_enabled: true, collection_enabled: false, delivery_mode: "uber_direct" }, su.token)).json();
console.log("restaurant:", rest.id ?? rest);
const mem = await (await post("/api/collections/restaurant_members/records", { restaurant: rest.id, user: user.id, role: "owner", status: "active" }, su.token)).json();
console.log("member:", mem.id ?? mem);
const login = await (await post("/api/collections/users/auth-with-password", { identity: user.email, password: "passw0rdlong" })).json();
console.log("user login ok:", !!login.token);

// 1 owner content update
const upd1 = await patch(`/api/collections/restaurants/records/${rest.id}`, { description: "Best wings in Jozi", dine_in_enabled: true }, login.token);
await show("owner content update:", upd1);
// 2 owner self-activate
const upd2 = await patch(`/api/collections/restaurants/records/${rest.id}`, { status: "active" }, login.token);
await show("owner sets status=active:", upd2);
// 3 superuser activate
const upd3 = await patch(`/api/collections/restaurants/records/${rest.id}`, { status: "active" }, su.token);
await show("superuser sets status=active:", upd3);
// 4 anonymous read active
await show("anon read ACTIVE restaurant:", await fetch(`${PB}/api/collections/restaurants/records/${rest.id}`));
// 5 anonymous read draft
const rest2 = await (await post("/api/collections/restaurants/records", { location: loc.id, organisation: org.id, name: "Draft Kitchen", slug: "draft-kitchen-" + ts, status: "draft", delivery_enabled: false, collection_enabled: true, delivery_mode: "" }, su.token)).json();
await show("anon read DRAFT restaurant:", await fetch(`${PB}/api/collections/restaurants/records/${rest2.id}`));
// 6 anonymous create
await show("anon create restaurant:", await post("/api/collections/restaurants/records", { location: loc.id, name: "hack", slug: "hack" + ts, status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "" }));
// 7 anonymous signup
await show("anon create user (should be blocked):", await post("/api/collections/users/records", { email: `x${ts}@t.co.za`, password: "passw0rdlong", passwordConfirm: "passw0rdlong", name: "X", account_type: "customer" }));
