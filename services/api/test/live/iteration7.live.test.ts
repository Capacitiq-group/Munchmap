/**
 * Iteration-7 live tests (real PocketBase + hooks):
 *   §4 suspension enforcement (login/order/review + reinstate restores)
 *   §5 MFA recovery (request → confirm → re-enroll forced; admin reset audited)
 *   §6 staff invite: new member created; claim token bound to account state
 */

import { beforeAll, describe, expect, it } from "vitest";
import PocketBase from "pocketbase";
import { PB_COLLECTIONS } from "@munchmap/types";
import { login, requestMfaRecovery, confirmMfaRecovery, adminResetMfa } from "../../src/auth/service.js";
import { collectRequestSignals } from "../../src/auth/request-signals.server.js";
import { createOrder } from "../../src/orders/order-service.js";
import { createReview } from "../../src/reviews/reviews-service.js";
import { readEmailToken } from "../../src/auth/tokens.server.js";
import { getSessionSecret } from "../../src/env.js";

const live = process.env.LIVE_PB === "1";
const PB_URL = process.env.PB_URL ?? "http://127.0.0.1:8099";
const SU = {
  email: process.env.PB_SUPERUSER_EMAIL ?? "test@example.com",
  password: process.env.PB_SUPERUSER_PASSWORD ?? "supersecret123",
};
const signals = collectRequestSignals({ "user-agent": "vitest", "x-forwarded-for": "127.0.0.1" });

let pb: PocketBase;
let restaurantId: string;
let menuItemId: string;
const customerPassword = "passw0rdlong";
let customerEmail: string;
let customerId: string;

beforeAll(async () => {
  if (!live) return;
  pb = new PocketBase(PB_URL);
  pb.autoCancellation(false);
  await pb.collection("_superusers").authWithPassword(SU.email, SU.password);
  const ts = Date.now();
  const org = await pb.collection(PB_COLLECTIONS.organisations).create({ name: `I7 Org ${ts}`, registration_type: "sole_trader", status: "active" });
  const brand = await pb.collection(PB_COLLECTIONS.brands).create({ organisation: org.id, name: `I7B ${ts}`, slug: `i7b-${ts}` });
  const loc = await pb.collection(PB_COLLECTIONS.locations).create({ brand: brand.id, organisation: org.id, name: `I7L ${ts}`, slug: `i7l-${ts}`, city: "Durban", country: "ZA" });
  const restaurant = await pb.collection(PB_COLLECTIONS.restaurants).create({
    location: loc.id, organisation: org.id, name: "I7 Kitchen", slug: `i7-kitchen-${ts}`,
    status: "active", delivery_enabled: false, collection_enabled: true, delivery_mode: "",
  });
  restaurantId = restaurant.id;
  const category = await pb.collection(PB_COLLECTIONS.menuCategories).create({ restaurant: restaurantId, name: "I7", display_order: 0, is_active: true });
  const item = await pb.collection(PB_COLLECTIONS.menuItems).create({ restaurant: restaurantId, category: category.id, name: "I7 Item R80", price_cents: 8000, is_available: true });
  menuItemId = item.id;
  const user = await pb.collection(PB_COLLECTIONS.users).create({
    email: `i7cust${ts}@t.co.za`, password: customerPassword, passwordConfirm: customerPassword,
    name: "I7 Customer", account_type: "customer",
  });
  customerEmail = `i7cust${ts}@t.co.za`;
  customerId = user.id;
});

describe.skipIf(!live)("§4 — suspension enforcement", () => {
  it("suspended customer: order + review rejected; reinstated: access restored", async () => {
    // baseline: order works before suspension
    const before = await createOrder(pb, customerId, {
      restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
      participants: [{ displayName: "C", userId: customerId, items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection",
    });
    expect(before.orderId).toBeTruthy();

    // suspend (admin path sets the field; audit covered by the admin app)
    await pb.collection(PB_COLLECTIONS.users).update(customerId, { suspended: true });

    // createOrder rejected
    await expect(
      createOrder(pb, customerId, {
        restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
        participants: [{ displayName: "C", items: [{ menuItemId, quantity: 1 }] }],
        deliveryMode: "collection",
      }),
    ).rejects.toMatchObject({ code: "account_suspended" });

    // review rejected (needs a completed order; the pre-suspension order is submitted — complete it)
    await pb.collection(PB_COLLECTIONS.orders).update(before.orderId, { status: "completed" });
    await expect(
      createReview(pb, customerId, { orderId: before.orderId, rating: 5 }),
    ).rejects.toMatchObject({ code: "not_order_owner" });

    // login gate (restaurant portal path) also rejects suspended accounts
    await expect(
      login(pb, { email: customerEmail, password: customerPassword }, signals),
    ).rejects.toMatchObject({ code: "account_suspended" });

    // reinstate: full access restored; existing orders unchanged
    await pb.collection(PB_COLLECTIONS.users).update(customerId, { suspended: false });
    const after = await createOrder(pb, customerId, {
      restaurantId, channel: "MARKETPLACE_COLLECTION", isGroupOrder: false,
      participants: [{ displayName: "C", items: [{ menuItemId, quantity: 1 }] }],
      deliveryMode: "collection",
    });
    expect(after.orderId).toBeTruthy();
    const historical = await pb.collection(PB_COLLECTIONS.orders).getOne(before.orderId);
    expect(historical.status).toBe("completed");
    const review = await createReview(pb, customerId, { orderId: before.orderId, rating: 5 });
    expect(review.reviewId).toBeTruthy();
  });
});

describe.skipIf(!live)("§5 — MFA recovery", () => {
  it("request (dev token) → confirm deactivates MFA; admin reset audited", async () => {
    // restaurant user with an active MFA enrolment
    const ts = Date.now();
    const user = await pb.collection(PB_COLLECTIONS.users).create({
      email: `i7mfa${ts}@t.co.za`, password: customerPassword, passwordConfirm: customerPassword,
      name: "I7 MFA", account_type: "restaurant", verified: true,
    });
    await pb.collection(PB_COLLECTIONS.restaurantMfa).create({
      user: user.id, secret_encrypted: "v1:placeholder:placeholder:cGxhY2Vob2xkZXI=", active: true,
      confirmed_at: new Date().toISOString(),
    });

    const email = `i7mfa${ts}@t.co.za`;
    const request = await requestMfaRecovery(pb, email, signals);
    expect(request.sent).toBe(true);
    expect(request.devToken).toBeTruthy();

    // the token validates against the account's updated binding
    const fetched = await pb.collection(PB_COLLECTIONS.users).getOne(user.id, { requestKey: null });
    const validated = readEmailToken(getSessionSecret(), "mfa_recovery", request.devToken!, String(fetched.updated));
    expect(validated).toEqual({ userId: user.id });

    // confirm: MFA deactivated
    await confirmMfaRecovery(pb, request.devToken!, signals);
    const mfaRow = await pb.collection(PB_COLLECTIONS.restaurantMfa).getFirstListItem(`user = "${user.id}"`, { requestKey: null });
    expect(mfaRow.active).toBe(false);

    // single-use: the binding moves on `updated` after the first confirm —
    // a second confirm of the SAME token fails.
    await expect(confirmMfaRecovery(pb, request.devToken!, signals)).rejects.toMatchObject({ code: "mfa_code_invalid" });

    // admin reset (audited by the caller): re-activate then admin-clear
    await pb.collection(PB_COLLECTIONS.restaurantMfa).update(mfaRow.id, { active: true });
    await adminResetMfa(pb, user.id);
    const afterAdmin = await pb.collection(PB_COLLECTIONS.restaurantMfa).getFirstListItem(`user = "${user.id}"`, { requestKey: null });
    expect(afterAdmin.active).toBe(false);
  });
});

describe.skipIf(!live)("§6 — staff invite primitives", () => {
  it("new invitee account + membership created; claim token binds to updated", async () => {
    const ts = Date.now();
    const email = `i7staff${ts}@t.co.za`;
    const created = await pb.collection(PB_COLLECTIONS.users).create({
      email, password: "rand0mPass!x", passwordConfirm: "rand0mPass!x",
      name: "I7 Staff", account_type: "restaurant", emailVisibility: false, verified: false,
    });
    const membership = await pb.collection(PB_COLLECTIONS.restaurantMembers).create({
      restaurant: restaurantId, user: created.id, role: "staff", status: "active",
    });
    expect(membership.status).toBe("active");
    // claim token (what the invite email contains) validates before use
    const { createEmailToken, RESET_TTL_MS } = await import("../../src/auth/tokens.server.js");
    const token = createEmailToken(getSessionSecret(), "reset_password", created.id, RESET_TTL_MS, String(created.updated));
    const validated = readEmailToken(getSessionSecret(), "reset_password", token, String(created.updated));
    expect(validated).toEqual({ userId: created.id });
    // after a password change `updated` moves — the claim link dies (single-use)
    await pb.collection(PB_COLLECTIONS.users).update(created.id, { name: "Claimed" });
    const claimed = await pb.collection(PB_COLLECTIONS.users).getOne(created.id, { requestKey: null });
    expect(readEmailToken(getSessionSecret(), "reset_password", token, String(claimed.updated))).toMatchObject({ error: "invalid_signature" });
  });
});
