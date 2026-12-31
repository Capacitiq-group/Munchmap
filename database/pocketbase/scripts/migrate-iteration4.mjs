/**
 * Iteration-4 data migrations (idempotent):
 *   1. allergens: parse "Allergens: …" description lines on menu_items into
 *      the structured `allergens` select; unparseable lines are left alone
 *      (never guessed) and the trailing line is stripped on success.
 *   2. media: alt-text marker "[hidden by moderation]" → moderation_status
 *      'hidden'; the marker text is restored to plain alt text.
 *   3. hours: extract `profile_versions.snapshot.hours` (latest version) into
 *      `operating_hours` rows. Snapshots keep their historical content (they
 *      are immutable history), but NEW publishes write no hours.
 *
 * Env: PB_URL, PB_SUPERUSER_EMAIL, PB_SUPERUSER_PASSWORD
 * Usage: node scripts/migrate-iteration4.mjs   (from database/pocketbase/)
 */

import { PB_URL, SUPER, assertEnv } from "./_env.mjs";

assertEnv();

const AUTH = await fetch(`${PB_URL}/api/collections/_superusers/auth-with-password`, {
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(SUPER),
});
if (!AUTH.ok) {
  console.error(`superuser auth failed: ${AUTH.status}`);
  process.exit(1);
}
const token = (await AUTH.json()).token;
const api = (path, init) => fetch(`${PB_URL}${path}`, { headers: { Authorization: token, "Content-Type": "application/json" }, ...init });
const json = (r) => r.json();

const ALLERGENS = [
  "gluten", "dairy", "eggs", "nuts", "peanuts", "soy", "fish",
  "shellfish", "sesame", "mustard", "sulphites", "lupin", "molluscs",
];

function parseAllergenLine(description) {
  const m = /(?:^|\n)\s*Allergens?:\s*([^\n]+)/i.exec(description ?? "");
  if (!m) return { allergens: null, rest: description };
  const tokens = m[1]
    .split(/[,;/]|\band\b/ig)
    .map((t) => t.trim().toLowerCase().replace(/\.$/, ""))
    .filter(Boolean);
  const mapped = [];
  for (const t of tokens) {
    if (ALLERGENS.includes(t)) mapped.push(t);
    else if (t === "peanuts or nuts" || t === "nuts or peanuts") mapped.push("nuts", "peanuts");
    else if (t === "crustaceans" || t === "crustacea") mapped.push("shellfish");
    else if (t === "sulphur dioxide" || t === "sulphites" || t === "sulfites") mapped.push("sulphites");
    else if (t === "none" || t === "no allergens") return { allergens: [], rest: description.replace(m[0], "").trim(), confirmedNone: true };
    // unknown token → not parseable, do not guess
  }
  return { allergens: mapped, rest: description.replace(m[0], "").trim() };
}

// ---- 1. menu_items allergens ----
const items = (await json(await api("/api/collections/menu_items/records?perPage=500"))).items ?? [];
let itemsMigrated = 0;
for (const item of items) {
  const desc = String(item.description ?? "");
  const parsed = parseAllergenLine(desc);
  if (parsed.allergens === null && !parsed.confirmedNone) continue;
  const patch = {
    description: parsed.rest ?? "",
    ...(parsed.confirmedNone ? { allergen_confirmed_none: true } : { allergens: parsed.allergens }),
  };
  const res = await api(`/api/collections/menu_items/records/${item.id}`, { method: "PATCH", body: JSON.stringify(patch) });
  if (!res.ok) console.error(`menu item ${item.id}: ${res.status} ${await res.text()}`);
  else itemsMigrated += 1;
}

// ---- 2. media marker → moderation_status ----
const media = (await json(await api("/api/collections/media_assets/records?perPage=500"))).items ?? [];
let mediaMigrated = 0;
for (const asset of media) {
  if (String(asset.alt_text ?? "").includes("[hidden by moderation]")) {
    const res = await api(`/api/collections/media_assets/records/${asset.id}`, {
      method: "PATCH",
      body: JSON.stringify({
        moderation_status: "hidden",
        alt_text: String(asset.alt_text).replace("[hidden by moderation]", "").trim(),
      }),
    });
    if (!res.ok) console.error(`media ${asset.id}: ${res.status} ${await res.text()}`);
    else mediaMigrated += 1;
  }
}

// ---- 3. snapshot hours → operating_hours ----
const restaurants = (await json(await api("/api/collections/restaurants/records?perPage=500"))).items ?? [];
let hoursMigrated = 0;
for (const r of restaurants) {
  const versions = (await json(await api(`/api/collections/profile_versions/records?filter=restaurant="${r.id}"&sort=-version&perPage=1`))).items ?? [];
  const latest = versions[0];
  const snapshotHours = latest?.snapshot?.hours;
  if (!Array.isArray(snapshotHours) || snapshotHours.length === 0) continue;
  const existing = (await json(await api(`/api/collections/operating_hours/records?filter=restaurant="${r.id}"&perPage=7`))).items ?? [];
  if (existing.length >= snapshotHours.length) continue; // already migrated
  for (const day of snapshotHours) {
    if (typeof day?.dayOfWeek !== "number") continue;
    const dup = existing.find((e) => Number(e.day_of_week) === day.dayOfWeek);
    const payload = {
      restaurant: r.id,
      day_of_week: day.dayOfWeek,
      open_time: String(day.openTime ?? "09:00").slice(0, 5),
      close_time: String(day.closeTime ?? "17:00").slice(0, 5),
      is_closed: Boolean(day.isClosed),
    };
    if (dup) {
      const res = await api(`/api/collections/operating_hours/records/${dup.id}`, { method: "PATCH", body: JSON.stringify(payload) });
      if (res.ok) hoursMigrated += 1;
    } else {
      const res = await api("/api/collections/operating_hours/records", { method: "POST", body: JSON.stringify(payload) });
      if (res.ok) hoursMigrated += 1;
    }
  }
}

console.log(
  `iteration-4 migration: menu items ${itemsMigrated}, media ${mediaMigrated}, hours rows ${hoursMigrated}`,
);
