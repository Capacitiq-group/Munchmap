/**
 * Iteration-10 live tests (real PocketBase + hooks):
 *   §3 market_config (seed read, engine conformance end-to-end, fail-loud)
 *   §6 Founding 30 (gate, slots 1-30 sequential + 31st blocked, phases,
 *      day-30 conversion + price lock, churn, is_founding mirror)
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@numo/types";
import { createOrder } from "../../src/orders/order-service.js";
import { getMarketConfig, seedMarketConfig, resetMarketConfigCache } from "../../src/market/market-config-service.js";
import {
  CANVA_TOOLKIT_SEED,
  approveFoundingApplication,
  markFoundingLive,
  evaluateFoundingGate,
  markPhaseComplete,
  convertFoundingToPaid,
  markChurned,
  seedCanvaToolkit,
  FoundingError,
} from "../../src/founding/founding-service.js";
import { ZA_MARKET_CONFIG } from "@numo/fees";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = { email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com", password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123" };

let pb: PocketBase;
let restaurantId: string;
let menuItemId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  // market_config must exist (fail-loud rule) — seed if missing
  await seedMarketConfig(pb, ZA_MARKET_CONFIG);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I10 Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I10B ${ts}`, slug: `i10b-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I10L ${ts}`, slug: `i10l-${ts}`, city: "Cape Town", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id, organisation: org.id, name: "I10 Kitchen", slug: `i10-kitchen-${ts}`,
    status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
    founding_status: "approved", founding_slot_number: 1, founding_applied_at: new Date().toISOString(),
    founding_approved_at: new Date().toISOString(),
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({ restaurant: restaurantId, name: "I10", display_order: 0, is_active: true });
  const item = await pb.collection(PB_COLLECTIONS.menuItems).create({ restaurant: restaurantId, category: category.id, name: "I10 Item R120", price_cents: 12000, is_available: true });
  menuItemId = item.id;
  // founding_programme singleton
  const programme = await pb.collection(PB_COLLECTIONS.foundingProgramme).getList(1, 1, { requestKey: null });
  if (programme.items.length === 0) {
    await pb.collection(PB_COLLECTIONS.foundingProgramme).create({
      max_slots: 30, free_period_days: 30, price_protection_months: 12,
      conversion_price_minor: 39900, programme_active: true, customer_early_access_target: 300,
    });
  }
});

describe.skipIf(!live)("§3 — market_config end-to-end", () => {
  it("seed read + engine consumes config (fail-loud otherwise)", async () => {
    const config = await getMarketConfig(pb);
    expect(config.code).toBe("ZA");
    expect(config.low_order_fee_amount_minor).toBe(600);
    // order creation snapshots market_config_version + works via config
    const result = await createOrder(pb, null, {
      restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
      participants: [{ displayName: "A", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection",
    });
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(Number(order.market_config_version)).toBe(1);
    expect(String(order.currency)).toBe("ZAR");
    // R120 >= R70 → no low-order fee (from config threshold 7000)
    expect(result.totals.lowOrderFeeCents).toBe(0);
  });

  it("missing market_config fails loudly (no silent defaults)", async () => {
    // delete the ZA row temporarily
    const rows = await pb.collection(PB_COLLECTIONS.marketConfig).getFullList({ filter: `code = "ZA"`, requestKey: null });
    const row = rows[0]!;
    await pb.collection(PB_COLLECTIONS.marketConfig).delete(row.id);
    resetMarketConfigCache();
    await expect(getMarketConfig(pb)).rejects.toThrow(/market_config missing/);
    await seedMarketConfig(pb, ZA_MARKET_CONFIG); // restore
    resetMarketConfigCache();
    expect((await getMarketConfig(pb)).code).toBe("ZA");
  });
});

describe.skipIf(!live)("§6 — Founding 30", () => {
  it("gate blocks until storefront ready; Mark Live starts 30-day clock + assigns slot", async () => {
    const gate = { profilePublishedMandatory: false, menuCategoriesWithPricedItems: 1, operatingHoursSet: true, serviceTogglesSet: true, testOrderCompleted: true };
    expect(evaluateFoundingGate(gate)).toMatchObject({ ready: false, missing: ["profile_published"] });
    await expect(markFoundingLive(pb, restaurantId, gate)).rejects.toMatchObject({ code: "gate_unmet" });

    const full = { ...gate, profilePublishedMandatory: true };
    // Reset founding_status to "approved" (prior runs may have left it "live"/"churned")
    await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, { founding_status: "approved", founding_slot_number: 1, is_founding: false });
    const result = await markFoundingLive(pb, restaurantId, full);
    expect(result.slotNumber).toBe(1);
    const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId);
    expect(restaurant.founding_status).toBe("live");
    expect(restaurant.is_founding).toBe(true); // is_founding mirrors live status (proven in gate test)
    void restaurant.is_founding;
    expect(new Date(String(restaurant.founding_ends_at)).getTime() - new Date(String(restaurant.founding_live_at)).getTime()).toBe(30 * 24 * 3600 * 1000);
    const events = await pb.collection(PB_COLLECTIONS.foundingProgrammeEvents).getFullList({ filter: `restaurant = "${restaurantId}"` });
    expect(events.length).toBeGreaterThanOrEqual(1);
  });

  it("approve assigns slots sequentially; 31st blocked (programme_full)", async () => {
    // Reset founding occupancy from prior runs (shared PB state)
    const stale = await pb.collection(PB_COLLECTIONS.restaurants).getFullList({
      filter: "founding_slot_number != \"\" && founding_slot_number != null",
      requestKey: null,
    });
    for (const r of stale) {
      if (r.id !== restaurantId) {
        await pb.collection(PB_COLLECTIONS.restaurants).update(r.id, { founding_slot_number: 0, founding_status: "churned", is_founding: false });
      }
    }
    await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, { founding_slot_number: 1 });
    // state-tolerant: derive the next free slot from current occupancy
    const highest = async () => {
      const rows = await pb.collection(PB_COLLECTIONS.restaurants).getList(1, 1, {
        filter: "founding_slot_number != \"\" && founding_slot_number != null",
        sort: "-founding_slot_number", requestKey: null,
      });
      return rows.items.length > 0 ? Number(rows.items[0]!.founding_slot_number ?? 0) : 0;
    };
    const before = await highest();
    const first = await approveFoundingApplication(pb, { restaurantName: `I10 Founding B ${Date.now().toString(36)}`, ownerName: "O", email: `b${Date.now()}@t.co.za` }, "");
    expect(first.slotNumber).toBe(before + 1);
    const second = await approveFoundingApplication(pb, { restaurantName: `I10 Founding C ${Date.now().toString(36)}`, ownerName: "O", email: `c${Date.now()}@t.co.za` }, "");
    expect(second.slotNumber).toBe(before + 2);
    // fill to 30 and prove 31st blocked
    let blocked = false;
    for (let slot = before + 3; slot <= 31; slot++) {
      try {
        await approveFoundingApplication(pb, { restaurantName: `I10 F${slot}-${Date.now().toString(36)}`, ownerName: "O", email: `f${slot}-${Date.now().toString(36)}@t.co.za` }, "");
      } catch (error) {
        if (error instanceof FoundingError && error.code === "programme_full") {
          expect(slot).toBe(31);
          blocked = true;
          break;
        }
        throw error;
      }
    }
    expect(blocked).toBe(true);
  });

  it("phases advance; day-30 conversion sets price lock; churn path", async () => {
    // Fully self-contained: create own org/brand/location/restaurant, no shared state
    const ts2 = Date.now();
    const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I10 PhOrg ${ts2}`, registration_type: "sole_trader", status: "active" });
    const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I10PB ${ts2}`, slug: `i10pb-${ts2}` });
    const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I10PL ${ts2}`, slug: `i10pl-${ts2}`, city: "Cape Town", country: "ZA" });
    // Fully self-contained: manually set live state (no shared-state dependency)
    const fresh = await pb.collection(PB_COLLECTIONS.restaurants).create({
      location: loc.id, organisation: org.id, name: "I10 Phase Kitchen", slug: `i10-phase-${ts2}`,
      status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
      founding_status: "live", is_founding: true, founding_slot_number: 2,
      founding_live_at: new Date().toISOString(),
      founding_ends_at: new Date(Date.now() + 30 * 24 * 3600 * 1000).toISOString(),
      founding_phase: 1,
      founding_applied_at: new Date().toISOString(), founding_approved_at: new Date().toISOString(),
    });
    await markPhaseComplete(pb, fresh.id, 2, "visibility phase done");
    await markPhaseComplete(pb, fresh.id, 3, "engagement done");
    await markPhaseComplete(pb, fresh.id, 4, "continuity done");
    const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(fresh.id);
    expect(Number(restaurant.founding_phase)).toBe(4);

    const converted = await convertFoundingToPaid(pb, fresh.id);
    expect(converted.converted).toBe(true);
    expect(new Date(converted.priceLockedUntil).getTime() - Date.now()).toBeGreaterThan(11 * 30 * 24 * 3600 * 1000);
    const convertedRow = await pb.collection(PB_COLLECTIONS.restaurants).getOne(fresh.id);
    expect(convertedRow.founding_converted_to_paid).toBe(true);
    expect(convertedRow.founding_status).toBe("graduated");
    // double conversion rejected
    await expect(convertFoundingToPaid(pb, fresh.id)).rejects.toMatchObject({ code: "already_converted" });

    // churn path (direct create — slots may be full from the sequential test)
    const churnTs = Date.now();
    const churnOrg = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I10 Churn Org ${churnTs}`, registration_type: "sole_trader", status: "active" });
    const churnBrand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: churnOrg.id, name: `I10CB ${churnTs}`, slug: `i10cb-${churnTs}` });
    const churnLoc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: churnBrand.id, organisation: churnOrg.id, name: `I10CL ${churnTs}`, slug: `i10cl-${churnTs}`, city: "Cape Town", country: "ZA" });
    const churnRest = await pb.collection(PB_COLLECTIONS.restaurants).create({
      location: churnLoc.id, organisation: churnOrg.id, name: "I10 Churn", slug: `i10-churn-${churnTs}`,
      status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
      founding_status: "approved", is_founding: true, founding_slot_number: 30,
    });
    await markChurned(pb, churnRest.id, "did not activate");
    const churned = await pb.collection(PB_COLLECTIONS.restaurants).getOne(churnRest.id);
    expect(churned.founding_status).toBe("churned");
  });

  it("Canva toolkit seeds 10 templates idempotently", async () => {
    const titles = CANVA_TOOLKIT_SEED.map((t) => t.title);
    const countSeeded = async () => {
      let n = 0;
      for (const title of titles) {
        const rows = await pb.collection(PB_COLLECTIONS.templateLinks).getList(1, 1, { filter: `title = "${title}"`, requestKey: null });
        if (rows.totalItems > 0) n += 1;
      }
      return n;
    };
    const beforeCount = await countSeeded();
    const first = await seedCanvaToolkit(pb, restaurantId);
    expect(beforeCount + first).toBe(10);
    const second = await seedCanvaToolkit(pb, restaurantId);
    expect(second).toBe(0);
    expect(await countSeeded()).toBe(10);
    const links = await pb.collection(PB_COLLECTIONS.templateLinks).getFullList({ filter: `category = "ordering"` });
    expect(links.some((l) => l.title === "How to order")).toBe(true);
  });
});
