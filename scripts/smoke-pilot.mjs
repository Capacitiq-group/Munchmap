/**
 * Pilot smoke check — run AFTER the stack is up (docker compose or local).
 * Checks: PocketBase reachable + schema collections present, worker health,
 * app SSR health, optional admin login (env credentials). Exits non-zero on
 * any failure with a clear message.
 *
 * Env: PB_URL, WORKER_URL (default http://127.0.0.1:8080),
 *      APP_URL (default http://127.0.0.1:3000),
 *      PILOT_ADMIN_EMAIL / PILOT_ADMIN_PASSWORD (optional — login check).
 * Usage: node scripts/smoke-pilot.mjs
 */

const PB_URL = (process.env.PB_URL ?? "http://127.0.0.1:8090").replace(/\/$/, "");
const WORKER_URL = (process.env.WORKER_URL ?? "http://127.0.0.1:8080").replace(/\/$/, "");
const APP_URL = (process.env.APP_URL ?? "http://127.0.0.1:3000").replace(/\/$/, "");

let failures = 0;
function check(name, ok, detail = "") {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? ` — ${detail}` : ""}`);
  if (!ok) failures += 1;
}

async function reachable(url) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(5000) });
    return { ok: true, res };
  } catch (err) {
    return { ok: false, err };
  }
}

// 1. PocketBase
{
  const { ok, res, err } = await reachable(`${PB_URL}/api/health`);
  check("PocketBase reachable", ok, err ? String(err) : res ? `status ${res.status}` : "");
  if (ok) {
    const adminEmail = process.env.PILOT_ADMIN_EMAIL ?? "";
    const adminPassword = process.env.PILOT_ADMIN_PASSWORD ?? "";
    if (adminEmail && adminPassword) {
      const auth = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identity: adminEmail, password: adminPassword }),
      });
      check("admin login", auth.ok, auth.ok ? "" : `status ${auth.status}`);
      if (auth.ok) {
        const token = (await auth.json()).token;
        const expected = [
          "users", "organisations", "locations", "restaurants", "restaurant_members",
          "menu_categories", "menu_items", "orders", "order_items", "fee_ledger",
          "payments", "payment_breakdowns", "reviews", "operating_hours",
          "special_hours", "subscriptions", "media_assets", "content_reports",
        ];
        const list = await (await fetch(`${PB_URL}/api/collections?perPage=200`, { headers: { Authorization: token } })).json();
        const names = new Set(list.items.map((c) => c.name));
        const missing = expected.filter((n) => !names.has(n));
        check("schema collections present", missing.length === 0, missing.length ? `missing: ${missing.join(", ")}` : `${list.items.length} collections`);
      }
    } else {
      console.log("SKIP  admin login (PILOT_ADMIN_EMAIL/PASSWORD not provided)");
    }
  }
}

// 2. worker
{
  const { ok, res, err } = await reachable(`${WORKER_URL}/health`);
  check("worker health", ok && res?.ok, err ? String(err) : res ? `status ${res.status}` : "");
}

// 3. app SSR health
{
  const { ok, res, err } = await reachable(`${APP_URL}/health`);
  let body = "";
  if (ok) body = await res.text();
  check("app SSR /health", ok && res?.ok && body.includes("ok"), err ? String(err) : body.slice(0, 80));
}

console.log(failures === 0 ? "\nSMOKE PASS — pilot stack is up." : `\nSMOKE FAIL — ${failures} check(s) failed.`);
process.exit(failures === 0 ? 0 : 1);
