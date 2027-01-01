/**
 * Builds preview/site/index.html — the gallery that links every captured
 * screen. Reads capture-report.json written by capture-preview.mjs.
 */
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const OUT = join(ROOT, "preview", "site");
const report = JSON.parse(readFileSync(join(OUT, "capture-report.json"), "utf8"));

const SECTIONS = [
  {
    app: "website",
    title: "Marketing website",
    blurb: "numo.co.za — SSR marketing site, legal pages and lead capture.",
    cards: [
      ["home", "Home", "Hero, live restaurant strip, how it works"],
      ["for-restaurants", "For restaurants", "Pitch + Founding 30 programme"],
      ["pricing", "Pricing", "0% commission plans and coordination fee"],
      ["how-it-works", "How it works", "Three-step explainer"],
      ["contact", "Contact", "Contact form"],
      ["waitlist", "Waitlist", "Diner + restaurant waitlist form"],
      ["legal-terms", "Legal — Terms", "Terms of service (draft)"],
      ["legal-privacy", "Legal — Privacy", "Privacy/POPIA notice (draft)"],
      ["legal-paia", "Legal — PAIA", "PAIA manual (draft)"],
      ["legal-refund", "Legal — Refunds", "Refund policy (draft)"],
    ],
  },
  {
    app: "customer",
    title: "Customer app",
    blurb: "Ordering surface — marketplace, profiles, collection QR, credits.",
    cards: [
      ["home", "Home", "Busy banner, cuisines, restaurant cards"],
      ["discover", "Discover", "Browse with cuisine chips + collections"],
      ["discover-collection", "Discover collection", "Curated collection page"],
      ["search-cape-town", "Search (city)", "City search results"],
      ["restaurant-contemporary", "Profile — contemporary preset", "Demo Kitchen, busy banner + menu"],
      ["restaurant-editorial", "Profile — editorial preset", "Osteria Nord"],
      ["restaurant-menu-first", "Profile — menu-first preset", "Curry House Co."],
      ["restaurant-gallery", "Profile — gallery preset", "Green Fork"],
      ["sign-in", "Sign in", "Email/password only (no social login)"],
      ["register", "Register", "Customer sign-up"],
      ["support", "Support", "Help + contact"],
      ["credits", "Credits", "Welcome credits, balance, history (auth)"],
      ["account", "Account", "Profile, notification prefs (auth)"],
      ["order-status", "My orders", "Active + past orders, polling (auth)"],
      ["favourites", "Favourites", "Saved restaurants (auth)"],
      ["collect-order", "Collection QR", "Counter collection code (auth)"],
      ["group-order", "Group order", "Group flow state (auth)"],
    ],
  },
  {
    app: "restaurant",
    title: "Restaurant portal",
    blurb: "Owner dashboard — orders, KDS, menu, website editor, billing.",
    cards: [
      ["dashboard", "Dashboard", "Today's numbers + quick actions"],
      ["orders", "Orders", "Marketplace order list with states"],
      ["kds", "Kitchen display", "Counter ticket queue (queued → served)"],
      ["menu", "Menu manager", "Categories, items, availability"],
      ["website-editor", "Website editor", "Section layout + content editor"],
      ["settings", "Settings", "Hours, toggles, verification"],
      ["billing-subscription", "Billing / subscription", "Trial + plan states"],
      ["promotions", "Promotions", "Vouchers and promotions"],
      ["reviews", "Reviews", "Published reviews + replies"],
      ["counter", "Counter", "Pay-at-till order taking"],
      ["staff", "Staff", "Team management"],
    ],
  },
  {
    app: "admin",
    title: "Admin console",
    blurb: "NUMO staff console — verification, refunds, fees, leads.",
    cards: [
      ["login", "Sign in", "Staff console entry (MFA-aware)"],
      ["dashboard", "Verification queue", "Restaurant verification pipeline"],
      ["leads", "Leads", "Marketing-site intake"],
      ["refunds", "Refunds", "Refund queue + clawback ladder"],
      ["users", "Users", "Account list + suspension"],
      ["fee-report", "Fee report", "Coordination + low-order fees"],
      ["reports", "Reports", "Platform reports"],
      ["subscriptions", "Subscriptions", "Tenant plans and renewals"],
      ["restaurants-detail", "Restaurant detail", "Demo Kitchen record (founding fields)"],
      ["vouchers-promotions", "Vouchers & promotions", "Voucher management"],
      ["credits-dashboard", "Credit budget", "Credit budget status"],
      ["disputes", "Disputes", "Dispute queue"],
      ["abuse-appeals", "Abuse appeals", "Review appeals"],
      ["support", "Support", "Support inbox"],
      ["champion-credits", "Champion credits", "Champion programme ledger"],
    ],
  },
];

function esc(s) {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

const byApp = Object.fromEntries(SECTIONS.map((s) => [s.app, new Map()]));
for (const c of report) {
  if (c.ok && byApp[c.app]) byApp[c.app].set(c.name, c.note ?? "");
}

const capturedSet = new Set(report.filter((c) => c.ok).map((c) => `${c.app}/${c.name}`));
const missing = [];
for (const s of SECTIONS) {
  for (const [name] of s.cards) {
    if (!capturedSet.has(`${s.app}/${name}`)) missing.push(`${s.app}/${name}`);
  }
}

const sectionsHtml = SECTIONS.map((s) => {
  const cards = s.cards
    .map(([name, label, note]) => {
      const captured = capturedSet.has(`${s.app}/${name}`);
      const dynamic = byApp[s.app].get(name) ?? "";
      const dynamicHtml = dynamic ? `<span class="note">${esc(dynamic)}</span>` : "";
      if (!captured) {
        return `<div class="card missing"><div class="label">${esc(label)}</div><span class="note">not captured — see README</span></div>`;
      }
      return `<a class="card" href="${s.app}/${name}.html"><div class="label">${esc(label)}</div>${dynamicHtml}<span class="app">${s.title}</span></a>`;
    })
    .join("\n      ");
  const count = s.cards.filter(([name]) => capturedSet.has(`${s.app}/${name}`)).length;
  return `  <section id="${s.app}">
    <h2>${esc(s.title)} <span class="count">${count} screens</span></h2>
    <p class="blurb">${esc(s.blurb)}</p>
    <div class="grid">
      ${cards}
    </div>
  </section>`;
}).join("\n\n");

const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>NUMO — Static UI Preview (seeded data)</title>
<link rel="stylesheet" href="fonts/fonts.css">
<link rel="stylesheet" href="preview-bar.css">
<style>
  :root {
    --coquelicot: #ff4000;
    --penn-blue: #0a1045;
    --off-white: #f5f5f0;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    background: var(--off-white);
    color: #1c1917;
    font-family: "Montserrat", "Helvetica Neue", Arial, sans-serif;
    padding-top: 37px;
  }
  header {
    background: var(--penn-blue);
    color: var(--off-white);
    padding: 40px 24px 34px;
  }
  .wrap { max-width: 1080px; margin: 0 auto; }
  header .logo-row { display: flex; align-items: center; gap: 16px; }
  header img { width: 64px; height: 64px; }
  header h1 {
    font-family: "Bebas Neue", Impact, sans-serif;
    font-weight: 400;
    font-size: 44px;
    letter-spacing: 0.04em;
    margin: 0;
    text-transform: uppercase;
  }
  header h1 span { color: var(--coquelicot); }
  header p { margin: 10px 0 0; font-size: 15px; max-width: 60ch; color: #d8d8d2; }
  header .warn {
    display: inline-block;
    margin-top: 14px;
    background: rgba(255, 64, 0, 0.14);
    border: 1px solid var(--coquelicot);
    color: #ffd9c9;
    border-radius: 999px;
    padding: 6px 14px;
    font-size: 12.5px;
    font-weight: 600;
  }
  section { max-width: 1080px; margin: 34px auto; padding: 0 24px; }
  h2 { font-family: "Bebas Neue", Impact, sans-serif; font-weight: 400; font-size: 30px; letter-spacing: 0.04em; margin: 0; color: var(--penn-blue); text-transform: uppercase; }
  h2 .count { font-family: "Montserrat", sans-serif; font-size: 12.5px; font-weight: 600; color: var(--coquelicot); vertical-align: middle; margin-left: 8px; }
  .blurb { margin: 6px 0 16px; color: #57534e; font-size: 14px; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(230px, 1fr)); gap: 14px; }
  .card {
    display: block; background: #fff; border: 1px solid #e7e5e4; border-radius: 14px;
    padding: 14px 16px; text-decoration: none; color: inherit;
    transition: border-color .15s ease, transform .15s ease;
  }
  a.card:hover { border-color: var(--coquelicot); transform: translateY(-2px); }
  .card .label { font-weight: 600; font-size: 14.5px; color: var(--penn-blue); }
  .card .note { display: block; margin-top: 6px; font-size: 12px; color: #78716c; }
  .card .app { display: none; }
  .card.missing { opacity: .55; border-style: dashed; }
  footer { max-width: 1080px; margin: 10px auto 46px; padding: 0 24px; color: #78716c; font-size: 12.5px; }
  footer img { width: 30px; height: 30px; vertical-align: middle; margin-right: 8px; }
  @media (max-width: 640px) {
    header h1 { font-size: 32px; }
    .grid { grid-template-columns: 1fr 1fr; }
  }
</style>
</head>
<body>
<header>
  <div class="wrap">
    <div class="logo-row">
      <img src="brand/logo.png" alt="NUMO logo">
      <h1>NUMO <span>Static UI Preview</span></h1>
    </div>
    <p>Snapshot of the real components with seeded demo data — ${report.filter((c) => c.ok).length} screens across the marketing website, customer app, restaurant portal and admin console.</p>
    <span class="warn">Not interactive — static snapshots. Real-time flows, payments and push work after backend deployment (see README).</span>
  </div>
</header>

${sectionsHtml}

<footer>
  <img src="brand/logo.png" alt=""> NUMO &middot; numo.co.za &middot; Preview build ${new Date().toISOString().slice(0, 10)} &middot; typography: Bebas Neue + Montserrat (self-hosted in fonts/)
</footer>
</body>
</html>
`;

mkdirSync(OUT, { recursive: true });
writeFileSync(join(OUT, "index.html"), html);
console.log(`index.html written: ${report.filter((c) => c.ok).length} captured, ${missing.length} listed-but-missing`);
if (missing.length) console.log("missing:", missing.join(", "));
