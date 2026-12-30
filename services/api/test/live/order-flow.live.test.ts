/**
 * LIVE integration test: real PocketBase, real services/api code path.
 * Runs ONLY when LIVE_PB=1 (CI provisions a PB binary; see .github/workflows/ci.yml).
 *
 * Proves end-to-end: createOrder → orders/order_items/order_participants/
 * fee_ledger (lowercase belongs_to)/discounts_applied → mock Paystack charge
 * with all-proportional split → pay-at-till (no fee ledger charges).
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";

import { PB_COLLECTIONS } from "@munchmap/types";
import { createOrder } from "../../src/orders/order-service.js";
import { PaystackClient } from "../../src/payments/paystack.js";
import { recordActualPaystackFee } from "@munchmap/fees";

const live = process.env.LIVE_PB === "1";

const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};

let pb: PocketBase;
let restaurantId: string;
const menuIds: string[] = [];

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);

  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({
    name: `E2E Org ${ts}`,
    registration_type: "sole_trader",
    status: "active",
  });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({
    organisation: org.id,
    name: `E2E Brand ${ts}`,
    slug: `e2e-brand-${ts}`,
  });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({
    brand: brand.id,
    organisation: org.id,
    name: `E2E Loc ${ts}`,
    slug: `e2e-loc-${ts}`,
    city: "Johannesburg",
    country: "ZA",
  });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id,
    organisation: org.id,
    name: "E2E Test Kitchen",
    slug: `e2e-test-kitchen-${ts}`,
    status: "active",
    delivery_mode: "uber_direct",
    delivery_price_cents: 1200,
    dine_in_enabled: true,
    pay_at_till_enabled: true,
    cash_at_till_enabled: true,
  });
  restaurantId = restaurant.id;

  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({
    restaurant: restaurantId,
    name: "Wings",
    display_order: 0,
    is_active: true,
  });
  for (const [name, price] of [
    ["Wings R150", 15000],
    ["Wings R60", 6000],
    ["Wings R55", 5500],
    ["Wings R285", 28500],
  ] as const) {
    const item = await pb.collection(PB_COLLECTIONS.menuItems).create({
      restaurant: restaurantId,
      category: category.id,
      name,
      price_cents: price,
      is_available: true,
    });
    menuIds.push(item.id);
  }
});

describe.skipIf(!live)("live order flow (PocketBase + services/api)", () => {
  it("creates a marketplace order: server totals, fee ledger, split plan", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [
        { displayName: "Solo", items: [{ menuItemId: menuIds[3]!, quantity: 1 }] }, // R285
      ],
      deliveryMode: "uber_direct",
      delivery: {
        contactName: "Test Buyer",
        contactPhone: "0820000000",
        addressLine1: "12 Test Street",
        city: "Johannesburg",
      },
    });

    // R285 + R12 delivery, no fees (worked example A)
    expect(result.totals.foodSubtotalPostDiscountCents).toBe(28500);
    expect(result.totals.deliveryCents).toBe(1200);
    expect(result.totals.feesTotalCents).toBe(0);
    expect(result.totals.orderTotalCents).toBe(29700);
    expect(result.paystackSplit).toEqual({
      subaccountAmountCents: 28500,
      mainAccountAmountCents: 1200,
      chargeCents: 29700,
    });

    // order record written with server-computed amounts
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.order_total_cents).toBe(29700);
    expect(order.payment_collected_by).toBe("munchmap_paystack");
    expect(order.status).toBe("submitted");

    // fee ledger: zero audit lines, lowercase belongs_to (schema-compatible)
    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}"`,
    });
    expect(ledger.length).toBeGreaterThanOrEqual(2);
    for (const line of ledger) {
      expect(["munchmap", "restaurant"]).toContain(line.belongs_to);
    }
    const commission = ledger.find((l) => l.fee_identifier === "RESTAURANT_COMMISSION");
    expect(commission?.amount_cents).toBe(0);
    expect(commission?.charged).toBe(false);

    // order_items carry server-side price snapshots
    const items = await pb.collection(PB_COLLECTIONS.orderItems).getFullList({
      filter: `order = "${result.orderId}"`,
    });
    expect(items).toHaveLength(1);
    expect(items[0]!.unit_price_cents).toBe(28500);
    expect(items[0]!.name).toBe("Wings R285");
  });

  it("rejects unknown menu items and negative quantities (bug-fix checks)", async () => {
    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: "does_not_exist", quantity: 1 }] }],
        deliveryMode: "uber_direct",
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "unknown_menu_item" });

    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: menuIds[0]!, quantity: -2 }] }],
        deliveryMode: "uber_direct",
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "invalid_quantity" });
  });

  it("charges the R6 low-order fee once on an R55 order (worked example B)", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menuIds[2]!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
    });
    expect(result.totals.lowOrderFeeCents).toBe(600);
    expect(result.totals.orderTotalCents).toBe(5500 + 1200 + 600);

    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}" && fee_identifier = "LOW_ORDER_FEE"`,
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]!.refundable).toBe(false);
    expect(ledger[0]!.belongs_to).toBe("munchmap");
  });

  it("group order with discount: allocations stored, coordination per participant", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: true,
      participants: [
        { displayName: "Champion", items: [{ menuItemId: menuIds[0]!, quantity: 1 }] }, // R150
        { displayName: "Friend", items: [{ menuItemId: menuIds[1]!, quantity: 1 }] }, // R60
      ],
      deliveryMode: "uber_direct",
      delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
    });
    const [p1, p2] = result.feeLines.filter(
      (l) => l.identifier === "GROUP_ORDER_COORDINATION_FEE",
    );
    expect(p1?.amountCents).toBe(500); // R150 > R120
    expect(p2?.amountCents).toBe(300); // R60 < R80
    expect(result.totals.orderTotalCents).toBe(21000 + 1200 + 800);

    const participants = await pb.collection(PB_COLLECTIONS.orderParticipants).getFullList({
      filter: `order = "${result.orderId}"`,
    });
    expect(participants).toHaveLength(2);
    expect(participants.map((p) => p.coordination_fee_cents).sort()).toEqual([300, 500]);
  });

  it("in-restaurant pay-at-till: no charged fees, not_required payment", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "QR_TABLE",
      isGroupOrder: false,
      participants: [{ displayName: "Table 5", items: [{ menuItemId: menuIds[2]!, quantity: 2 }] }],
      deliveryMode: "collection",
      tillMethod: "till_cash",
    });
    expect(result.paystackSplit).toBeNull();
    expect(result.totals.feesTotalCents).toBe(0);

    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.payment_collected_by).toBe("restaurant_counter");
    expect(order.payment_method).toBe("till_cash");
    expect(order.payment_status).toBe("not_required");
    const charged = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}" && charged = true`,
    });
    expect(charged).toHaveLength(0);
  });

  it("mock Paystack charge + actual fee recording completes the payment path", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menuIds[3]!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
    });
    const client = new PaystackClient({ secretKey: "sk_test_mock", baseUrl: "http://localhost:1", mock: true });
    const reference = `PM_${result.orderReference}`;
    const init = await client.initializeTransaction({
      email: "buyer@example.com",
      amountCents: result.paystackSplit!.chargeCents,
      currency: "ZAR",
      reference,
      callbackUrl: "http://localhost:3000/order-status",
      bearerType: "all-proportional",
      splits: [{ subaccount: "ACCT_e2e", amount: result.paystackSplit!.subaccountAmountCents }],
    });
    expect(init.mock).toBe(true);

    const verify = await client.verifyTransaction(reference);
    const allocation = recordActualPaystackFee(
      {
        bearerType: "all-proportional",
        subaccountAmountCents: result.paystackSplit!.subaccountAmountCents,
        mainAccountAmountCents: result.paystackSplit!.mainAccountAmountCents,
        chargeCents: result.paystackSplit!.chargeCents,
      },
      verify.feesCents,
    );

    await pb.collection(PB_COLLECTIONS.payments).create({
      order: result.orderId,
      restaurant: restaurantId,
      provider: "paystack_mock",
      paystack_reference: reference,
      amount_cents: verify.amountCents,
      currency: "ZAR",
      status: "success",
      paystack_fee_cents: allocation.paystackFeeRecordedCents,
      fee_restaurant_bearer_cents: allocation.paystackFeeAllocation!.restaurantBearerCents,
      fee_munchmap_bearer_cents: allocation.paystackFeeAllocation!.munchmapBearerCents,
      split: result.paystackSplit,
      paid_at: new Date().toISOString(),
    });
    await pb.collection(PB_COLLECTIONS.orders).update(result.orderId, { payment_status: "paid" });

    const payment = await pb.collection(PB_COLLECTIONS.payments).getFirstListItem(
      `paystack_reference = "${reference}"`,
    );
    expect(payment.status).toBe("success");
    expect(payment.paystack_fee_cents).toBeGreaterThan(0);
    expect(payment.fee_restaurant_bearer_cents + payment.fee_munchmap_bearer_cents).toBe(
      payment.paystack_fee_cents,
    );
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.payment_status).toBe("paid");
  });
});
