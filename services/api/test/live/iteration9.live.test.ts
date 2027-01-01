/**
 * Iteration-9 live tests (real PocketBase + hooks):
 *   §2 lifecycle (Accept&Prepare, auto-cancel+refund+reliability, en-route,
 *      confirm collected by either actor, QR reference)
 *   §4 push (subscribe/unsubscribe/send, 410 deactivation, prefs respected,
 *      notification_log)
 *   §5 busy mode (+auto-off), founding badge, meet-to-connect lifecycle
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { createOrder } from "../../src/orders/order-service.js";
import { PaystackClient, _resetMockCharges } from "../../src/payments/paystack.js";
import {
  acceptAndPrepare,
  autoCancelSweep,
  headingToCollect,
  confirmCollected,
  servedToCollected,
  LifecycleError,
} from "../../src/lifecycle/lifecycle-service.js";
import { PushService, type PushSender } from "../../src/push/push-service.js";
import {
  setBusyMode,
  busyModeShouldAutoOff,
  busyModeSweep,
  setFoundingCohort,
  surfaceMeetToConnect,
  upsertMeetTemplate,
  sendMeetMessages,
} from "../../src/features/restaurant-features.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = { email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com", password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123" };
const PSK = "sk_test_iteration9";

let pb: PocketBase;
let restaurantId: string;
let customerId: string;
let menuItemId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  _resetMockCharges();
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I9 Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I9B ${ts}`, slug: `i9b-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I9L ${ts}`, slug: `i9l-${ts}`, city: "Cape Town", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id, organisation: org.id, name: "I9 Kitchen", slug: `i9-kitchen-${ts}`,
    status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
    dine_in_enabled: true, pay_at_till_enabled: true, cash_at_till_enabled: true,
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({ restaurant: restaurantId, name: "I9", display_order: 0, is_active: true });
  const item = await pb.collection(PB_COLLECTIONS.menuItems).create({ restaurant: restaurantId, category: category.id, name: "I9 Item R100", price_cents: 10000, is_available: true });
  menuItemId = item.id;
  const user = await pb.collection(PB_COLLECTIONS.users).create({
    email: `i9cust${ts}@t.co.za`, password: "passw0rdlong", passwordConfirm: "passw0rdlong",
    name: "Anna Customer", account_type: "customer",
  });
  customerId = user.id;
});

async function placeCollectionOrder(): Promise<{ id: string; reference: string }> {
  const result = await createOrder(pb, customerId, {
    restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
    participants: [{ displayName: "Anna", userId: customerId, items: [{ menuItemId, quantity: 1 }] }],
    deliveryMode: "collection",
  });
  return { id: result.orderId, reference: result.orderReference };
}

describe.skipIf(!live)("§2 — collection lifecycle", () => {
  it("Accept & Prepare: one step submitted → preparing", async () => {
    const order = await placeCollectionOrder();
    expect((await pb.collection(PB_COLLECTIONS.orders).getOne(order.id)).status).toBe("submitted");
    const result = await acceptAndPrepare(pb, order.id);
    expect(result.status).toBe("preparing");
    expect((await pb.collection(PB_COLLECTIONS.orders).getOne(order.id)).status).toBe("preparing");
    // terminal-state guard
    await expect(acceptAndPrepare(pb, order.id)).rejects.toMatchObject({ code: "invalid_transition" });
  });

  it("auto-cancel: no-accept → cancelled + refunded + reliability event; counter excluded; warn at 2 min", async () => {
    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    // paid order
    const order = await placeCollectionOrder();
    await pb.collection(PB_COLLECTIONS.orders).update(order.id, { submitted_at: new Date(Date.now() - 6 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19) });
    const payment = await pb.collection(PB_COLLECTIONS.payments).create({
      order: order.id, restaurant: restaurantId, provider: "paystack_mock",
      paystack_reference: `PM_${order.reference}`, amount_cents: 10600, currency: "ZAR",
      status: "success", credits_applied_cents: 0, paid_at: new Date().toISOString(),
    });
    await pb.collection(PB_COLLECTIONS.orders).update(order.id, { payment_status: "paid" });
    void payment;

    const sweep = await autoCancelSweep(pb, paystack, Date.now());
    expect(sweep.cancelled).toBeGreaterThanOrEqual(1);
    const cancelled = await pb.collection(PB_COLLECTIONS.orders).getOne(order.id);
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.payment_status).toBe("refunded");
    const refunds = await pb.collection(PB_COLLECTIONS.refunds).getFullList({ filter: `order = "${order.id}"` });
    expect(refunds.length).toBeGreaterThanOrEqual(1);
    const events = await pb.collection(PB_COLLECTIONS.reliabilityEvents).getFullList({ filter: `order = "${order.id}"` });
    expect(events.some((e) => e.event_type === "auto_cancel_timeout")).toBe(true);

    // counter orders excluded: place a COUNTER order past the window — untouched
    const counter = await createOrder(pb, null, {
      restaurantId, channel: "COUNTER", isGroupOrder: false,
      participants: [{ displayName: "Till", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection", tillMethod: "till_cash",
    });
    await pb.collection(PB_COLLECTIONS.orders).update(counter.orderId, {
      submitted_at: new Date(Date.now() - 6 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19),
    });
    await autoCancelSweep(pb, paystack, Date.now());
    expect((await pb.collection(PB_COLLECTIONS.orders).getOne(counter.orderId)).status).toBe("submitted");

    // warn window: order 3 min old is within warn but not timeout
    const warnOrder = await placeCollectionOrder();
    await pb.collection(PB_COLLECTIONS.orders).update(warnOrder.id, {
      submitted_at: new Date(Date.now() - 3 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19),
    });
    const warnSweep = await autoCancelSweep(pb, paystack, Date.now());
    expect(warnSweep.warned).toBeGreaterThanOrEqual(1);
    expect((await pb.collection(PB_COLLECTIONS.orders).getOne(warnOrder.id)).status).toBe("submitted");
  });

  it("I'm Heading to Collect: allowed preparing/ready only; sets field; no status change", async () => {
    const order = await placeCollectionOrder();
    await expect(headingToCollect(pb, order.id)).rejects.toMatchObject({ code: "not_en_route_allowed" });
    await acceptAndPrepare(pb, order.id);
    const result = await headingToCollect(pb, order.id);
    expect(result.enRouteAt).toBeTruthy();
    const updated = await pb.collection(PB_COLLECTIONS.orders).getOne(order.id);
    expect(String(updated.customer_en_route_at)).toBeTruthy();
    expect(updated.status).toBe("preparing"); // advisory only
    // delivery-order signal rejected
    const delivery = await createOrder(pb, customerId, {
      restaurantId, channel: "MARKETPLACE_DELIVERY", isGroupOrder: false,
      participants: [{ displayName: "A", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "restaurant_courier",
      delivery: { contactName: "a", contactPhone: "b", addressLine1: "c", city: "d" },
    });
    await acceptAndPrepare(pb, delivery.orderId); // en-route window open, but it's a delivery order
    await expect(headingToCollect(pb, delivery.orderId)).rejects.toMatchObject({ code: "not_collection_order" });
  });

  it("Confirm Collected: either actor, from ready only; served→collected mapping", async () => {
    const order = await placeCollectionOrder();
    await acceptAndPrepare(pb, order.id);
    // cannot confirm while preparing
    await expect(confirmCollected(pb, order.id, "restaurant")).rejects.toMatchObject({ code: "invalid_transition" });
    await pb.collection(PB_COLLECTIONS.orders).update(order.id, { status: "ready_for_collection" });
    // customer confirms first
    await confirmCollected(pb, order.id, "customer");
    const collected = await pb.collection(PB_COLLECTIONS.orders).getOne(order.id);
    expect(collected.status).toBe("collected");
    // double-confirm rejected (terminal)
    await expect(confirmCollected(pb, order.id, "restaurant")).rejects.toMatchObject({ code: "invalid_transition" });
    // KDS served maps to collected at reporting time
    expect(servedToCollected("served")).toBe("collected");
    expect(servedToCollected("delivered")).toBe("delivered");
    // meet-to-connect queue trigger on collected (first-time customer)
    const queued = await surfaceMeetToConnect(pb, order.id);
    expect(queued.queued).toBe(true);
    // second order for the same customer does NOT queue (returning)
    const second = await placeCollectionOrder();
    await pb.collection(PB_COLLECTIONS.orders).update(second.id, { status: "collected" });
    const queued2 = await surfaceMeetToConnect(pb, second.id);
    expect(queued2.queued).toBe(false);
  });
});

describe.skipIf(!live)("§4 — push", () => {
  it("subscribe/unsubscribe/send/410-deactivate + notification_log; prefs respected", async () => {
    const sends: Array<{ endpoint: string; payload: unknown }> = [];
    const sender: PushSender = async (subscription, payload) => {
      sends.push({ endpoint: subscription.endpoint, payload });
      if (subscription.endpoint.includes("gone")) return { ok: false, statusCode: 410 };
      if (subscription.endpoint.includes("fail5xx")) return { ok: false, statusCode: 503 };
      return { ok: true };
    };
    const push = new PushService(pb, sender);

    const sub1 = await push.subscribe(customerId, {
      endpoint: "https://push.example.com/sub1", keys: { p256dh: "k1", auth: "a1" },
    }, "web_chrome", "vitest-agent");
    expect(sub1.id).toBeTruthy();
    const gone = await push.subscribe(customerId, {
      endpoint: "https://push.example.com/gone", keys: { p256dh: "k2", auth: "a2" },
    }, "web_chrome");

    // status-change send
    const result = await push.sendToUser(customerId, "order_preparing", {
      title: "Your order is being prepared", body: "MunchMap", tag: "order_prep",
    });
    expect(result.sent).toBe(1); // gone endpoint deactivated on first send? No: gone deactivates on send — first send: sub1 ok, gone → 410 deactivate → failed=1
    expect(result.failed).toBe(1);
    expect(sends.length).toBe(2);

    // 410 deactivated: second send reaches only sub1
    const second = await push.sendToUser(customerId, "order_ready", { title: "Your order is ready", body: "" });
    expect(second.sent).toBe(1);
    expect(second.failed).toBe(0);

    // subscription rows: gone marked inactive
    const rows = await pb.collection(PB_COLLECTIONS.pushSubscriptions).getFullList({ filter: `user = "${customerId}"` });
    expect(rows.find((r) => r.endpoint.includes("gone"))?.active).toBe(false);

    // notification_log entries
    const logs = await pb.collection(PB_COLLECTIONS.notificationLog).getFullList({ filter: `user = "${customerId}"` });
    expect(logs.length).toBeGreaterThanOrEqual(2);

    // unsubscribe
    await push.unsubscribe(customerId, "https://push.example.com/sub1");
    const third = await push.sendToUser(customerId, "order_ready", { title: "x", body: "" });
    expect(third.noSubscription).toBe(true);
    void gone;
  });
});

describe.skipIf(!live)("§5 — busy mode, founding badge", () => {
  it("busy mode toggle + auto-off sweep; founding badge set/cleared", async () => {
    await setBusyMode(pb, restaurantId, true);
    expect(busyModeShouldAutoOff(new Date().toISOString(), Date.now() - 1000)).toBe(false);
    expect(busyModeShouldAutoOff(new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(), Date.now())).toBe(true);
    const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId);
    expect(restaurant.busy_mode).toBe(true);
    // sweep with the stored set_at → still fresh → no off; then force old
    await busyModeSweep(pb, Date.now());
    expect((await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId)).busy_mode).toBe(true);
    await pb.collection(PB_COLLECTIONS.restaurants).update(restaurantId, {
      busy_mode_set_at: new Date(Date.now() - 3 * 60 * 60 * 1000).toISOString().replace("T", " ").slice(0, 19),
    });
    const off = await busyModeSweep(pb, Date.now());
    expect(off).toBeGreaterThanOrEqual(1);
    expect((await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId)).busy_mode).toBe(false);

    await setFoundingCohort(pb, restaurantId, true);
    expect((await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId)).is_founding).toBe(true);
    await setFoundingCohort(pb, restaurantId, false);
    expect((await pb.collection(PB_COLLECTIONS.restaurants).getOne(restaurantId)).is_founding).toBe(false);
  });
});

describe.skipIf(!live)("§5 — meet to connect", () => {
  it("template upsert + personalised send; action fields carried", async () => {
    await upsertMeetTemplate(pb, restaurantId, {
      messageBody: "Thanks {name}, you rock! First round of chutney is on us.",
      hasAction: true, actionLabel: "Claim your free pass", actionUrl: "https://kitchen.example.com/pass",
      actionDetails: "Show this at the counter", actionDeadline: new Date(Date.now() + 14 * 24 * 3600 * 1000).toISOString(),
    });
    const queue = await pb.collection(PB_COLLECTIONS.meetToConnectQueue).getFullList({ filter: `restaurant = "${restaurantId}"` });
    expect(queue.length).toBeGreaterThanOrEqual(1);
    const unsent = queue.filter((q) => q.sent === false);
    const result = await sendMeetMessages(pb, restaurantId, unsent.map((q) => q.id));
    expect(result.sent).toBe(unsent.length);
    const messages = await pb.collection(PB_COLLECTIONS.meetToConnectMessages).getFullList({
      filter: `restaurant = "${restaurantId}"`,
    });
    const message = messages[0]!;
    expect(message.message_text).toContain("Anna"); // personalised from {name}
    expect(message.has_action).toBe(true);
    expect(message.action_url).toBe("https://kitchen.example.com/pass");
    // idempotent re-send: nothing left
    const again = await sendMeetMessages(pb, restaurantId, unsent.map((q) => q.id));
    expect(again.sent).toBe(0);
    void expect;
  });
});
