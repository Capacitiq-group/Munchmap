/**
 * Flow B — Counter order (live PocketBase).
 *
 * payment_collected_by = restaurant_counter, payment_method = till_cash
 * (restaurant flags enabled) → no fee_ledger charges, no Paystack payment,
 * no split; kitchen_ticket created; order readable in history; cancel by
 * restaurant touches no MunchMap refund path.
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";

import { PB_COLLECTIONS } from "@munchmap/types";
import { createOrder } from "../../src/orders/order-service.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};

let pb: PocketBase;
let restaurantId: string;
const menu: Record<string, string> = {};

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `FlowB Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `FBe ${ts}`, slug: `fbe-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `FLe ${ts}`, slug: `fle-${ts}`, city: "Durban", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id,
    organisation: org.id,
    name: "FlowB Counter",
    slug: `flowb-counter-${ts}`,
    status: "active",
    delivery_enabled: false,
    collection_enabled: true,
    delivery_mode: "",
    dine_in_enabled: true,
    pay_at_till_enabled: true,
    cash_at_till_enabled: true,
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({
    restaurant: restaurantId,
    name: "Counter",
    display_order: 0,
    is_active: true,
  });
  const item = await pb.collection(PB_COLLECTIONS.menuItems).create({
    restaurant: restaurantId,
    category: category.id,
    name: "Counter special R85",
    price_cents: 8500,
    is_available: true,
  });
  menu.item = item.id;
});

describe.skipIf(!live)("Flow B: counter order at the till", () => {
  it("till_cash order: no fees, no payment, kitchen ticket created", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "COUNTER",
      isGroupOrder: false,
      participants: [{ displayName: "Walk-in", items: [{ menuItemId: menu.item!, quantity: 2 }] }],
      deliveryMode: "collection",
      tillMethod: "till_cash",
    });

    expect(result.totals.feesTotalCents).toBe(0);
    expect(result.paystackSplit).toBeNull();
    // 2 × R85, paid at the till — not_required for MunchMap-side payment
    expect(result.totals.orderTotalCents).toBe(17000);
    expect(result.passThrough).toBeNull();

    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.payment_collected_by).toBe("restaurant_counter");
    expect(order.payment_method).toBe("till_cash");
    expect(order.payment_status).toBe("not_required");
    expect(order.order_total_cents).toBe(17000);

    // no charged fee ledger rows at all
    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}" && charged = true`,
    });
    expect(ledger).toHaveLength(0);
    // no payment records, no split
    const payments = await pb.collection(PB_COLLECTIONS.payments).getFullList({
      filter: `order = "${result.orderId}"`,
    });
    expect(payments).toHaveLength(0);

    // kitchen ticket created with the items snapshot
    const tickets = await pb.collection(PB_COLLECTIONS.kitchenTickets).getFullList({
      filter: `order = "${result.orderId}"`,
    });
    expect(tickets).toHaveLength(1);
    expect(tickets[0]!.status).toBe("queued");
    const snapshot = tickets[0]!.items_snapshot as Array<{ name: string; quantity: number }>;
    expect(snapshot).toHaveLength(1);
    expect(snapshot[0]).toMatchObject({ name: "Counter special R85", quantity: 2 });

    // order readable in history (member-scoped read rule verified indirectly
    // via superuser; the scoped rule is covered by live-rule-check)
    const history = await pb.collection(PB_COLLECTIONS.orders).getList(1, 5, {
      filter: `restaurant = "${restaurantId}"`,
      sort: "-created",
    });
    expect(history.items.some((o) => o.id === result.orderId)).toBe(true);
  });

  it("restaurant cancels a counter order: no MunchMap refund involvement", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "COUNTER",
      isGroupOrder: false,
      participants: [{ displayName: "Walk-in 2", items: [{ menuItemId: menu.item!, quantity: 1 }] }],
      deliveryMode: "collection",
      tillMethod: "till_card",
    });

    // restaurant cancels: status change only (financial fields immutable)
    await pb.collection(PB_COLLECTIONS.orders).update(result.orderId, { status: "cancelled" });
    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.status).toBe("cancelled");
    expect(order.payment_status).toBe("not_required");

    // no refunds rows, no payment_breakdowns — money never touched MunchMap
    const refunds = await pb.collection(PB_COLLECTIONS.refunds).getFullList({ filter: `order = "${result.orderId}"` });
    expect(refunds).toHaveLength(0);
    const breakdowns = await pb.collection(PB_COLLECTIONS.paymentBreakdowns).getFullList({ filter: `order = "${result.orderId}"` });
    expect(breakdowns).toHaveLength(0);
  });

  it("financial fields are immutable — hook blocks edits, adjustments are the path", async () => {
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "COUNTER",
      isGroupOrder: false,
      participants: [{ displayName: "Walk-in 3", items: [{ menuItemId: menu.item!, quantity: 1 }] }],
      deliveryMode: "collection",
      tillMethod: "till_cash",
    });

    // even a SUPERUSER cannot rewrite a financial field (PB hook)
    await expect(
      pb.collection(PB_COLLECTIONS.orders).update(result.orderId, { order_total_cents: 1 }),
    ).rejects.toThrow();

    // append-only ledgers cannot be edited
    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}" && fee_identifier = "RESTAURANT_COMMISSION"`,
    });
    await expect(
      pb.collection(PB_COLLECTIONS.feeLedger).update(ledger[0]!.id, { amount_cents: 500 }),
    ).rejects.toThrow();

    // the adjustment path works
    const { createOrderAdjustment } = await import("../../src/orders/order-service.js");
    const adj = await createOrderAdjustment(pb, {
      orderId: result.orderId,
      restaurantId,
      adjustmentType: "correction",
      amountCents: -500,
      reason: "till discount applied by manager",
      payload: { corrected_total_cents: 8000 },
    });
    expect(adj.adjustmentId).toBeTruthy();
  });
});
