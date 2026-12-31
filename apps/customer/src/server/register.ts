/**
 * Customer registration server function.
 *
 * Sets the launch notification defaults (iteration 6 §B5): users
 * .email_order_updates = true, users.email_promotions = false.
 *
 * The users collection has NO public create rule (mass-assignment fix), so
 * account creation runs here with a superuser client. Referral codes are
 * PERMANENT and resolved to a referrer at signup; the welcome-credit
 * organic rule (referral code used => no welcome credit) is enforced
 * server-side by services/api credits rules, not here. No social login.
 */
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getPocketbaseEnv } from "@munchmap/api";
import { PB_COLLECTIONS, getSuperuserClient } from "@munchmap/types";

const inputSchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email().max(200),
  password: z.string().min(8).max(72),
  passwordConfirm: z.string().min(8).max(72),
  referralCode: z.string().max(16).optional(),
});

export type RegisterRequest = z.infer<typeof inputSchema>;

export interface RegisterOutcome {
  ok: boolean;
  message?: string;
  email?: string;
  referralTagged?: boolean;
}

function ownReferralCode(): string {
  // lowercase alnum, 8 chars — matches the users.referral_code pattern.
  const alphabet = "abcdefghijkmnpqrstuvwxyz23456789";
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  let out = "";
  for (const b of bytes) out += alphabet[b % alphabet.length];
  return out;
}

export const registerCustomerFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => inputSchema.parse(input))
  .handler(async ({ data }): Promise<RegisterOutcome> => {
    if (data.password !== data.passwordConfirm) {
      return { ok: false, message: "Passwords do not match." };
    }
    const env = getPocketbaseEnv();
    const pb = await getSuperuserClient(env);

    const existing = await pb.collection(PB_COLLECTIONS.users).getList(1, 1, {
      filter: `email = "${data.email.replace(/"/g, "")}"`,
      requestKey: null,
    });
    if (existing.items.length > 0) {
      return { ok: false, message: "That email is already registered." };
    }

    let referredBy = "";
    let referralTagged = false;
    if (data.referralCode) {
      const referrer = await pb.collection(PB_COLLECTIONS.users).getFirstListItem(
        `referral_code = "${data.referralCode.trim().toLowerCase()}"`,
        { requestKey: null },
      );
      if (!referrer) {
        return { ok: false, message: "Referral code not recognised." };
      }
      referredBy = referrer.id;
    }

    // referral_code is unique-indexed; retry on the (unlikely) collision.
    for (let attempt = 0; attempt < 5; attempt++) {
      try {
        const user = await pb.collection(PB_COLLECTIONS.users).create({
          email: data.email,
          password: data.password,
          passwordConfirm: data.password,
          name: data.name,
          account_type: "customer",
          emailVisibility: false,
          referral_code: ownReferralCode(),
          // Notification defaults (iteration 6 §B5): order updates ON,
          // promotions OFF — the account page toggles persist later.
          email_order_updates: true,
          email_promotions: false,
          ...(referredBy ? { referred_by: referredBy } : {}),
        });
        if (referredBy) {
          await pb.collection(PB_COLLECTIONS.referrals).create({
            referrer: referredBy,
            referred: user.id,
            code_snapshot: data.referralCode!.trim().toLowerCase(),
            status: "pending",
            referred_signup_at: new Date().toISOString(),
          });
          referralTagged = true;
        }
        return { ok: true, email: data.email, referralTagged };
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        if (message.includes("referral_code") && attempt < 4) continue;
        if (message.includes("email")) return { ok: false, message: "That email is already registered." };
        return { ok: false, message: "Could not create the account — try again." };
      }
    }
    return { ok: false, message: "Could not create the account — try again." };
  });
