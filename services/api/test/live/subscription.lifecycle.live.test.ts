/**
 * Starter subscription billing (live PocketBase, mock Paystack billing).
 *
 * trial (14d) → charge → renewal failure → past_due → grace (orders allowed,
 * warnings) → disable after grace → NEW orders blocked → reactivate →
 * cancel (access until period end; history read-only).
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";

import { PB_COLLECTIONS } from "@munchmap/types";
import {
  startTrial,
  chargeSubscription,
  markRenewalFailed,
  disableAfterGrace,
  reactivateSubscription,
  cancelSubscription,
  areNewOrdersDisabled,
} from "../../src/subscriptions/subscription-service.js";
import { createOrder } from "../../src/orders/order-service.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};

let pb: PocketBase;
let orgId: string;
let restaurantId: string;
let menuItemId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `SubOrg ${ts}`, registration_type: "registered_business", status: "active" });
  orgId = org.id;
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `SubB ${ts}`, slug: `subb-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `SubL ${ts}`, slug: `subl-${ts}`, city: "Gqeberha", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id,
    organisation: org.id,
    name: "Sub Kitchen",
    slug: `sub-kitchen-${ts}`,
    status: "active",
    delivery_enabled: false,
    collection_enabled: true,
    delivery_mode: "",
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({ restaurant: restaurantId, name: "Sub", display_order: 0, is_active: true });
  const item = await pb.collection(PB_COLLECTIONS.menuItems).create({
    restaurant: restaurantId,
    category: category.id,
    name: "Sub item R90",
    price_cents: 9000,
    is_available: true,
  });
  menuItemId = item.id;
});

describe.skipIf(!live)("Starter subscription lifecycle (org-anchored)", () => {
  it("trial → charge → failed renewal → grace → disabled → reactivate → cancel", async () => {
    // 1. trial: 14 days, monthly in advance, Starter R399
    const trial = await startTrial(pb, { organisationId: orgId, restaurantId, planId: "starter" });
    expect(trial.status).toBe("trial");
    expect(trial.price_cents).toBe(39900);
    expect(trial.organisation).toBe(orgId);
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(false);
    const trialEnd = new Date(String(trial.trial_ends_at)).getTime();
    expect(trialEnd - Date.now()).toBeGreaterThan(13 * 24 * 3600 * 1000);

    // intake works during trial
    const duringTrial = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_COLLECTION",
      isGroupOrder: false,
      participants: [{ displayName: "t", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection",
    });
    expect(duringTrial.totals.orderTotalCents).toBe(9000); // R90 food >= R70: no low-order fee

    // 2. successful charge → active, one month in advance
    const active = await chargeSubscription(pb, null, trial.id); // null paystack = mock billing
    expect(active.status).toBe("active");
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(false);
    const periodEnd = new Date(String(active.current_period_end)).getTime();
    expect(periodEnd - Date.now()).toBeGreaterThan(29 * 24 * 3600 * 1000);

    // 3. renewal failure → past_due; grace window opens; orders STILL allowed
    const pastDue = await markRenewalFailed(pb, trial.id);
    expect(pastDue.status).toBe("past_due");
    expect(pastDue.orders_disabled).toBe(false);
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(false);

    // 4. grace expires (simulate 8 days passing) → orders disabled until payment
    const expired = await disableAfterGrace(pb, trial.id, Date.now() + 8 * 24 * 3600 * 1000);
    expect(expired.status).toBe("expired");
    expect(expired.orders_disabled).toBe(true);
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(true);

    // new orders BLOCKED after grace
    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_COLLECTION",
        isGroupOrder: false,
        participants: [{ displayName: "blocked", items: [{ menuItemId, quantity: 1 }] }],
        deliveryMode: "collection",
      }),
    ).rejects.toMatchObject({ code: "subscription_orders_disabled" });

    // historical orders remain READABLE (never held hostage)
    const history = await pb.collection(PB_COLLECTIONS.orders).getList(1, 5, {
      filter: `restaurant = "${restaurantId}"`,
    });
    expect(history.items.length).toBeGreaterThanOrEqual(1);

    // 5. reactivation restores access immediately
    const reactivated = await reactivateSubscription(pb, trial.id);
    expect(reactivated.status).toBe("active");
    expect(reactivated.orders_disabled).toBe(false);
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(false);
    const afterReactivation = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_COLLECTION",
      isGroupOrder: false,
      participants: [{ displayName: "back", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection",
    });
    expect(afterReactivation.orderId).toBeTruthy();

    // 6. cancellation: access until the paid period ends; history read-only
    const cancelled = await cancelSubscription(pb, trial.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancel_at_period_end).toBe(true);
    expect(await areNewOrdersDisabled(pb, orgId)).toBe(false); // paid period continues
    const historyAfter = await pb.collection(PB_COLLECTIONS.orders).getList(1, 5, {
      filter: `restaurant = "${restaurantId}"`,
    });
    expect(historyAfter.items.length).toBeGreaterThanOrEqual(2);
  });
});
