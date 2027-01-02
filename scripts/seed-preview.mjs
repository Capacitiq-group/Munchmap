/**
 * Preview seed — rich demo data for the static UI preview (no Paystack).
 * Seeds: market_config, 4 demo restaurants (one per layout preset) with
 * categories + menu items, live orders across KDS states, reviews,
 * website leads and the founding programme config.
 *
 * Idempotent: skips rows whose name already exists.
 * Env: PB_URL (default http://127.0.0.1:8099), PB_ADMIN_EMAIL / PB_ADMIN_PASSWORD.
 */
import { PB_URL_DEFAULT } from "./_pilot-env.mjs";
// Import the REAL market config seed so the preview cannot drift from the
// fee engine's source of truth (Node 24 strips types natively).
import { ZA_MARKET_CONFIG } from "../packages/fees/src/market-config.ts";
import { createHash, createCipheriv, randomBytes } from "node:crypto";

/**
 * The demo owner's TOTP secret is FIXED so the capture script can generate
 * valid codes for the portal's mandatory MFA. This is a preview-only value —
 * real tenants enrol their own authenticators at first login.
 */
export const PREVIEW_TOTP_SECRET = "SVEV2MOYSYYJBG3AHWIKHOG5SXIKH2IY";
// Must match the MFA_ENCRYPTION_KEY the apps run with (see preview/README.md).
const MFA_KEY = process.env.MFA_ENCRYPTION_KEY ?? "preview-mfa-encryption-key-32chars-min";
function encryptSecretV1(plaintext, keySecret) {
  const key = createHash("sha256").update(keySecret).digest();
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const ct = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v1:${iv.toString("base64")}:${cipher.getAuthTag().toString("base64")}:${ct.toString("base64")}`;
}

const PB_URL = (process.env.PB_URL ?? PB_URL_DEFAULT).replace(/\/$/, "");
const adminEmail = process.env.PB_ADMIN_EMAIL ?? "admin@numo.local";
const adminPassword = process.env.PB_ADMIN_PASSWORD ?? "preview1234";

async function api(path, init = {}, token) {
  const res = await fetch(`${PB_URL}${path}`, {
    headers: { "Content-Type": "application/json", ...(token ? { Authorization: token } : {}) },
    ...init,
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = `${init.method ?? "GET"} ${path} -> ${res.status}: ${JSON.stringify(body).slice(0, 400)}`;
    throw new Error(msg);
  }
  return body;
}

const admin = await api("/api/collections/_superusers/auth-with-password", {
  method: "POST",
  body: JSON.stringify({ identity: adminEmail, password: adminPassword }),
}).then((r) => r.token);
console.log(`authenticated as ${adminEmail}`);

async function list(collection, filter) {
  const q = filter ? `&filter=${encodeURIComponent(filter)}` : "";
  return api(`/api/collections/${collection}/records?perPage=200${q}`, {}, admin);
}
async function findFirst(collection, filter) {
  const d = await list(collection, filter);
  return d.items[0] ?? null;
}
async function create(collection, body) {
  return api(`/api/collections/${collection}/records`, { method: "POST", body: JSON.stringify(body) }, admin);
}

// ---- market_config (single row) ----
if ((await list("market_config")).totalItems === 0) {
  await create("market_config", { code: ZA_MARKET_CONFIG.code, config: ZA_MARKET_CONFIG, version: ZA_MARKET_CONFIG.version });
  console.log("market_config: seeded from packages/fees ZA seed");
} else console.log("market_config: exists");

// ---- demo restaurants, one per preset ----

const org = await findFirst("organisations");
const loc = await findFirst("locations");
if (!org || !loc) throw new Error("run scripts/bootstrap-pilot.mjs first (organisation/location missing)");

const RESTAURANTS = [
  {
    name: "Demo Kitchen",
    slug: "demo-kitchen",
    preset: "contemporary",
    description:
      "Our pilot kitchen — a little of everything. Fresh grills, daily specials and the best shareable plates in the neighbourhood.",
    cuisine: "Contemporary",
    busy: true,
  },
  {
    name: "Osteria Nord",
    slug: "osteria-nord",
    preset: "editorial",
    description:
      "Hand-rolled pasta and slow Sunday ragù. Every sauce starts at 6am and finishes when it is ready, not before.",
    cuisine: "Italian",
    busy: false,
  },
  {
    name: "Curry House Co.",
    slug: "curry-house-co",
    preset: "menu_first",
    description: "Durban-style curries, bunny chows and brass-pan biryanis. Mild to volcanic, your call.",
    cuisine: "Indian",
    busy: false,
  },
  {
    name: "Green Fork",
    slug: "green-fork",
    preset: "gallery",
    description: "Seasonal plates built around the Saturday market haul. Vegetarian-first, proudly local.",
    cuisine: "Vegetarian",
    busy: false,
  },
];

const MENUS = {
  "demo-kitchen": [
    ["Grilled Chicken Bowl", "Charcoal-grilled chicken, herb rice, roasted corn salsa.", 9800, true],
    ["Beef Prego Roll", "Streaky beef, peri sauce, rocket on a fresh roll.", 8500, true],
    ["Halloumi Wrap", "Griddled halloumi, avo, sweet chilli, crunchy slaw.", 7400, false],
    ["Chips", "Triple-cooked, smoked salt.", 3200, false],
    ["Lemonade", "Cloudy, mint, not too sweet.", 2800, false],
  ],
  "osteria-nord": [
    ["Tagliatelle al Ragù", "Six-hour beef ragù, parmigiano.", 12400, true],
    ["Gnocchi al Pomodoro", "Potato gnocchi, san marzano, basil.", 9800, false],
    ["Focaccia", "Rosemary, sea salt, olive oil.", 4500, false],
    ["Tiramisù", "Espresso-soaked savoiardi, mascarpone.", 6900, true],
  ],
  "curry-house-co": [
    ["Butter Chicken Bunny Chow", "Half-loaf, classic gravy.", 8900, true],
    ["Lamb Rogan Josh", "Slow-cooked, kashmiri chilli.", 11500, false],
    ["Veg Biryani", "Brass pot, saffron, fried onion.", 8200, false],
    ["Samoosas (4)", "Minced beef or veg.", 3800, false],
  ],
  "green-fork": [
    ["Market Bowl", "Whatever was best this morning, on grains.", 9200, true],
    ["Roast Cauliflower", "Tahini, dukkah, pickled grape.", 7800, false],
    ["Beetroot & Feta Salad", "Candied walnut, citrus dressing.", 6900, false],
    ["Seasonal Tart", "Ask what today's filling is.", 7400, false],
  ],
};

const restaurantIds = {};
for (const r of RESTAURANTS) {
  let rec = await findFirst("restaurants", `slug="${r.slug}"`);
  if (!rec) {
    rec = await create("restaurants", {
      organisation: org.id,
      location: loc.id,
      name: r.name,
      slug: r.slug,
      status: "active",
      description: r.description,
      delivery_enabled: true,
      collection_enabled: true,
      delivery_mode: "both",
      delivery_price_cents: 2500,
      estimated_preparation_minutes: 20,
      dine_in_enabled: false,
      pay_at_till_enabled: true,
      cash_at_till_enabled: false,
      group_order_enabled: true,
      busy_mode: r.busy,
      busy_mode_set_at: r.busy ? new Date().toISOString() : "",
      phone: "+27 21 555 0100",
      contact_email: `hello@${r.slug}.demo`,
      average_rating: 4.6,
      review_count: 12,
      supported_payment_methods: ["card", "eft", "munch_credits"],
      verification_status: "approved",
    });
    console.log(`restaurant: created ${r.name} (${r.preset})`);
  } else console.log(`restaurant: exists ${r.name}`);
  restaurantIds[r.slug] = rec.id;
}

// ---- demo restaurants, one per preset ----
// Open 24h so the captured preview always shows the OPEN state regardless
// of when the capture runs (is_currently_open honours market timezone).
for (const r of RESTAURANTS) {
  const rec = await findFirst("restaurants", `slug="${r.slug}"`);
  if (!rec) continue;
  for (let day = 0; day <= 6; day++) {
    const existing = await findFirst("operating_hours", `restaurant="${rec.id}" && day_of_week=${day}`);
    if (existing) {
      if (existing.open_time !== "00:00" || existing.close_time !== "23:59" || existing.is_closed) {
        await fetch(`${PB_URL}/api/collections/operating_hours/records/${existing.id}`, {
          method: "PATCH",
          headers: { "Content-Type": "application/json", Authorization: admin },
          body: JSON.stringify({ open_time: "00:00", close_time: "23:59", is_closed: false }),
        });
      }
    } else {
      await create("operating_hours", { restaurant: rec.id, day_of_week: day, open_time: "00:00", close_time: "23:59", is_closed: false });
    }
  }
}
console.log("operating_hours: 00:00–23:59 all days (always open for preview)");

// menu categories + items
for (const [slug, items] of Object.entries(MENUS)) {
  const rid = restaurantIds[slug];
  let cat = await findFirst("menu_categories", `restaurant="${rid}"`);
  if (!cat) {
    cat = await create("menu_categories", { restaurant: rid, name: "Menu", is_active: true, display_order: 1 });
  } else if (cat.is_active === false) {
    await fetch(`${PB_URL}/api/collections/menu_categories/records/${cat.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json", Authorization: admin },
      body: JSON.stringify({ is_active: true, display_order: 1 }),
    });
  }
  let idx = 0;
  for (const [name, desc, price, featured] of items) {
    const exists = await findFirst("menu_items", `restaurant="${rid}" && name="${name.replace(/"/g, '\\"')}"`);
    if (!exists) {
      await create("menu_items", {
        restaurant: rid,
        category: cat.id,
        name,
        description: desc,
        price_cents: price,
        is_available: true,
        is_featured: featured,
        allergen_confirmed_none: false,
      });
    }
    idx++;
  }
  console.log(`menu: ${slug} (${idx} items)`);
}

// ---- orders across lifecycle states (demo-kitchen) ----
const rid = restaurantIds["demo-kitchen"];
let customer = await findFirst("users", 'email="customer@numo.demo"');
if (!customer) {
  customer = await create("users", {
    email: "customer@numo.demo",
    password: "preview1234",
    passwordConfirm: "preview1234",
    name: "Thandi M",
    account_type: "customer",
    verified: true,
  });
  console.log("user: created customer@numo.demo");
}
// Platform staff for the admin console login (account_type=staff).
if (!(await findFirst("users", 'email="staff@numo.demo"'))) {
  await create("users", {
    email: "staff@numo.demo",
    password: "preview1234",
    passwordConfirm: "preview1234",
    name: "Numo Staff",
    account_type: "staff",
    verified: true,
  });
  console.log("user: created staff@numo.demo");
}

const ORDER_STATES = [
  // ref, status, payment_status, payment_collected_by, payment_method, qty, item, minutes ago
  ["NM-1041", "submitted", "unpaid", "numo_paystack", "card", 2, "Grilled Chicken Bowl", 3],
  ["NM-1042", "confirmed", "unpaid", "numo_paystack", "card", 1, "Beef Prego Roll", 7],
  ["NM-1043", "preparing", "paid", "numo_paystack", "card", 3, "Halloumi Wrap", 12],
  ["NM-1044", "ready_for_collection", "not_required", "restaurant_counter", "till_cash", 1, "Chips", 18],
  ["NM-1045", "awaiting_payment_at_till", "unpaid", "restaurant_counter", "till_card", 2, "Lemonade", 9],
  ["NM-1040", "collected", "paid", "numo_paystack", "card", 2, "Lemonade", 90],
];
for (const [ref, status, payStatus, collectedBy, payMethod, qty, itemName, minutesAgo] of ORDER_STATES) {
  const exists = await findFirst("orders", `order_reference="${ref}"`);
  if (exists) continue;
  const item = await findFirst("menu_items", `restaurant="${rid}" && name="${itemName}"`);
  const foodSub = (item?.price_cents ?? 5000) * qty;
  const coordFee = Math.min(4000, Math.ceil(foodSub * 0.05 / 100) * 100);
  const order = await create("orders", {
    restaurant: rid,
    champion_user: customer.id,
    order_reference: ref,
    channel: "MARKETPLACE_COLLECTION",
    status,
    payment_status: payStatus,
    payment_collected_by: collectedBy,
    payment_method: payMethod,
    delivery_mode: "collection",
    is_group_order: false,
    food_subtotal_pre_discount_cents: foodSub,
    discount_total_cents: 0,
    food_subtotal_post_discount_cents: foodSub,
    delivery_cents: 0,
    low_order_fee_cents: 0,
    coordination_fee_total_cents: coordFee,
    fees_total_cents: coordFee,
    credits_applied_cents: 0,
    delivery_processing_fee_cents: 0,
    order_total_cents: foodSub + coordFee,
    currency: "ZAR",
    market_config_version: 1,
    collection_reference: ref.replace("NM-", ""),
    submitted_at: new Date(Date.now() - minutesAgo * 60 * 1000).toISOString(),
  });
  await create("order_items", {
    order: order.id,
    restaurant: rid,
    menu_item: item?.id,
    name: itemName,
    unit_price_cents: item?.price_cents ?? 5000,
    quantity: qty,
    line_total_cents: foodSub,
  });
}
console.log(`orders: ensured ${ORDER_STATES.length} lifecycle rows`);

// ---- counter-channel orders (the KDS ticket board reads these) ----
// Counter/walk-in orders belong to a separate walk-in user so they do not
// appear as the demo customer's active marketplace orders.
let walkin = await findFirst("users", 'email="walkin@numo.demo"');
if (!walkin) {
  walkin = await create("users", {
    email: "walkin@numo.demo",
    password: "preview1234",
    passwordConfirm: "preview1234",
    name: "Counter Walk-in",
    account_type: "customer",
    verified: true,
  });
}
const COUNTER_STATES = [
  // ref, status, qty, item, minutes ago
  ["CW-2201", "submitted", 2, "Beef Prego Roll", 4],
  ["CW-2202", "preparing", 1, "Lemonade", 8],
  ["CW-2203", "ready_for_collection", 1, "Chips", 6],
  ["CW-2200", "collected", 2, "Grilled Chicken Bowl", 55],
];
for (const [ref, status, qty, itemName, minutesAgo] of COUNTER_STATES) {
  const exists = await findFirst("orders", `order_reference="${ref}"`);
  if (exists) {
    // Older seeds may have attached counter orders to the demo customer;
    // champion_user is NOT hook-locked for counter-channel rows, realign it.
    if (exists.champion_user !== walkin.id) {
      const res = await fetch(`${PB_URL}/api/collections/orders/records/${exists.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json", Authorization: admin },
        body: JSON.stringify({ champion_user: walkin.id }),
      });
      if (res.ok) console.log(`orders: realigned ${ref} to walk-in user`);
      else console.log(`orders: could not realign ${ref} (${res.status}) — hooks may lock champion_user`);
    }
    continue;
  }
  const item = await findFirst("menu_items", `restaurant="${rid}" && name="${itemName}"`);
  const foodSub = (item?.price_cents ?? 5000) * qty;
  const coordFee = Math.min(4000, Math.ceil(foodSub * 0.05 / 100) * 100);
  const order = await create("orders", {
    restaurant: rid,
    champion_user: walkin.id,
    order_reference: ref,
    channel: "COUNTER",
    status,
    payment_status: "paid",
    payment_collected_by: "restaurant_counter",
    payment_method: "till_card",
    delivery_mode: "collection",
    is_group_order: false,
    food_subtotal_pre_discount_cents: foodSub,
    discount_total_cents: 0,
    food_subtotal_post_discount_cents: foodSub,
    delivery_cents: 0,
    low_order_fee_cents: 0,
    coordination_fee_total_cents: 0,
    fees_total_cents: 0,
    credits_applied_cents: 0,
    delivery_processing_fee_cents: 0,
    order_total_cents: foodSub,
    currency: "ZAR",
    market_config_version: 1,
    collection_reference: ref.replace("CW-", ""),
    submitted_at: new Date(Date.now() - minutesAgo * 60 * 1000).toISOString(),
  });
  await create("order_items", {
    order: order.id,
    restaurant: rid,
    menu_item: item?.id,
    name: itemName,
    unit_price_cents: item?.price_cents ?? 5000,
    quantity: qty,
    line_total_cents: foodSub,
  });
}
console.log(`orders: ensured ${COUNTER_STATES.length} counter rows (KDS tickets)`);

// ---- kitchen tickets (the KDS board reads kitchen_tickets, not orders) ----
const TICKETS = [
  ["CW-2201", "queued", [["Beef Prego Roll", 2]]],
  ["CW-2202", "preparing", [["Lemonade", 1]]],
  ["CW-2203", "ready", [["Chips", 1]]],
  ["CW-2200", "served", [["Grilled Chicken Bowl", 2]]],
];
for (const [ref, status, items] of TICKETS) {
  const order = await findFirst("orders", `order_reference="${ref}"`);
  if (!order) continue;
  const exists = await findFirst("kitchen_tickets", `order="${order.id}"`);
  if (!exists) {
    await create("kitchen_tickets", {
      restaurant: rid,
      order: order.id,
      status,
      items_snapshot: items.map(([n, q]) => ({ name: n, quantity: q })),
      printed_at: order.submitted_at,
    });
  }
}
console.log(`kitchen_tickets: ensured ${TICKETS.length} tickets`);

// ---- one draft GROUP order (so the customer group screen has a live link) ----
if (!(await findFirst("orders", 'order_reference="GRP-3001"'))) {
  await create("orders", {
    restaurant: rid,
    champion_user: customer.id,
    order_reference: "GRP-3001",
    channel: "MARKETPLACE_COLLECTION",
    status: "draft",
    payment_status: "unpaid",
    payment_collected_by: "numo_paystack",
    payment_method: "card",
    delivery_mode: "collection",
    is_group_order: true,
    food_subtotal_pre_discount_cents: 0,
    discount_total_cents: 0,
    food_subtotal_post_discount_cents: 0,
    delivery_cents: 0,
    low_order_fee_cents: 0,
    coordination_fee_total_cents: 0,
    fees_total_cents: 0,
    credits_applied_cents: 0,
    delivery_processing_fee_cents: 0,
    order_total_cents: 0,
    currency: "ZAR",
    market_config_version: 1,
    collection_reference: "3001",
    submitted_at: new Date().toISOString(),
  });
  console.log("orders: created draft group order GRP-3001");
} else console.log("orders: draft group order exists");

// ---- reviews (reviews.order is unique: one collected order per review) ----
const REVIEW_SEED = [
  // extra historical collected orders to anchor the reviews
  ["NM-1038", "Beef Prego Roll", 1, "Portions are generous and the chicken is properly grilled. Will order again.", 5],
  ["NM-1039", "Grilled Chicken Bowl", 1, "Food arrived warm and the collection code just worked.", 4],
  ["NM-1040", "Lemonade", 2, "Great flavour. The wrapper fell apart a bit, still worth it.", 4],
];
for (const [ref, itemName, qty, text, rating] of REVIEW_SEED) {
  let order = await findFirst("orders", `order_reference="${ref}"`);
  if (!order) {
    const item = await findFirst("menu_items", `restaurant="${rid}" && name="${itemName}"`);
    const foodSub = (item?.price_cents ?? 5000) * qty;
    const coordFee = Math.min(4000, Math.ceil(foodSub * 0.05 / 100) * 100);
    order = await create("orders", {
      restaurant: rid,
      champion_user: customer.id,
      order_reference: ref,
      channel: "MARKETPLACE_COLLECTION",
      status: "collected",
      payment_status: "paid",
      payment_collected_by: "numo_paystack",
      payment_method: "card",
      delivery_mode: "collection",
      is_group_order: false,
      food_subtotal_pre_discount_cents: foodSub,
      discount_total_cents: 0,
      food_subtotal_post_discount_cents: foodSub,
      delivery_cents: 0,
      low_order_fee_cents: 0,
      coordination_fee_total_cents: coordFee,
      fees_total_cents: coordFee,
      credits_applied_cents: 0,
      delivery_processing_fee_cents: 0,
      order_total_cents: foodSub + coordFee,
      currency: "ZAR",
      market_config_version: 1,
      collection_reference: ref.replace("NM-", ""),
      submitted_at: new Date(Date.now() - 26 * 60 * 60 * 1000).toISOString(),
    });
  }
  const exists = await findFirst("reviews", `order="${order.id}"`);
  if (!exists) {
    await create("reviews", { restaurant: rid, order: order.id, customer: customer.id, rating, text, published: true });
  }
}
console.log("reviews: ensured 3 (one per collected order)");

// ---- restaurant portal MFA enrolment for the demo owner ----
// The portal forces TOTP enrolment at first login (iteration-7 policy). The
// preview pre-enrols the owner with the fixed secret above so the capture
// script can sign in non-interactively.
const owner = await findFirst("users", 'email="owner@numo.demo"');
if (owner) {
  const existingMfa = await findFirst("restaurant_mfa", `user="${owner.id}"`);
  if (!existingMfa) {
    await create("restaurant_mfa", {
      user: owner.id,
      secret_encrypted: encryptSecretV1(PREVIEW_TOTP_SECRET, MFA_KEY),
      active: true,
      confirmed_at: new Date().toISOString(),
    });
    console.log("restaurant_mfa: enrolled owner@numo.demo (fixed preview secret)");
  } else console.log("restaurant_mfa: owner already enrolled");
}

// ---- website leads ----
const LEADS = [
  ["restaurant_application", "Sipho Ndlovu", "sipho@braaidown.demo", "Braai Down", "Maboneng, Johannesburg", "I run a weekend smokehouse and want in on the founding slots.", "new"],
  ["restaurant_application", "Lerato K", "lerato@sweetpea.demo", "Sweetpea Bakes", "Observatory, Cape Town", "Cake studio looking for collection-only ordering.", "contacted"],
  ["customer_waitlist", "Marco V", "marco@example.demo", "", "Sea Point, Cape Town", "When does this launch for diners?", "new"],
];
for (const [type, name, email, restaurantName, area, message, status] of LEADS) {
  const exists = await findFirst("website_leads", `email="${email}"`);
  if (!exists) {
    await create("website_leads", {
      type, name, email, restaurant_name: restaurantName, area, message,
      consent: true, source: "preview-seed", status,
    });
  }
}
console.log("website_leads: ensured 3");

// ---- founding programme ----
if ((await list("founding_programme")).totalItems === 0) {
  await create("founding_programme", {
    max_slots: 30,
    free_period_days: 30,
    price_protection_months: 12,
    conversion_price_minor: 49900,
    programme_active: true,
    customer_early_access_target: 1000,
  });
  console.log("founding_programme: seeded");
} else console.log("founding_programme: exists");

console.log("PREVIEW SEED COMPLETE");
