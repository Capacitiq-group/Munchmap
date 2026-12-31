/**
 * Card vaulting via Paystack authorization codes (iteration-8 §2).
 * We never see raw card numbers: Paystack's hosted checkout / webhook returns
 * the authorization object and we store ONLY its metadata. The HMAC'd
 * fingerprint reused here is the same instrument fingerprint the anti-abuse
 * layer uses — no double storage of raw values.
 */

import { PB_COLLECTIONS } from "@munchmap/types";
import type PocketBase from "pocketbase";
import { fingerprintInstrument } from "../credits/credits-service.js";
import { PaystackClient, PaystackError } from "../payments/paystack.js";
import { randomBytes } from "node:crypto";

export class PaymentMethodError extends Error {
  constructor(
    public readonly code: "not_found" | "expired_card" | "insufficient_funds" | "declined" | "not_owner",
    message?: string,
  ) {
    super(message ?? code);
  }
}

export interface SavedAuthorization {
  authorizationCode: string;
  brand?: string;
  last4?: string;
  expMonth?: string;
  expYear?: string;
  bin?: string;
  customerEmail: string;
  customerUserId: string;
  restaurantId?: string;
}

/** Persists (or refreshes) a saved authorization after a successful payment. */
export async function savePaymentMethod(pb: PocketBase, auth: SavedAuthorization): Promise<{ id: string }> {
  const fingerprint = fingerprintInstrument({
    methodType: "card",
    provider: "paystack",
    rawValue: auth.authorizationCode,
  });
  const existing = await pb
    .collection(PB_COLLECTIONS.customerPaymentMethods)
    .getList(1, 1, { filter: `authorization_code = "${auth.authorizationCode}"`, requestKey: null });
  if (existing.items.length > 0) {
    await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(existing.items[0]!.id, {
      status: "active",
      last_used_at: new Date().toISOString(),
    });
    return { id: existing.items[0]!.id };
  }
  const record = await pb.collection(PB_COLLECTIONS.customerPaymentMethods).create({
    customer: auth.customerUserId,
    provider: "paystack",
    authorization_code: auth.authorizationCode,
    brand: auth.brand ?? "",
    last4: auth.last4 ?? "",
    exp_month: Number(auth.expMonth ?? 0) || undefined,
    exp_year: Number(auth.expYear ?? 0) || undefined,
    bin: auth.bin ?? "",
    is_default: false,
    card_fingerprint_hmac: fingerprint.hmac,
    status: "active",
  });
  return { id: record.id };
}

export async function listPaymentMethods(pb: PocketBase, customerId: string) {
  const rows = await pb
    .collection(PB_COLLECTIONS.customerPaymentMethods)
    .getFullList({
      filter: `customer = "${customerId}" && status = "active"`,
      sort: "-created",
      requestKey: null,
    });
  return rows.map((r) => ({
    id: r.id,
    brand: String(r.brand ?? ""),
    last4: String(r.last4 ?? ""),
    expMonth: Number(r.exp_month ?? 0),
    expYear: Number(r.exp_year ?? 0),
    isDefault: Boolean(r.is_default),
  }));
}

/** Token charge with a saved authorization; friendly decline mapping. */
export async function chargeWithSavedCard(
  pb: PocketBase,
  paystack: PaystackClient,
  input: {
    customerId: string;
    paymentMethodId: string;
    email: string;
    amountCents: number;
    orderReference: string;
  },
): Promise<{ reference: string; feesCents: number }> {
  const row = await pb
    .collection(PB_COLLECTIONS.customerPaymentMethods)
    .getOne(input.paymentMethodId, { requestKey: null })
    .catch(() => null);
  if (!row || String(row.customer) !== input.customerId || row.status !== "active") {
    throw new PaymentMethodError("not_found");
  }
  if (row.exp_year && row.exp_month) {
    const expiry = new Date(Number(row.exp_year), Number(row.exp_month), 1);
    if (expiry.getTime() < Date.now()) throw new PaymentMethodError("expired_card", "This card has expired — remove it and pay with a new card.");
  }
  const reference = `PM_${input.orderReference}_${randomBytes(4).toString("hex")}`;
  try {
    const result = await paystack.chargeAuthorization({
      email: input.email,
      amountCents: input.amountCents,
      currency: "ZAR",
      authorizationCode: String(row.authorization_code),
      reference,
      metadata: { type: "order", orderReference: input.orderReference },
    });
    await pb.collection(PB_COLLECTIONS.customerPaymentMethods).update(input.paymentMethodId, {
      last_used_at: new Date().toISOString(),
    });
    return { reference: result.reference, feesCents: result.feesCents };
  } catch (error) {
    if (error instanceof PaystackError) {
      const message = String((error.body as { message?: string })?.message ?? "");
      if (/insufficient/i.test(message)) throw new PaymentMethodError("insufficient_funds", "Your card was declined (insufficient funds). Try another card.");
      if (/expired/i.test(message)) throw new PaymentMethodError("expired_card", "This card has expired — remove it and pay with a new card.");
      throw new PaymentMethodError("declined", "Your card was declined. Try another card or pay with a new card.");
    }
    throw error;
  }
}

/** Captures the authorization from a successful hosted-checkout payment. */
export async function captureAuthorizationFromPayment(
  pb: PocketBase,
  paymentData: { authorization?: { authorization_code?: string; reusable?: boolean; last4?: string; brand?: string; exp_month?: string | number; exp_year?: string | number; bin?: string } },
  customerEmail: string,
  customerUserId: string,
): Promise<{ saved: boolean; id?: string }> {
  const auth = paymentData.authorization;
  if (!auth?.authorization_code || auth.reusable !== true) return { saved: false };
  const { id } = await savePaymentMethod(pb, {
    authorizationCode: String(auth.authorization_code),
    brand: auth.brand,
    last4: auth.last4,
    expMonth: auth.exp_month !== undefined ? String(auth.exp_month) : undefined,
    expYear: auth.exp_year !== undefined ? String(auth.exp_year) : undefined,
    bin: auth.bin,
    customerEmail,
    customerUserId,
  });
  return { saved: true, id };
}
