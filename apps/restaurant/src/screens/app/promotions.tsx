/**
 * Promotions (iteration 6, new route /app/promotions): restaurant-funded,
 * restaurant-scoped discount codes. HONESTY CONTRACT:
 *  - vouchers are PLATFORM instruments — this app never creates vouchers;
 *  - types are "Percent off" and "Fixed off" ONLY (BOGO / free item is a
 *    later build — never implied here);
 *  - per_customer_limit is RECORDED ONLY in this release (enforced for
 *    vouchers, not for promotions) — the field is shown with that note.
 *
 * Writes keep the owner-guarded user token (rules decide server-side); the
 * list read is a membership-guarded superuser read so managers can view.
 */

import { useState } from "react";
import { Button, Card, Money, StatusBadge } from "@munchmap/ui";
import { promotionsListFn, savePromotionFn, setPromotionStatusFn } from "../../server/promotions.js";
import {
  buildPromotionPayload,
  formatPercentFromBps,
  ITEM_LEVEL_PROMO_NOTE,
  PER_CUSTOMER_LIMIT_NOTE,
  PROMOTION_TYPE_LABELS,
  VOUCHER_INSTRUMENT_NOTE,
} from "../../lib/promotions-logic.js";
import { describeError } from "./orders.js";
import { SESSION_EXPIRED_MESSAGE, isSessionExpiredCode } from "../../lib/routing.js";
import type { FnResult, PromotionsListDto, SavePromotionDto } from "../../lib/api-types.js";

const EMPTY_FORM = {
  promotionId: null as string | null,
  name: "",
  code: "",
  discountType: "percentage" as "percentage" | "fixed",
  percent: "10",
  fixedRands: "",
  maxDiscountRands: "",
  minFoodSubtotalRands: "",
  usageLimit: "",
  perCustomerLimit: "",
};

export function PromotionsScreen({ initial }: { initial: PromotionsListDto | null }) {
  const [promotions, setPromotions] = useState(initial?.promotions ?? []);
  const [form, setForm] = useState(EMPTY_FORM);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function reload() {
    const result = await promotionsListFn();
    if (result.ok) setPromotions(result.data.promotions);
  }

  async function handleSave(event: React.FormEvent) {
    event.preventDefault();
    setError(null);
    setNotice(null);
    const built = buildPromotionPayload({
      name: form.name,
      code: form.code,
      discountType: form.discountType,
      percent: Number(form.percent),
      fixedRands: form.fixedRands,
      maxDiscountRands: form.maxDiscountRands,
      minFoodSubtotalRands: form.minFoodSubtotalRands,
      usageLimit: form.usageLimit === "" ? 0 : Number(form.usageLimit),
      perCustomerLimit: form.perCustomerLimit === "" ? 0 : Number(form.perCustomerLimit),
      status: "active",
    });
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setSaving(true);
    const result: FnResult<SavePromotionDto> = await savePromotionFn({
      data: {
        ...(form.promotionId ? { promotionId: form.promotionId } : {}),
        ...built.payload,
      },
    });
    setSaving(false);
    if (!result.ok) {
      setError(isSessionExpiredCode(result.error.code) ? SESSION_EXPIRED_MESSAGE : describeError(result.error));
      return;
    }
    setForm(EMPTY_FORM);
    setNotice("Promotion saved — active immediately for your restaurant's checkouts.");
    void reload();
  }

  async function handleStatus(promotionId: string, status: string) {
    setError(null);
    setBusyId(promotionId);
    const result = await setPromotionStatusFn({ data: { promotionId, status } });
    setBusyId(null);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setPromotions((current) => current.map((p) => (p.id === promotionId ? { ...p, status } : p)));
  }

  function startEdit(promotion: PromotionsListDto["promotions"][number]) {
    setForm({
      promotionId: promotion.id,
      name: promotion.name,
      code: promotion.code,
      discountType: promotion.discountType,
      percent: promotion.discountType === "percentage" ? String(promotion.percentageBps / 100) : "",
      fixedRands: promotion.discountType === "fixed" ? String(promotion.fixedAmountCents / 100) : "",
      maxDiscountRands: promotion.maxDiscountAmountCents > 0 ? String(promotion.maxDiscountAmountCents / 100) : "",
      minFoodSubtotalRands: promotion.minFoodSubtotalCents > 0 ? String(promotion.minFoodSubtotalCents / 100) : "",
      usageLimit: promotion.usageLimit > 0 ? String(promotion.usageLimit) : "",
      perCustomerLimit: promotion.perCustomerLimit > 0 ? String(promotion.perCustomerLimit) : "",
    });
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Promotions</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Discount codes funded by you and valid at your restaurant only.
      </p>

      {/* honesty banner — vouchers vs promotions */}
      <div className="mt-4 rounded-lg border border-stone-300 bg-stone-50 px-4 py-3 text-sm text-stone-700 dark:border-stone-700 dark:bg-stone-800 dark:text-stone-200">
        {VOUCHER_INSTRUMENT_NOTE}
      </div>

      {notice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
          {notice}
        </p>
      ) : null}
      {error ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {error}
        </p>
      ) : null}

      {/* editor */}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">
          {form.promotionId ? "Edit promotion" : "New promotion"}
        </h2>
        <form onSubmit={(event) => void handleSave(event)} className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Name</span>
            <input
              value={form.name}
              maxLength={120}
              onChange={(event) => setForm((c) => ({ ...c, name: event.target.value }))}
              placeholder="Winter weekday special"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Code</span>
            <input
              value={form.code}
              maxLength={32}
              onChange={(event) => setForm((c) => ({ ...c, code: event.target.value.toUpperCase() }))}
              placeholder="WINTER10"
              className="w-full rounded-lg border border-stone-300 px-3 py-2 font-mono text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Type</span>
            <select
              value={form.discountType}
              onChange={(event) =>
                setForm((c) => ({
                  ...c,
                  discountType: event.target.value === "fixed" ? "fixed" : "percentage",
                }))
              }
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="percentage">{PROMOTION_TYPE_LABELS.percentage}</option>
              <option value="fixed">{PROMOTION_TYPE_LABELS.fixed}</option>
            </select>
          </label>
          {form.discountType === "percentage" ? (
            <label className="text-sm">
              <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Percent off (1–100)</span>
              <input
                value={form.percent}
                inputMode="decimal"
                onChange={(event) => setForm((c) => ({ ...c, percent: event.target.value }))}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
              />
            </label>
          ) : (
            <label className="text-sm">
              <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Fixed off (R)</span>
              <input
                value={form.fixedRands}
                inputMode="decimal"
                onChange={(event) => setForm((c) => ({ ...c, fixedRands: event.target.value }))}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
              />
            </label>
          )}
          {form.discountType === "fixed" ? (
            <label className="text-sm">
              <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Max discount (R, optional)</span>
              <input
                value={form.maxDiscountRands}
                inputMode="decimal"
                onChange={(event) => setForm((c) => ({ ...c, maxDiscountRands: event.target.value }))}
                className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
              />
            </label>
          ) : null}
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">
              Min food subtotal (R, optional)
            </span>
            <input
              value={form.minFoodSubtotalRands}
              inputMode="decimal"
              onChange={(event) => setForm((c) => ({ ...c, minFoodSubtotalRands: event.target.value }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Total usage limit (optional)</span>
            <input
              value={form.usageLimit}
              inputMode="numeric"
              onChange={(event) => setForm((c) => ({ ...c, usageLimit: event.target.value.replace(/\D/g, "") }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Per-customer limit (optional)</span>
            <input
              value={form.perCustomerLimit}
              inputMode="numeric"
              onChange={(event) => setForm((c) => ({ ...c, perCustomerLimit: event.target.value.replace(/\D/g, "") }))}
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
            <span className="mt-1 block text-xs italic text-stone-400">{PER_CUSTOMER_LIMIT_NOTE}</span>
          </label>
          <div className="flex items-end gap-2 sm:col-span-2 lg:col-span-3">
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : form.promotionId ? "Save promotion" : "Create promotion"}
            </Button>
            {form.promotionId ? (
              <Button variant="secondary" onClick={() => setForm(EMPTY_FORM)}>
                Cancel edit
              </Button>
            ) : null}
          </div>
        </form>
        <p className="mt-2 text-xs italic text-stone-400">{ITEM_LEVEL_PROMO_NOTE}</p>
      </Card>

      {/* list */}
      <Card className="mt-4 overflow-x-auto dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Your promotions</h2>
        {promotions.length === 0 ? (
          <p className="mt-2 py-4 text-center text-sm text-stone-500 dark:text-stone-400">
            No promotions yet — create the first one above.
          </p>
        ) : (
          <table className="mt-2 w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500 dark:border-stone-700 dark:text-stone-400">
                <th className="py-2 pr-4 font-medium">Code</th>
                <th className="py-2 pr-4 font-medium">Discount</th>
                <th className="py-2 pr-4 font-medium">Min subtotal</th>
                <th className="py-2 pr-4 font-medium">Redemptions</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {promotions.map((promotion) => (
                <tr key={promotion.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="py-2 pr-4">
                    <p className="font-mono font-medium text-stone-800 dark:text-stone-100">{promotion.code}</p>
                    <p className="text-xs text-stone-400">{promotion.name}</p>
                  </td>
                  <td className="py-2 pr-4 text-stone-700 dark:text-stone-200">
                    {promotion.discountType === "percentage"
                      ? `${formatPercentFromBps(promotion.percentageBps)} off`
                      : (
                        <>
                          <Money cents={promotion.fixedAmountCents} /> off
                        </>
                      )}
                  </td>
                  <td className="py-2 pr-4 text-stone-600 dark:text-stone-300">
                    {promotion.minFoodSubtotalCents > 0 ? <Money cents={promotion.minFoodSubtotalCents} /> : "—"}
                  </td>
                  <td className="py-2 pr-4 text-stone-600 dark:text-stone-300">{promotion.redemptionCount}</td>
                  <td className="py-2 pr-4">
                    <StatusBadge status={promotion.status} />
                  </td>
                  <td className="py-2">
                    <div className="flex flex-wrap gap-1">
                      <button
                        type="button"
                        disabled={busyId !== null}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                        onClick={() => startEdit(promotion)}
                      >
                        Edit
                      </button>
                      {promotion.status !== "paused" ? (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                          onClick={() => void handleStatus(promotion.id, "paused")}
                        >
                          Pause
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                          onClick={() => void handleStatus(promotion.id, "active")}
                        >
                          Resume
                        </button>
                      )}
                      {promotion.status !== "ended" ? (
                        <button
                          type="button"
                          disabled={busyId !== null}
                          className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                          onClick={() => void handleStatus(promotion.id, "ended")}
                        >
                          End
                        </button>
                      ) : null}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-stone-400">
          One discount per order (enforced server-side). Creating and editing promotions requires the owner role.
        </p>
      </Card>
    </section>
  );
}

export function PromotionsScreenFallback() {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Promotions</h1>
      <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
        Promotions could not be loaded — refresh the page.
      </p>
    </section>
  );
}
