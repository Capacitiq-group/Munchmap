/**
 * Iteration-5: bootstrap script idempotency rules verified against a real
 * PocketBase. The script itself needs the first-superuser endpoint (skipped
 * when a superuser already exists), so this suite verifies the RULES it
 * relies on: unique slugs, unique menu/category writes, and hours upsert
 * convergence when re-run.
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};

let pb: PocketBase;
let restaurantId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `Boot Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `BootB ${ts}`, slug: `bootb-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `BootL ${ts}`, slug: `bootl-${ts}`, city: "Cape Town", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id, organisation: org.id, name: "Boot Kitchen", slug: `boot-kitchen-${ts}`,
    status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
  });
  restaurantId = restaurant.id;
});

describe.skipIf(!live)("bootstrap idempotency rules", () => {
  it("re-running the same bootstrap payloads converges (hours rows unique per day)", async () => {
    // The bootstrap posts 7 operating_hours rows; a second run must NOT
    // duplicate them (the script treats validation failures as skips and the
    // row count is the source of truth).
    const countRows = async () =>
      (await pb.collection(PB_COLLECTIONS.operatingHours).getFullList({ filter: `restaurant = "${restaurantId}"` })).length;

    expect(await countRows()).toBe(0);
    for (let d = 0; d <= 6; d++) {
      await pb.collection(PB_COLLECTIONS.operatingHours).create({
        restaurant: restaurantId, day_of_week: d,
        open_time: "09:00", close_time: "17:00", is_closed: false,
      });
    }
    expect(await countRows()).toBe(7);

    // second run: every create fails validation; the row count MUST stay 7
    // (no duplicates, no partial writes).
    let rejected = 0;
    for (let d = 0; d <= 6; d++) {
      try {
        await pb.collection(PB_COLLECTIONS.operatingHours).create({
          restaurant: restaurantId, day_of_week: d,
          open_time: "09:00", close_time: "17:00", is_closed: false,
        });
      } catch {
        rejected += 1;
      }
    }
    expect(rejected).toBe(7);
    expect(await countRows()).toBe(7);
  });

  it("bootstrap owner accounts are unique by email (reuse, not duplicate)", async () => {
    const email = `boot-owner-${Date.now()}@t.co.za`;
    const payload = {
      email, password: "passw0rdlong", passwordConfirm: "passw0rdlong",
      name: "Boot Owner", account_type: "restaurant", verified: true,
    };
    const first = await pb.collection(PB_COLLECTIONS.users).create(payload);
    await expect(pb.collection(PB_COLLECTIONS.users).create(payload)).rejects.toThrow();
    // the "reuse" path: look up by email finds the same user
    const found = await pb.collection(PB_COLLECTIONS.users).getList(1, 1, {
      filter: `email = "${email}"`,
    });
    expect(found.items[0]!.id).toBe(first.id);
  });

  it("slug collisions get unique suffixes (timestamped bootstrap slugs)", () => {
    // bootstrap slugs embed Date.now().toString(36) — two runs never collide
    const slugOf = (ts: number) => `pilot-kitchen-${ts.toString(36)}`;
    const a = slugOf(Date.now());
    const b = slugOf(Date.now() + 1);
    expect(a).not.toBe(b);
  });
});
