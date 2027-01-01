/**
 * Static preview capture. Renders real pages of the four NUMO apps in a
 * headless browser (agent-browser CLI), serialises the fully-rendered DOM,
 * strips hydration scripts, rewrites asset URLs to local copies and saves a
 * self-contained snapshot per screen under preview/site/<app>/<name>.html.
 *
 * Auth-gated screens are captured after UI login with the seeded demo users
 * (see scripts/seed-preview.mjs). Requires: the 4 apps running locally
 * (3001 customer, 3002 restaurant, 3003 admin, 3004 website), PocketBase on
 * 8099, `agent-browser` on PATH.
 *
 * The snapshots are NOT interactive — they are a review artefact. Real-time
 * flows need the deployed backend (see preview/README.md).
 */
import { execSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { mkdirSync, writeFileSync, existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
// Fixed demo-owner TOTP secret (preview only) — see scripts/seed-preview.mjs.
const PREVIEW_TOTP_SECRET = "SVEV2MOYSYYJBG3AHWIKHOG5SXIKH2IY";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "preview", "site");

const CUSTOMER = "http://127.0.0.1:3001";
const RESTAURANT = "http://127.0.0.1:3002";
const ADMIN = "http://127.0.0.1:3003";
const WEBSITE = "http://127.0.0.1:3004";

/** Superuser token for seed-data lookups (order/restaurant record ids). */
const PB_TOKEN = JSON.parse(
  execSync(`curl -s -X POST http://127.0.0.1:8099/api/collections/_superusers/auth-with-password -H "Content-Type: application/json" -d '{"identity":"admin@numo.local","password":"preview1234"}'`, { encoding: "utf8" }),
).token;

function ab(...args) {
  return execSync(`agent-browser ${args.join(" ")}`, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
}
function open(url) {
  ab(`open ${url}`);
  try {
    ab(`wait --load networkidle --timeout 8000`);
  } catch {
    // Pages holding a realtime subscription never reach networkidle; the
    // fixed settle below is enough for the DOM snapshot.
  }
  ab("wait 1200"); // settle late paints + post-hydration data
}
function dom() {
  const raw = execSync(`agent-browser eval "document.documentElement.outerHTML"`, {
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
  return JSON.parse(raw);
}

// ---- link map: internal app routes -> captured snapshot files ----
const LINK_MAP = {
  // website
  [`${WEBSITE}/`]: "../website/home.html",
  [`${WEBSITE}`]: "../website/home.html",
  [`${WEBSITE}/for-restaurants`]: "../website/for-restaurants.html",
  [`${WEBSITE}/pricing`]: "../website/pricing.html",
  [`${WEBSITE}/how-it-works`]: "../website/how-it-works.html",
  [`${WEBSITE}/contact`]: "../website/contact.html",
  [`${WEBSITE}/waitlist`]: "../website/waitlist.html",
  [`${WEBSITE}/legal/terms`]: "../website/legal-terms.html",
  [`${WEBSITE}/legal/privacy`]: "../website/legal-privacy.html",
  [`${WEBSITE}/legal/paia`]: "../website/legal-paia.html",
  [`${WEBSITE}/legal/refund`]: "../website/legal-refund.html",
  // customer
  [`${CUSTOMER}/`]: "../customer/home.html",
  [`${CUSTOMER}`]: "../customer/home.html",
  [`${CUSTOMER}/discover`]: "../customer/discover.html",
  [`${CUSTOMER}/support`]: "../customer/support.html",
  [`${CUSTOMER}/sign-in`]: "../customer/sign-in.html",
  [`${CUSTOMER}/register`]: "../customer/register.html",
  [`${CUSTOMER}/credits`]: "../customer/credits.html",
  [`${CUSTOMER}/account`]: "../customer/account.html",
  [`${CUSTOMER}/order-status`]: "../customer/order-status.html",
  [`${CUSTOMER}/favourites`]: "../customer/favourites.html",
  [`${CUSTOMER}/restaurants/demo-kitchen`]: "../customer/restaurant-contemporary.html",
  [`${CUSTOMER}/restaurant/demo-kitchen`]: "../customer/restaurant-contemporary.html",
  [`${CUSTOMER}/restaurants/osteria-nord`]: "../customer/restaurant-editorial.html",
  [`${CUSTOMER}/restaurant/osteria-nord`]: "../customer/restaurant-editorial.html",
  [`${CUSTOMER}/restaurants/curry-house-co`]: "../customer/restaurant-menu-first.html",
  [`${CUSTOMER}/restaurant/curry-house-co`]: "../customer/restaurant-menu-first.html",
  [`${CUSTOMER}/restaurants/green-fork`]: "../customer/restaurant-gallery.html",
  [`${CUSTOMER}/restaurant/green-fork`]: "../customer/restaurant-gallery.html",
};

const CLOUDINARY_FILES = ["logo", "linkedin", "tiktok", "instagram", "whatsapp", "email"];

function processHtml(html, appDir) {
  let out = html;
  // 1. strip hydration scripts + module preloads + PWA manifest (dead offline)
  out = out.replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, "");
  out = out.replace(/<script\b[^>]*\/>/gi, "");
  out = out.replace(/<link\b[^>]*rel="modulepreload"[^>]*>/gi, "");
  out = out.replace(/<link\b[^>]*rel="manifest"[^>]*>/gi, "");
  // 2. localise stylesheet assets (same-app /assets/index-*.css)
  out = out.replace(/(href=")\/assets\/([^"]+\.css)(")/g, `$1assets/$2$3`);
  // 3. localise Cloudinary brand assets
  for (const f of CLOUDINARY_FILES) {
    const re = new RegExp(`https://res\\.cloudinary\\.com/[^"']+/${f}\\.png`, "g");
    out = out.replace(re, `../brand/${f}.png`);
  }
  // 4. map internal links to snapshots; everything else falls back to the gallery
  out = out.replace(/href="(https?:\/\/127\.0\.0\.1:\d+)?(\/[^"]*)"/g, (m, host, path) => {
    const key = `${host ?? ""}${path}`;
    const mapped = LINK_MAP[key];
    return `href="${mapped ?? (path.startsWith("/legal/") ? `../website/legal-index.html` : `../index.html`)}"`;
  });
  // 4b. The admin console injects its stylesheet client-side (no SSR link),
  // so add it explicitly or the snapshot renders unstyled.
  if (appDir === "admin" && !/href="assets\/[^"]+\.css"/.test(out)) {
    out = out.replace(/<\/head>/, `<link rel="stylesheet" href="assets/${ADMIN_CSS}">\n</head>`);
  }
  // 5. brand fonts (self-hosted): injected so typography matches brand spec
  out = out.replace(/<\/head>/, `<link rel="stylesheet" href="../fonts/fonts.css">\n<link rel="stylesheet" href="../preview-bar.css">\n</head>`);
  out = out.replace(/<body([^>]*)>/, `<body$1><a class="preview-bar" href="../index.html">&#8592; Preview index &#183; static snapshot &#8212; not interactive</a>`);
  return out;
}

// CAPTURE_APPS=website,customer,… limits the run to those app sections
// (default: all). The report file is MERGED with any previous one so partial
// runs keep earlier captures.
/** The admin app's built stylesheet (injected client-side, absent in SSR). */
const ADMIN_CSS = execSync(`ls ${join(ROOT, "apps/admin/dist/client/assets")}/*.css | head -1`, { encoding: "utf8" }).trim().split("/").pop();

const WANT = (process.env.CAPTURE_APPS ?? "website,customer,restaurant,admin")
  .split(",").map((s) => s.trim()).filter(Boolean);
const captured = []; // {app, name, ok, note}
async function capture(app, name, url, note = "") {
  try {
    open(url);
    const html = dom();
    const dir = join(OUT, app);
    mkdirSync(join(dir, "assets"), { recursive: true });
    const processed = processHtml(html, app);
    writeFileSync(join(dir, `${name}.html`), processed);
    // download referenced css assets
    const cssRe = /href="assets\/([^"]+\.css)"/g;
    let m;
    while ((m = cssRe.exec(processed))) {
      const file = m[1];
      const dest = join(dir, "assets", file);
      if (!existsSync(dest)) {
        const origin = new URL(url).origin;
        const css = execSync(`curl -s ${origin}/assets/${file}`, { encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
        // localise font/google refs inside the css if any
        writeFileSync(dest, css);
      }
    }
    captured.push({ app, name, ok: true, note, bytes: processed.length });
    console.log(`ok  ${app}/${name} (${processed.length}b) ${note}`);
  } catch (e) {
    captured.push({ app, name, ok: false, note: `${note} FAILED: ${String(e.message).slice(0, 120)}` });
    console.log(`ERR ${app}/${name}: ${e.message}`);
  }
}

function login(url, email, password, expectPath, totpSecret) {
  open(url);
  // Already signed in from a previous run (session persists in the browser
  // context)? Then the auth route redirected to the app — nothing to do.
  let current = ab("get url").trim();
  const here = current.replace(/^https?:\/\/[^/]+/, "");
  const alreadyThere = expectPath === "/" ? here === "/" : here.startsWith(expectPath);
  if (alreadyThere) {
    console.log(`already signed in as ${email} -> ${current}`);
    return;
  }
  ab(`find first "input[type=email]" fill "${email}"`);
  ab(`find first "input[type=password]" fill "${password}"`);
  ab(`find first "button[type=submit]" click`);
  ab("wait 2500");
  current = ab("get url").trim();
  // Restaurant portal: the mandatory TOTP challenge renders inline on the
  // login page as a one-time-code input. The demo owner has a fixed preview
  // secret (scripts/seed-preview.mjs) — generate a live code and answer it.
  if (totpSecret && ab(`eval "!!document.querySelector('input[autocomplete=\\"one-time-code\\"]')"`).includes("true")) {
    const code = totp(totpSecret);
    ab(`find first "input[autocomplete=one-time-code]" fill "${code}"`);
    ab(`find text "Verify code" click`);
    ab("wait 2500");
    current = ab("get url").trim();
  }
  const path = current.replace(/^https?:\/\/[^/]+/, "");
  // expectPath "/" must match EXACTLY — startsWith would accept "/login"
  // and silently skip the login.
  const ok = expectPath === "/" ? path === "/" : path.startsWith(expectPath);
  if (!ok) {
    throw new Error(`login as ${email} expected "${expectPath}", landed on "${path}"`);
  }
  console.log(`logged in via UI: ${email} -> ${path}`);
}

/** RFC 6238 TOTP (SHA-1, 30s step, 6 digits) over the base32 preview secret. */
function totp(secretBase32, step = 30, digits = 6) {
  const B32 = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const bits = [];
  let val = 0, n = 0;
  for (const c of secretBase32.toUpperCase()) {
    const i = B32.indexOf(c);
    if (i < 0) continue;
    val = (val << 5) | i;
    n += 5;
    if (n >= 8) {
      bits.push((val >>> (n - 8)) & 0xff);
      n -= 8;
    }
  }
  const key = Buffer.from(bits);
  const counter = Math.floor(Date.now() / 1000 / step);
  const buf = Buffer.alloc(8);
  buf.writeBigUInt64BE(BigInt(counter));
  const h = createHmac("sha1", key).update(buf).digest();
  const o = h[h.length - 1] & 0xf;
  const bin = ((h[o] & 0x7f) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(bin % 10 ** digits).padStart(digits, "0");
}

// ---- ensure output skeleton ----
mkdirSync(join(OUT, "fonts"), { recursive: true });
mkdirSync(join(OUT, "brand"), { recursive: true });

// brand assets (local copies of the Cloudinary originals)
for (const f of CLOUDINARY_FILES) {
  const dest = join(OUT, "brand", `${f}.png`);
  if (!existsSync(dest)) {
    const src = join(ROOT, "scripts", "brand", `${f}.png`);
    if (existsSync(src)) writeFileSync(dest, readFileSync(src));
  }
}

// ---- WEBSITE (public SSR) ----
if (WANT.includes("website")) {
  console.log("== website ==");

  await capture("website", "home", `${WEBSITE}/`);
  await capture("website", "for-restaurants", `${WEBSITE}/for-restaurants`);
  await capture("website", "pricing", `${WEBSITE}/pricing`);
  await capture("website", "how-it-works", `${WEBSITE}/how-it-works`);
  await capture("website", "contact", `${WEBSITE}/contact`);
  await capture("website", "waitlist", `${WEBSITE}/waitlist`);
  await capture("website", "legal-terms", `${WEBSITE}/legal/terms`);
  await capture("website", "legal-privacy", `${WEBSITE}/legal/privacy`);
  await capture("website", "legal-paia", `${WEBSITE}/legal/paia`);
  await capture("website", "legal-refund", `${WEBSITE}/legal/refund`);

  // ---- CUSTOMER (public SSR + auth pages) ----
  }

if (WANT.includes("customer")) {
  console.log("== customer ==");

  await capture("customer", "home", `${CUSTOMER}/`, "busy banner: demo-kitchen busy_mode=true");
  await capture("customer", "discover", `${CUSTOMER}/discover`);
  await capture("customer", "discover-collection", `${CUSTOMER}/discover/under_r100`);
  await capture("customer", "search-cape-town", `${CUSTOMER}/search/cape-town`);
  await capture("customer", "restaurant-contemporary", `${CUSTOMER}/restaurant/demo-kitchen`, "layout_preset=contemporary + busy banner");
  await capture("customer", "restaurant-editorial", `${CUSTOMER}/restaurant/osteria-nord`, "layout_preset=editorial");
  await capture("customer", "restaurant-menu-first", `${CUSTOMER}/restaurant/curry-house-co`, "layout_preset=menu_first");
  await capture("customer", "restaurant-gallery", `${CUSTOMER}/restaurant/green-fork`, "layout_preset=gallery");
  await capture("customer", "sign-in", `${CUSTOMER}/sign-in`);
  await capture("customer", "register", `${CUSTOMER}/register`);
  await capture("customer", "support", `${CUSTOMER}/support`);

  login(`${CUSTOMER}/sign-in`, "customer@numo.demo", "preview1234", "/");
  // superuser token for seed-data lookups (orders ids for collect/group screens)
  // order-linked screens need real record ids
  const ORDERS = JSON.parse(
    execSync(`curl -s "http://127.0.0.1:8099/api/collections/orders/records?filter=${encodeURIComponent('order_reference="NM-1041"')}" -H "Authorization: ${PB_TOKEN}"`, { encoding: "utf8" }),
  );
  const orderId = ORDERS.items[0]?.id;
  if (!orderId) throw new Error("NM-1041 order not found — run scripts/seed-preview.mjs first");
  await capture("customer", "credits", `${CUSTOMER}/credits`, "auth: customer@numo.demo via UI login");
  await capture("customer", "account", `${CUSTOMER}/account`, "auth");
  await capture("customer", "order-status", `${CUSTOMER}/order-status`, "auth: 6 seeded orders");
  await capture("customer", "favourites", `${CUSTOMER}/favourites`, "auth");
  if (orderId) {
    await capture("customer", "collect-order", `${CUSTOMER}/collect/${orderId}?code=1041`, "auth: collection code 1041 for NM-1041");
    const GRP = JSON.parse(
      execSync(`curl -s "http://127.0.0.1:8099/api/collections/orders/records?filter=${encodeURIComponent('order_reference="GRP-3001"')}" -H "Authorization: ${PB_TOKEN}"`, { encoding: "utf8" }),
    );
    const groupId = GRP.items[0]?.id;
    if (groupId) {
      await capture("customer", "group-order", `${CUSTOMER}/group/${groupId}`, "auth: live draft group order GRP-3001");
    }
  }

  // ---- RESTAURANT portal (client-rendered; captured from rendered DOM) ----
  }

if (WANT.includes("restaurant")) {
  console.log("== restaurant portal ==");

  login(`${RESTAURANT}/auth/login`, "owner@numo.demo", "preview1234", "/app", PREVIEW_TOTP_SECRET);
  await capture("restaurant", "dashboard", `${RESTAURANT}/app/dashboard`, "auth: owner@numo.demo via UI login");
  await capture("restaurant", "orders", `${RESTAURANT}/app/orders`);
  await capture("restaurant", "kds", `${RESTAURANT}/app/kds`, "6 live orders in KDS states");
  await capture("restaurant", "menu", `${RESTAURANT}/app/menu`);
  await capture("restaurant", "website-editor", `${RESTAURANT}/app/website`);
  await capture("restaurant", "settings", `${RESTAURANT}/app/settings`);
  await capture("restaurant", "billing-subscription", `${RESTAURANT}/app/billing`);
  await capture("restaurant", "promotions", `${RESTAURANT}/app/promotions`);
  await capture("restaurant", "reviews", `${RESTAURANT}/app/reviews`);
  await capture("restaurant", "counter", `${RESTAURANT}/app/counter`);
  await capture("restaurant", "staff", `${RESTAURANT}/app/staff`);

  // ---- ADMIN console (client-rendered) ----
  // The console holds realtime SSE subscriptions open per page; after a few
  // navigations Chrome exhausts its per-host connection pool and later pages
  // render the offline fallback. Capture each page in a FRESH browser with the
  // saved staff session restored (state save/load).
  }

if (WANT.includes("admin")) {
  console.log("== admin console ==");

  await capture("admin", "login", `${ADMIN}/login`);
  login(`${ADMIN}/login`, "staff@numo.demo", "preview1234", "/");
  ab("state save /tmp/numo-admin-state.json");

  async function captureAdmin(name, url, note = "") {
    ab("close");
    ab("state load /tmp/numo-admin-state.json");
    await capture("admin", name, url, note);
  }

  await captureAdmin("dashboard", `${ADMIN}/`, "auth: staff@numo.demo via UI login");
  await captureAdmin("leads", `${ADMIN}/leads`, "3 seeded website leads");
  await captureAdmin("refunds", `${ADMIN}/refunds`);
  await captureAdmin("users", `${ADMIN}/users`);
  await captureAdmin("fee-report", `${ADMIN}/fee-report`);
  await captureAdmin("reports", `${ADMIN}/reports`);
  await captureAdmin("subscriptions", `${ADMIN}/subscriptions`);

  // restaurant detail for demo-kitchen (needs the record id)
  const RESTAURANT_ID = execSync(
    `curl -s "http://127.0.0.1:8099/api/collections/restaurants/records?filter=${encodeURIComponent('slug="demo-kitchen"')}" -H "Authorization: ${PB_TOKEN}"`,
    { encoding: "utf8" },
  );
  const restId = JSON.parse(RESTAURANT_ID).items[0]?.id;
  if (restId) {
    await captureAdmin("restaurants-detail", `${ADMIN}/restaurants/${restId}`, "demo-kitchen detail");
  }

  await captureAdmin("vouchers-promotions", `${ADMIN}/vouchers-promotions`);
  await captureAdmin("credits-dashboard", `${ADMIN}/credits-dashboard`);
  await captureAdmin("disputes", `${ADMIN}/disputes`);
  await captureAdmin("abuse-appeals", `${ADMIN}/abuse-appeals`);
  await captureAdmin("support", `${ADMIN}/support`);
  await captureAdmin("champion-credits", `${ADMIN}/champion-credits`);

  // report JSON for the index builder
  }

let report = captured;
try {
  const prev = JSON.parse(readFileSync(join(OUT, "capture-report.json"), "utf8"));
  // Partial runs replace only the apps they captured.
  report = [...prev.filter((c) => !WANT.includes(c.app)), ...captured];
} catch { /* first run — no previous report */ }
writeFileSync(join(OUT, "capture-report.json"), JSON.stringify(report, null, 2));
console.log(`\nDONE: ${captured.filter((c) => c.ok).length}/${captured.length} captured`);
