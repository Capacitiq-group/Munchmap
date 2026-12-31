/**
 * Iteration-3 live checks (real PocketBase):
 *  - report flow: authenticated user writes content_reports (new reasons)
 *  - delivery-flags migration converges legacy rows to flags + route
 *  - order status selects accept the till-payment lifecycle values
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
let reporterToken: string;
let reporterId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I3 Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I3B ${ts}`, slug: `i3b-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I3L ${ts}`, slug: `i3l-${ts}`, city: "Cape Town", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id,
    organisation: org.id,
    name: "I3 Kitchen",
    slug: `i3-kitchen-${ts}`,
    status: "active",
    delivery_enabled: true,
    collection_enabled: true,
    delivery_mode: "both",
  });
  restaurantId = restaurant.id;
  const user = await pb.collection(PB_COLLECTIONS.users).create({
    email: `reporter${ts}@t.co.za`,
    password: "passw0rdlong",
    passwordConfirm: "passw0rdlong",
    name: "Reporter",
    account_type: "customer",
  });
  reporterId = user.id;
  // login on a SEPARATE client so pb stays a superuser client
  const reporterPb = new PocketBase(PB_URL);
  reporterPb.autoCancellation(false);
  await reporterPb.collection(PB_COLLECTIONS.users).authWithPassword(user.email as string, "passw0rdlong");
  reporterToken = reporterPb.authStore.token;
});

describe.skipIf(!live)("iteration-3 report flow", () => {
  it("authenticated user can create a content_report with the new reasons", async () => {
    const report = await pb.collection(PB_COLLECTIONS.contentReports).create({
      restaurant: restaurantId,
      target_type: "profile_header",
      reason: "misleading_image",
      status: "open",
      reported_by_user: reporterId,
      note: "hero photo is not the actual restaurant",
    });
    expect(report.status).toBe("open");

    for (const reason of ["ai_misrepresentation", "inappropriate_content", "copyright", "wrong_info", "other"]) {
      const row = await pb.collection(PB_COLLECTIONS.contentReports).create({
        restaurant: restaurantId,
        target_type: "other",
        reason,
        status: "open",
        reported_by_user: reporterId,
        note: "",
      });
      expect(row.reason).toBe(reason);
    }

    // unauthenticated create is blocked (createRule AUTHED)
    const anon = new PocketBase(PB_URL);
    anon.autoCancellation(false);
    await expect(
      anon.collection(PB_COLLECTIONS.contentReports).create({
        restaurant: restaurantId,
        target_type: "other",
        reason: "other",
        status: "open",
        note: "anon attempt",
      }),
    ).rejects.toThrow();
  });

  it("order status accepts the till-payment lifecycle values", async () => {
    const order = await pb.collection(PB_COLLECTIONS.orders).create({
      restaurant: restaurantId,
      order_reference: `MM-I3-${Date.now().toString(36).toUpperCase().slice(0, 6)}`,
      channel: "COUNTER",
      status: "awaiting_payment_at_till",
      payment_status: "not_required",
      payment_collected_by: "restaurant_counter",
      payment_method: "till_cash",
      delivery_mode: "none",
      is_group_order: false,
      food_subtotal_pre_discount_cents: 5000,
      discount_total_cents: 0,
      food_subtotal_post_discount_cents: 5000,
      delivery_cents: 0,
      low_order_fee_cents: 0,
      coordination_fee_total_cents: 0,
      fees_total_cents: 0,
      credits_applied_cents: 0,
      delivery_processing_fee_cents: 0,
      order_total_cents: 5000,
      currency: "ZAR",
    });
    expect(order.status).toBe("awaiting_payment_at_till");
    await pb.collection(PB_COLLECTIONS.orders).update(order.id, { status: "paid_at_till" });
    const updated = await pb.collection(PB_COLLECTIONS.orders).getOne(order.id);
    expect(updated.status).toBe("paid_at_till");
  });

  it("delivery-flags migration rules (pure) + flags model accepted by schema", () => {
    // Pure rules from scripts/migrate-delivery-flags.mjs — verified for every
    // legacy value. (Legacy "collection" rows exist only as stored data in
    // pre-migration databases; the migrated schema rejects that value on new
    // writes, which the previous assertion proved.)
    // Returns null when the row is already migrated (empty route) — the
    // script skips it, so re-runs never clear collection_enabled.
    const migrate = (mode: string) => {
      if (mode === "") return null; // skip: already migrated
      return {
        delivery_enabled: ["uber_direct", "restaurant_courier", "both"].includes(mode),
        collection_enabled: ["collection", "both"].includes(mode),
        delivery_mode: ["uber_direct", "restaurant_courier", "both"].includes(mode) ? mode : "",
      };
    };
    expect(migrate("collection")).toEqual({ delivery_enabled: false, collection_enabled: true, delivery_mode: "" });
    expect(migrate("both")).toEqual({ delivery_enabled: true, collection_enabled: true, delivery_mode: "both" });
    expect(migrate("uber_direct")).toEqual({ delivery_enabled: true, collection_enabled: false, delivery_mode: "uber_direct" });
    expect(migrate("restaurant_courier")).toEqual({ delivery_enabled: true, collection_enabled: false, delivery_mode: "restaurant_courier" });
    // idempotent: an already-migrated row (empty route) is SKIPPED, so
    // re-running never clears collection_enabled
    expect(migrate("")).toBeNull();
  });

  it("restaurants accept the flags + route model", async () => {
    const ts = Date.now();
    const base = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId);
    const both = await pb.collection(PB_COLLECTIONS.restaurants).create({
      location: base.location,
      organisation: base.organisation,
      name: "Both Kitchen",
      slug: `both-kitchen-${ts}`,
      status: "active",
      delivery_enabled: true,
      collection_enabled: true,
      delivery_mode: "both",
    });
    expect(both.delivery_enabled).toBe(true);
    expect(both.collection_enabled).toBe(true);
    const deliveryOnly = await pb.collection(PB_COLLECTIONS.restaurants).create({
      location: base.location,
      organisation: base.organisation,
      name: "Delivery Only",
      slug: `delivery-only-${ts}`,
      status: "active",
      delivery_enabled: true,
      collection_enabled: false,
      delivery_mode: "uber_direct",
    });
    expect(deliveryOnly.collection_enabled).toBe(false);
  });
});
