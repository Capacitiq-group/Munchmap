/**
 * Iteration-8 live tests (real PocketBase + hooks):
 *   §2 card vaulting (save/list/charge-with-saved/decline/remove)
 *   §3 subscription webhooks (renewal paid/failed/disable + idempotency + amount check)
 *   §4 item-level voucher eligibility
 *   §5 promotion per-customer limits
 *   §7 budget lock concurrency
 */

import { beforeAll, describe, expect, it } from "vitest";
import { createHmac } from "node:crypto";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { createOrder } from "../../src/orders/order-service.js";
import { PaystackClient, _resetMockCharges, _setMockDecline } from "../../src/payments/paystack.js";
import { savePaymentMethod, listPaymentMethods, chargeWithSavedCard } from "../../src/vault/payment-methods.js";
import { processSubscriptionWebhook } from "../../src/payments/payment-service.js";
import { assertCreditBudgetAvailable, withBudgetLock, monthKeyFor, CreditBudgetPausedError } from "../../src/credits/credit-budget.js";
import { awardCredits } from "../../src/credits/credits-service.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = { email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com", password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123" };
const PSK = "sk_test_iteration8";

let pb: PocketBase;
let restaurantId: string;
let customerId: string;
let otherCustomerId: string;
let menuItemId: string;
let monthKey = "";

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  _resetMockCharges();
  monthKey = monthKeyFor();
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I8 Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I8B ${ts}`, slug: `i8b-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I8L ${ts}`, slug: `i8l-${ts}`, city: "Cape Town", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id, organisation: org.id, name: "I8 Kitchen", slug: `i8-kitchen-${ts}`,
    status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({ restaurant: restaurantId, name: "I8", display_order: 0, is_active: true });
  for (const [key, price] of [["big", 20000], ["small", 5000], ["mid", 8000]] as const) {
    await pb.collection(PB_COLLECTIONS.menuItems).create({ restaurant: restaurantId, category: category.id, name: `I8 ${key}`, price_cents: price, is_available: true });
  }
  const items = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null });
  menuItemId = items.find((i) => i.name === "I8 big")!.id;
  for (const i of [1, 2]) {
    const u = await pb.collection(PB_COLLECTIONS.users).create({
      email: `i8cust${i}${ts}@t.co.za`, password: "passw0rdlong", passwordConfirm: "passw0rdlong",
      name: `I8 C${i}`, account_type: "customer",
    });
    if (i === 1) customerId = u.id; else otherCustomerId = u.id;
  }
});

describe.skipIf(!live)("§2 — card vaulting", () => {
  it("saves authorization, lists, charges with saved card, decline handled, remove works, not-owner blocked", async () => {
    const saved = await savePaymentMethod(pb, {
      authorizationCode: `AUTH_${Date.now()}`, brand: "visa", last4: "4081",
      expMonth: "12", expYear: "2030", bin: "408408",
      customerEmail: "c@t.co.za", customerUserId: customerId,
    });
    expect(saved.id).toBeTruthy();
    const list = await listPaymentMethods(pb, customerId);
    expect(list.some((m) => m.id === saved.id && m.last4 === "4081")).toBe(true);

    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });
    const charge = await chargeWithSavedCard(pb, paystack, {
      customerId, paymentMethodId: saved.id, email: "c@t.co.za", amountCents: 29700, orderReference: "MM-I8-CHARGE",
    });
    expect(charge.feesCents).toBeGreaterThan(0);

    const row = await pb.collection(PB_COLLECTIONS.customerPaymentMethods).getOne(saved.id, { requestKey: null });
    _setMockDecline(String(row.authorization_code));
    await expect(
      chargeWithSavedCard(pb, paystack, {
        customerId, paymentMethodId: saved.id, email: "c@t.co.za", amountCents: 29700, orderReference: "MM-I8-DECLINE",
      }),
    ).rejects.toMatchObject({ code: "declined" });

    // not-owner cannot charge another customer's card
    await expect(
      chargeWithSavedCard(pb, paystack, {
        customerId: otherCustomerId, paymentMethodId: saved.id, email: "o@t.co.za", amountCents: 1000, orderReference: "MM-I8-X",
      }),
    ).rejects.toMatchObject({ code: "not_found" });

    // remove + list
    await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(saved.id, { status: "removed" });
    expect((await listPaymentMethods(pb, customerId)).some((m) => m.id === saved.id)).toBe(false);
    await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(saved.id, { status: "active" });
  });
});

describe.skipIf(!live)("§3 — subscription webhooks", () => {
  it("renewal paid → active; failure → grace; disable → cancelled; idempotent; amount checked", async () => {
    const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I8 SubOrg ${Date.now()}`, registration_type: "sole_trader", status: "active" });
    const sub = await pb.collection(PB_COLLECTIONS.subscriptions).create({
      organisation: org.id, plan_id: "starter", status: "past_due", billing_cycle: "monthly", price_cents: 39900, orders_disabled: false,
    });
    const paystack = new PaystackClient({ secretKey: PSK, baseUrl: "http://localhost:1", mock: true });

    const runId = Date.now();
    const body = (event: string, extra: Record<string, unknown>, id: number) =>
      Buffer.from(JSON.stringify({ event, id: `${runId}-${id}`, data: { ...extra, metadata: { type: "subscription", subscriptionId: sub.id } } }));
    const sign = (raw: Buffer) => createHmac("sha512", PSK).update(raw).digest("hex");

    // renewal paid
    const paidRaw = body("charge.success", { reference: `RENEW_${runId}`, amount: 39900 }, 1);
    const paid = await processSubscriptionWebhook(pb, paystack, paidRaw, sign(paidRaw));
    expect(paid.outcome).toBe("renewal_paid");
    const active = await pb.collection(PB_COLLECTIONS.subscriptions).getOne(sub.id);
    expect(active.status).toBe("active");

    // duplicate delivery ignored (same event id)
    const dup = await processSubscriptionWebhook(pb, paystack, paidRaw, sign(paidRaw));
    expect(dup.outcome).toBe("duplicate_ignored");

    // amount mismatch rejected
    const mismatchRaw = body("charge.success", { reference: `RENEW_BAD_${runId}`, amount: 999999 }, 2);
    const mismatch = await processSubscriptionWebhook(pb, paystack, mismatchRaw, sign(mismatchRaw));
    expect(mismatch.outcome).toBe("amount_mismatch_rejected");

    // failure → grace
    const failRaw = body("invoice.update", { payment_failed: true }, 3);
    const failed = await processSubscriptionWebhook(pb, paystack, failRaw, sign(failRaw));
    expect(failed.outcome).toBe("renewal_failed_grace");
    const graced = await pb.collection(PB_COLLECTIONS.subscriptions).getOne(sub.id);
    expect(graced.status).toBe("past_due");
    expect(String(graced.grace_ends_at)).toBeTruthy();

    // disable → cancelled
    const disableRaw = body("subscription.disable", {}, 4);
    const cancelled = await processSubscriptionWebhook(pb, paystack, disableRaw, sign(disableRaw));
    expect(cancelled.outcome).toBe("subscription_cancelled");
    const cancelledRow = await pb.collection(PB_COLLECTIONS.subscriptions).getOne(sub.id);
    expect(cancelledRow.status).toBe("cancelled");
  });
});

describe.skipIf(!live)("§4 — item-level voucher eligibility", () => {
  it("voucher with eligible_items discounts only those items; zero-eligible rejected", async () => {
    const items = await pb.collection(PB_COLLECTIONS.menuItems).getFullList({ filter: `restaurant = "${restaurantId}"`, requestKey: null });
    const big = items.find((i) => i.name === "I8 big")!;
    const small = items.find((i) => i.name === "I8 small")!;
    const mid = items.find((i) => i.name === "I8 mid")!;

    const voucher = await pb.collection(PB_COLLECTIONS.vouchers).create({
      code: `I8V${Date.now().toString(36).toUpperCase()}`, type: "discount", value_cents: 5000,
      status: "active", eligible_items: [big.id],
    });
    const result = await createOrder(pb, customerId, {
      restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
      participants: [{ displayName: "A", items: [{ menuItemId: big.id, quantity: 1 }, { menuItemId: small.id, quantity: 1 }] }],
      deliveryMode: "collection", discountCode: String(voucher.code),
    });
    expect(result.appliedDiscount).toMatchObject({ kind: "voucher", totalDiscountCents: 5000, eligibleSubtotalCents: 20000, ineligibleSubtotalCents: 5000 });
    expect(result.totals.foodSubtotalPostDiscountCents).toBe(20000);
    const applied = await pb.collection(PB_COLLECTIONS.discountsApplied).getFullList({ filter: `order = "${result.orderId}"` });
    expect(Number(applied[0]!.eligible_subtotal_cents)).toBe(20000);
    expect(Number(applied[0]!.ineligible_subtotal_cents)).toBe(5000);

    const miss = await pb.collection(PB_COLLECTIONS.vouchers).create({
      code: `I8M${Date.now().toString(36).toUpperCase()}`, type: "discount", value_cents: 1000,
      status: "active", eligible_items: [mid.id],
    });
    await expect(
      createOrder(pb, customerId, {
        restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
        participants: [{ displayName: "A", items: [{ menuItemId: big.id, quantity: 1 }, { menuItemId: small.id, quantity: 1 }] }],
        deliveryMode: "collection", discountCode: String(miss.code),
      }),
    ).rejects.toMatchObject({ code: "voucher_no_eligible_items" });
  });
});

describe.skipIf(!live)("§5 — promotion per-customer limits", () => {
  it("promotes up to limit; boundary enforced with clear error; other customers unaffected", async () => {
    const promo = await pb.collection(PB_COLLECTIONS.promotions).create({
      restaurant: restaurantId, name: "I8 Promo", code: `I8PC${Date.now().toString(36).toUpperCase()}`,
      discount_type: "fixed", fixed_amount_cents: 500, status: "active", per_customer_limit: 2,
    });
    for (let i = 0; i < 2; i++) {
      const result = await createOrder(pb, customerId, {
        restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
        participants: [{ displayName: "A", userId: customerId, items: [{ menuItemId, quantity: 1 }] }],
        deliveryMode: "collection", discountCode: String(promo.code),
      });
      expect(result.appliedDiscount?.kind).toBe("promotion");
    }
    await expect(
      createOrder(pb, customerId, {
        restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
        participants: [{ displayName: "A", items: [{ menuItemId, quantity: 1 }] }],
        deliveryMode: "collection", discountCode: String(promo.code),
      }),
    ).rejects.toMatchObject({ code: "promotion_per_customer_limit_reached" });
    const other = await createOrder(pb, otherCustomerId, {
      restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
      participants: [{ displayName: "B", userId: otherCustomerId, items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection", discountCode: String(promo.code),
    });
    expect(other.appliedDiscount?.kind).toBe("promotion");
  });
});

describe.skipIf(!live)("§7 — budget lock concurrency", () => {
  it("concurrent issuances never overshoot the cap (single-writer lock)", async () => {
    const { monthlyIssuedCreditsCents } = await import("../../src/credits/credit-budget.js");
    const issuedBefore = await monthlyIssuedCreditsCents(pb, monthKey);
    const config = { percentOfMrr: 0.05, floorCents: issuedBefore + 4 * 5000 };
    let issued = 0;
    let paused = 0;
    await Promise.all(
      Array.from({ length: 8 }, () =>
        withBudgetLock(async () => {
          try {
            await assertCreditBudgetAvailable(pb, 5000, config);
            await awardCredits(pb, { userId: customerId, source: "champion_credit", amountCents: 5000 });
            issued += 1;
          } catch (error) {
            if (error instanceof CreditBudgetPausedError) paused += 1;
            else throw error;
          }
        }),
      ),
    );
    expect(issued).toBe(4);
    expect(paused).toBe(4);
    expect(await monthlyIssuedCreditsCents(pb, monthKey)).toBe(issuedBefore + 20000);
  });
});
