/**
 * Flow A — Marketplace delivery order (live PocketBase, mock Paystack/Uber).
 *
 * create order (Uber quote) → fee calc server-side → Paystack init (mock)
 * → webhook (valid + amount-mismatch) → payments + fee_ledger +
 * payment_breakdowns + delivery_jobs persisted → settlement consistent
 * → refund path post-settlement (clawback + non-refundable R6/coordination
 * rules + delivery refund per courier rules).
 */

import { beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import PocketBase from "pocketbase";

import { PB_COLLECTIONS } from "@numo/types";
import { createOrder } from "../../src/orders/order-service.js";
import { PaystackClient, _resetMockCharges } from "../../src/payments/paystack.js";
import {
  initializeOrderPayment,
  processChargeSuccessWebhook,
  refundOrderPayment,
  buildSplitFromOrder,
} from "../../src/payments/payment-service.js";
import { MockUberQuoteProvider, type UberQuote } from "../../src/delivery/uber-quotes.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};
const PSK = "sk_test_webhook_key_flow_a";

let pb: PocketBase;
let restaurantId: string;
let orgId = "";
let uber: MockUberQuoteProvider;
const menu: Record<string, string> = {};
let otherItem = { id: "" };

function quoteFor(feeCents: number, ttlMs = 15 * 60 * 1000): UberQuote {
  return {
    quote_id: `uber_q_${feeCents}_${Date.now().toString(36)}`,
    fee_cents: feeCents,
    eta_minutes: 35,
    expires_at: new Date(Date.now() + ttlMs).toISOString(),
    deliverable: true,
  };
}

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  _resetMockCharges();
  uber = new MockUberQuoteProvider();

  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({
    name: `FlowA Org ${ts}`,
    registration_type: "sole_trader",
    status: "active",
  });
  orgId = org.id;
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `FB ${ts}`, slug: `fb-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({
    brand: brand.id,
    organisation: org.id,
    name: `FL ${ts}`,
    slug: `fl-${ts}`,
    city: "Cape Town",
    country: "ZA",
  });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id,
    organisation: org.id,
    name: "FlowA Kitchen",
    slug: `flowa-kitchen-${ts}`,
    status: "active",
    delivery_enabled: true,
    collection_enabled: false,
    delivery_mode: "uber_direct",
    delivery_price_cents: 1200,
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({
    restaurant: restaurantId,
    name: "Menu",
    display_order: 0,
    is_active: true,
  });
  for (const [key, name, price] of [
    ["r285", "Platter R285", 28500],
    ["r55", "Snack R55", 5500],
    ["r150", "Combo R150", 15000],
    ["r60", "Side R60", 6000],
  ] as const) {
    const item = await pb.collection(PB_COLLECTIONS.menuItems).create({
      restaurant: restaurantId,
      category: category.id,
      name,
      price_cents: price,
      is_available: true,
    });
    menu[key] = item.id;
  }
  // Iteration-12 §4.1: a second restaurant with its own item — used to prove
  // mixed-restaurant checkout is rejected server-side.
  const otherRestaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    organisation: orgId,
    location: loc?.id ?? loc.id,
    name: "Other Kitchen (guard fixture)",
    slug: `other-kitchen-${Date.now().toString(36)}`,
    status: "active",
    delivery_enabled: true,
    collection_enabled: true,
    delivery_mode: "both",
  });
  const otherCategory = await pb.collection(PB_COLLECTIONS.menuCategories).create({
    restaurant: otherRestaurant.id,
    name: "Menu",
  });
  otherItem = await pb.collection(PB_COLLECTIONS.menuItems).create({
    restaurant: otherRestaurant.id,
    category: otherCategory.id,
    name: "Foreign R30",
    price_cents: 3000,
    is_available: true,
  });
  void otherRestaurant;
  void otherCategory;
});

describe.skipIf(!live)("Flow A: marketplace delivery (mock Uber quote)", () => {
  it("R285/R12 fixture: server totals incl. pass-through line, ledger lowercase", async () => {
    const q = quoteFor(1200);
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r285!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "Buyer", contactPhone: "0820000001", addressLine1: "1 Main Rd", city: "Cape Town" },
    });

    // T = 28500 + 0 fees + 1200 = 29700; F = floor((29700*0.029+100)*1.15) = 1105;
    // pass = floor(1105 * 1200/29700) = 44
    expect(result.totals.feesTotalCents).toBe(0);
    expect(result.totals.deliveryCents).toBe(1200);
    expect(result.totals.deliveryProcessingFeeCents).toBe(44);
    expect(result.totals.orderTotalCents).toBe(29700 + 44);
    expect(result.passThrough?.checkoutLineLabel).toBe("Payment processing fee (delivery)");
    expect(result.deliveryQuoteId).toBe(q.quote_id);

    const order = await pb.collection(PB_COLLECTIONS.orders).getOne(result.orderId);
    expect(order.delivery_processing_fee_cents).toBe(44);
    expect(order.order_total_cents).toBe(29744);
    expect(order.delivery_quote_id).toBe(q.quote_id);

    // reconstructed split matches the all-proportional model
    const split = buildSplitFromOrder(order as never);
    expect(split).toEqual({ subaccountAmountCents: 28500, mainAccountAmountCents: 1244, chargeCents: 29744 });

    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({ filter: `order = "${result.orderId}"` });
    const commission = ledger.find((l) => l.fee_identifier === "RESTAURANT_COMMISSION");
    expect(commission?.amount_cents).toBe(0);
    for (const line of ledger) expect(["numo", "restaurant"]).toContain(line.belongs_to);
    // pass-through is NOT in the fee ledger
    expect(ledger.some((l) => l.amount_cents === 44)).toBe(false);
  });

  it("R55/R12 fixture: R6 low-order fee + pass-through on the fee-bearing total", async () => {
    const q = quoteFor(1200);
    const result = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r55!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "B", contactPhone: "0820000002", addressLine1: "2 Main Rd", city: "Cape Town" },
    });
    // T = 5500+600+1200 = 7300; F = floor((7300*0.029+100)*1.15) = 358;
    // pass = floor(358*1200/7300) = 58
    expect(result.totals.lowOrderFeeCents).toBe(600);
    expect(result.totals.deliveryProcessingFeeCents).toBe(58);
    expect(result.totals.orderTotalCents).toBe(5500 + 1200 + 600 + 58);
    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${result.orderId}" && fee_identifier = "LOW_ORDER_FEE"`,
    });
    expect(ledger).toHaveLength(1);
    expect(ledger[0]!.refundable).toBe(false);
  });

  it("refuses to price Uber delivery without a live quote (flat path removed)", async () => {
    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: menu.r150!, quantity: 1 }] }],
        deliveryMode: "uber_direct",
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "delivery_quote_required" });

    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: menu.r150!, quantity: 1 }] }],
        deliveryMode: "uber_direct",
        deliveryQuote: quoteFor(1200, -1000), // expired
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "quote_expired" });

    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: menu.r150!, quantity: 1 }] }],
        deliveryMode: "uber_direct",
        deliveryQuote: { ...quoteFor(1200), deliverable: false },
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "delivery_unavailable" });

    // mock provider with no injected quote refuses outright (locked behaviour)
    await expect(uber.quote({ pickupAddress: "a", dropoffAddress: "b" })).rejects.toMatchObject({ code: "no_live_quote" });
  });

  it("unknown menu items and negative quantities still rejected", async () => {
    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: "ghost_item", quantity: 1 }] }],
        deliveryMode: "uber_direct",
        deliveryQuote: quoteFor(1200),
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "unknown_menu_item" });

    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [{ displayName: "X", items: [{ menuItemId: menu.r150!, quantity: -2 }] }],
        deliveryMode: "uber_direct",
        deliveryQuote: quoteFor(1200),
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "invalid_quantity" });

    // Iteration-12 §4.1: MIXED-RESTAURANT CHECKOUT IS IMPOSSIBLE — items from
    // another restaurant resolve as unknown (menu resolution is scoped to
    // `restaurant = restaurantId`), so one order can never span two kitchens.
    await expect(
      createOrder(pb, null, {
        restaurantId,
        channel: "MARKETPLACE_DELIVERY",
        isGroupOrder: false,
        participants: [
          { displayName: "X", items: [{ menuItemId: otherItem.id, quantity: 2 }] },
        ],
        deliveryMode: "uber_direct",
        deliveryQuote: quoteFor(1200),
        delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
      }),
    ).rejects.toMatchObject({ code: "unknown_menu_item" });
  });

  it("init → webhook → payments/breakdowns/delivery_jobs persisted; order paid", async () => {
    const q = quoteFor(1200);
    const created = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r285!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "Buyer", contactPhone: "0820000003", addressLine1: "9 Main Rd", city: "Cape Town" },
    });
    const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId)) as never;
    const orderTotal = created.totals.orderTotalCents;

    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    const init = await initializeOrderPayment(pb, paystack, order as never, {
      customerEmail: "buyer@example.com",
      callbackUrl: "http://localhost:3000/order-status",
      restaurantSubaccountCode: "ACCT_flowa",
    });
    expect(init.split.chargeCents).toBe(orderTotal);
    expect(init.mock).toBe(true);

    // delivery job persisted with the quote lifecycle
    const job = await pb.collection(PB_COLLECTIONS.deliveryJobs).create({
      order: created.orderId,
      restaurant: restaurantId,
      restaurant_ref: restaurantId,
      provider: "uber_direct",
      status: "quoted",
      quote_cents: q.fee_cents,
      provider_quote_id: q.quote_id,
      quote_expires_at: q.expires_at,
      quote_eta_minutes: q.eta_minutes,
      cost_cents: 1050, // actual Uber cost recorded separately (NUMO cost)
      customer_delivery_cents: 1200,
    });
    expect(job.provider_quote_id).toBe(q.quote_id);

    // valid webhook
    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: init.reference, amount: init.split.chargeCents } }));
    const sig = createHmac("sha512", PSK).update(raw).digest("hex");
    const outcome = await processChargeSuccessWebhook(pb, paystack, raw, sig);
    expect(outcome.handled).toBe("charge_success");
    if (outcome.handled !== "charge_success") return;
    expect(outcome.actualFeeCents).toBeGreaterThan(0);

    const payment = await pb.collection(PB_COLLECTIONS.payments).getOne(outcome.paymentId);
    expect(payment.status).toBe("success");
    expect(payment.paystack_fee_cents).toBe(outcome.actualFeeCents);
    expect(
      Number(payment.fee_restaurant_bearer_cents) + Number(payment.fee_numo_bearer_cents),
    ).toBe(outcome.actualFeeCents);

    const updatedOrder = await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId);
    expect(updatedOrder.payment_status).toBe("paid");

    // breakdowns: all legs persisted incl. pass-through fields
    const legs = await pb.collection(PB_COLLECTIONS.paymentBreakdowns).getFullList({
      filter: `order = "${created.orderId}"`,
    });
    const legNames = legs.map((l) => l.leg);
    for (const expected of ["restaurant_food", "numo_delivery", "numo_fees", "card_amount", "paystack_fee_restaurant", "paystack_fee_numo", "delivery_processing_pass_through"]) {
      expect(legNames).toContain(expected);
    }
    const pass = legs.find((l) => l.leg === "delivery_processing_pass_through")!;
    expect(pass.processing_fee_pass_through_scope).toBe("delivery_only");
    expect(pass.processing_fee_delivery_calculated_cents).toBe(44);
    expect(pass.delivery_processing_fee_customer_cents).toBe(44);
    expect(pass.pass_through_disclosure_version).toBe("2026-12-31.1");
    // variance recorded vs the estimate
    expect(pass.processing_fee_delivery_variance_cents).toBe(
      Number(pass.processing_fee_delivery_actual_cents) - 44,
    );
    // NOT in fee_ledger
    const ledger = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({ filter: `order = "${created.orderId}"` });
    expect(ledger.some((l) => l.fee_identifier.includes("PASS") || l.amount_cents === 44)).toBe(false);
  });

  it("webhook amount mismatch is rejected BEFORE writing success", async () => {
    const q = quoteFor(1200);
    const created = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r60!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "B", contactPhone: "082", addressLine1: "x", city: "y" },
    });
    const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId)) as never;
    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    const init = await initializeOrderPayment(pb, paystack, order as never, {
      customerEmail: "b@example.com",
      callbackUrl: "http://localhost:3000",
    });

    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: init.reference, amount: 999999 } }));
    const sig = createHmac("sha512", PSK).update(raw).digest("hex");
    const outcome = await processChargeSuccessWebhook(pb, paystack, raw, sig);
    expect(outcome).toMatchObject({ handled: "amount_mismatch_rejected", expectedCents: init.split.chargeCents, receivedCents: 999999 });

    const payment = await pb.collection(PB_COLLECTIONS.payments).getOne((outcome as { paymentId: string }).paymentId);
    expect(payment.status).toBe("failed");
    const orderAfter = await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId);
    expect(orderAfter.payment_status).toBe("unpaid");
  });

  it("refund post-settlement: clawback record; R6/coordination/pass-through rules enforced", async () => {
    const q = quoteFor(1200);
    const created = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r55!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "B", contactPhone: "082", addressLine1: "x", city: "y" },
    });
    const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId)) as never;
    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    const init = await initializeOrderPayment(pb, paystack, order as never, {
      customerEmail: "b@example.com",
      callbackUrl: "http://localhost:3000",
    });
    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: init.reference, amount: init.split.chargeCents } }));
    await processChargeSuccessWebhook(pb, paystack, raw, createHmac("sha512", PSK).update(raw).digest("hex"));

    // customer-initiated, DELIVERED: food only. R6 non-refundable, delivery
    // completed → kept, pass-through non-refundable.
    const refund1 = await refundOrderPayment(pb, paystack, {
      orderId: created.orderId,
      cause: "customer_initiated",
      initiatedBy: "",
      settled: true, // post-settlement → clawback
      delivered: true,
    });
    expect(refund1.mechanism).toBe("clawback");
    expect(refund1.refundedCents).toBe(5500);
    expect(refund1.feeAdjustmentCents).toBe(0);
    expect(refund1.clawbackAdjustmentId).toBeTruthy();

    const adjustment = await pb.collection(PB_COLLECTIONS.orderAdjustments).getOne(refund1.clawbackAdjustmentId!);
    expect(adjustment.adjustment_type).toBe("refund");
    expect(adjustment.amount_cents).toBe(-5500);
    expect(adjustment.payload.mechanism).toBe("clawback");

    const refundRow = await pb.collection(PB_COLLECTIONS.refunds).getOne(refund1.refundId);
    expect(refundRow.mechanism).toBe("clawback");
    expect(refundRow.status).toBe("processed");

    // no R6 adjustment row was written
    const r6Adjustments = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${created.orderId}" && fee_identifier = "LOW_ORDER_FEE" && source = "adjustment"`,
    });
    expect(r6Adjustments).toHaveLength(0);
  });

  it("restaurant cancellation refunds refundable lines (R6 + delivery), passes through none", async () => {
    const q = quoteFor(1200);
    const created = await createOrder(pb, null, {
      restaurantId,
      channel: "MARKETPLACE_DELIVERY",
      isGroupOrder: false,
      participants: [{ displayName: "Solo", items: [{ menuItemId: menu.r55!, quantity: 1 }] }],
      deliveryMode: "uber_direct",
      deliveryQuote: q,
      delivery: { contactName: "B", contactPhone: "082", addressLine1: "x", city: "y" },
    });
    const order = (await pb.collection(PB_COLLECTIONS.orders).getOne(created.orderId)) as never;
    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    const init = await initializeOrderPayment(pb, paystack, order as never, {
      customerEmail: "b@example.com",
      callbackUrl: "http://localhost:3000",
    });
    const raw = Buffer.from(JSON.stringify({ event: "charge.success", data: { reference: init.reference, amount: init.split.chargeCents } }));
    await processChargeSuccessWebhook(pb, paystack, raw, createHmac("sha512", PSK).update(raw).digest("hex"));

    const refund = await refundOrderPayment(pb, paystack, {
      orderId: created.orderId,
      cause: "restaurant_cancellation",
      initiatedBy: "",
      settled: false, // pre-settlement → paystack_refund
      delivered: false,
    });
    // food 5500 + delivery 1200 (cancelled before dispatch) + R6 600; pass-through 0
    expect(refund.refundedCents).toBe(7300);
    expect(refund.mechanism).toBe("paystack_refund");
    expect(refund.feeAdjustmentCents).toBe(600); // R6 refundable on restaurant cancellation

    // fee_ledger adjustment row exists for R6
    const r6Adjustments = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${created.orderId}" && fee_identifier = "LOW_ORDER_FEE" && source = "adjustment"`,
    });
    expect(r6Adjustments).toHaveLength(1);
    expect(r6Adjustments[0]!.amount_cents).toBe(-600);

    // original R6 ledger row untouched (append-only)
    const originalR6 = await pb.collection(PB_COLLECTIONS.feeLedger).getFullList({
      filter: `order = "${created.orderId}" && fee_identifier = "LOW_ORDER_FEE" && source = "order_submission"`,
    });
    expect(originalR6).toHaveLength(1);
    expect(originalR6[0]!.amount_cents).toBe(600);
  });
});
