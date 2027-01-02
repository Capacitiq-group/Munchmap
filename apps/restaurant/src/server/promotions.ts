/**
 * Promotions server functions (iteration 6).
 *
 * HONESTY CONTRACT (iteration-6 §8): vouchers are PLATFORM instruments
 * (NUMO-issued, redeemable at checkout) — the restaurant app NEVER
 * creates voucher rows. What restaurants create here are restaurant-funded
 * promotions scoped to their own restaurant only (promotions collection).
 * Discount types are percentage ("Percent off") and fixed ("Fixed off") ONLY
 * — item-level promotions (BOGO / free item) don't exist yet and nothing in
 * this file should pretend otherwise.
 *
 * per_customer_limit: backend enforcement for promotions is DEFERRED (it is
 * enforced for platform vouchers). The field is recorded as-is; nothing here
 * or in the UI may claim it enforces.
 *
 * Auth model: promotions create/update/delete rules are exactly the OWNER
 * guard, so writes go through the user's own token (a non-owner member gets
 * a clean "forbidden"); the list rule is also owner-only, so the read runs
 * on the superuser client after the session + membership guard to let
 * managers VIEW the list (server fn decides who sees what; rules still
 * decide who writes).
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import { requireCapability, GuardError, fnError, fnOk, num, requireMembership, str, toFnError } from "./fn-kit.js";
import { buildPromotionPayload, PROMOTION_STATUSES, type PromotionInput } from "../lib/promotions-logic.js";
import type { FnResult, PromotionDto, PromotionsListDto, SavePromotionDto } from "../lib/api-types.js";

function toDto(row: Record<string, unknown>, id: string): PromotionDto {
  return {
    id,
    name: str(row, "name"),
    code: str(row, "code"),
    discountType: str(row, "discount_type") === "fixed" ? "fixed" : "percentage",
    percentageBps: num(row, "percentage_bps"),
    fixedAmountCents: num(row, "fixed_amount_cents"),
    maxDiscountAmountCents: num(row, "max_discount_amount_cents"),
    minFoodSubtotalCents: num(row, "min_food_subtotal_cents"),
    usageLimit: num(row, "usage_limit"),
    // Recorded only in this release — enforcement is deferred for promotions.
    perCustomerLimit: num(row, "per_customer_limit"),
    status: str(row, "status"),
    redemptionCount: num(row, "redemption_count"),
  };
}

export const promotionsListFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<FnResult<PromotionsListDto>> => {
    try {
      const guard = await requireCapability("promotions");
      const rows = await guard.suPb
        .collection(PB_COLLECTIONS.promotions)
        .getFullList({
          filter: `restaurant = "${guard.restaurantId}"`,
          sort: "-created",
          requestKey: null,
        });
      return fnOk({ promotions: rows.map((row) => toDto(row as unknown as Record<string, unknown>, row.id)) });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

export const savePromotionFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as ({ promotionId?: string } & PromotionInput))
  .handler(async ({ data }): Promise<FnResult<SavePromotionDto>> => {
    try {
      const guard = await requireCapability("promotions");
      const built = buildPromotionPayload(data);
      if (!built.ok) {
        return fnError("invalid_input", { promotion: built.error });
      }
      const payload = {
        restaurant: guard.restaurantId,
        ...built.payload,
      };
      const editing = typeof data.promotionId === "string" && data.promotionId.length > 0;
      if (editing) {
        // updateRule = owner guard + locked counters — the user's token
        // enforces ownership; redemption_count/attributed_* are never sent.
        await guard.userPb
          .collection(PB_COLLECTIONS.promotions)
          .update(data.promotionId as string, payload);
        return fnOk({ saved: true, promotionId: data.promotionId as string });
      }
      const created = await guard.userPb.collection(PB_COLLECTIONS.promotions).create(payload);
      return fnOk({ saved: true, promotionId: created.id });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      // Owner-guard rejections from PocketBase surface as forbidden.
      return await toFnError(error);
    }
  });

export const setPromotionStatusFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { promotionId: string; status: string })
  .handler(async ({ data }): Promise<FnResult<SavePromotionDto>> => {
    try {
      const guard = await requireCapability("promotions");
      const status = str(data as unknown as Record<string, unknown>, "status");
      if (!(PROMOTION_STATUSES as readonly string[]).includes(status)) {
        return fnError("invalid_input", { status: "Status must be active, paused or ended." });
      }
      await guard.userPb
        .collection(PB_COLLECTIONS.promotions)
        .update(data.promotionId, { status });
      return fnOk({ saved: true, promotionId: data.promotionId });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });
