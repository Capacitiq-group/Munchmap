import { useCallback, useEffect, useState } from "react";
import { Card, Money, StatusBadge } from "@munchmap/ui";
import { promotionsVouchersFn, type PromotionRow, type VoucherRow } from "../server/data";
import { currentStaffToken } from "../lib/auth";

function discountLabel(p: PromotionRow): string {
  if (p.discountType === "percentage") {
    const percent = p.percentageBps / 100;
    return `${Number.isInteger(percent) ? percent : percent.toFixed(2)}%`;
  }
  if (p.discountType === "fixed") {
    return `R${(p.fixedAmountCents / 100).toFixed(2)}`;
  }
  return p.discountType || "—";
}

/**
 * Read-only view of promotions and vouchers. This console does not create,
 * edit or pause reward campaigns — those are owned by the restaurant /
 * customer flows; staff can only inspect them here.
 */
export function VouchersPromotionsPage() {
  const [promotions, setPromotions] = useState<PromotionRow[]>([]);
  const [vouchers, setVouchers] = useState<VoucherRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await promotionsVouchersFn({ data: { token } });
      setPromotions(data.promotions);
      setVouchers(data.vouchers);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Vouchers &amp; promotions</h1>
      <p className="mt-1 text-sm text-stone-500">
        Read-only inspection of restaurant promotions and platform vouchers. This console cannot create, edit or pause
        campaigns.
      </p>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <Card className="mt-5 overflow-x-auto p-0">
        <h2 className="px-4 pt-4 font-semibold text-stone-800">Promotions</h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-2 font-medium">Restaurant</th>
              <th className="px-4 py-2 font-medium">Name</th>
              <th className="px-4 py-2 font-medium">Code</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Redemptions</th>
              <th className="px-4 py-2 font-medium">Attributed revenue</th>
            </tr>
          </thead>
          <tbody>
            {promotions.map((p) => (
              <tr key={p.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-2 font-medium text-stone-800">{p.restaurantName}</td>
                <td className="px-4 py-2 text-stone-600">{p.name}</td>
                <td className="px-4 py-2 font-mono text-stone-700">{p.code}</td>
                <td className="px-4 py-2 text-stone-600">
                  {discountLabel(p)}
                  <span className="ml-1 text-xs text-stone-400">({p.discountType})</span>
                </td>
                <td className="px-4 py-2">
                  <StatusBadge status={p.status} />
                </td>
                <td className="px-4 py-2 text-stone-600">{p.redemptionCount}</td>
                <td className="px-4 py-2">
                  <Money cents={p.attributedRevenueCents} className="text-stone-800" />
                </td>
              </tr>
            ))}
            {promotions.length === 0 && !loading && !error ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-stone-500">
                  No promotions recorded.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>

      <Card className="mt-4 overflow-x-auto p-0">
        <h2 className="px-4 pt-4 font-semibold text-stone-800">Vouchers</h2>
        <table className="mt-3 w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-2 font-medium">Code</th>
              <th className="px-4 py-2 font-medium">Type</th>
              <th className="px-4 py-2 font-medium">Value</th>
              <th className="px-4 py-2 font-medium">Status</th>
              <th className="px-4 py-2 font-medium">Expires</th>
            </tr>
          </thead>
          <tbody>
            {vouchers.map((v) => (
              <tr key={v.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-2 font-mono text-stone-800">{v.code}</td>
                <td className="px-4 py-2 text-stone-600">{v.type.replace(/_/g, " ")}</td>
                <td className="px-4 py-2">
                  <Money cents={v.valueCents} className="text-stone-800" />
                </td>
                <td className="px-4 py-2">
                  <StatusBadge status={v.status} />
                </td>
                <td className="px-4 py-2 text-stone-500">
                  {v.expiresAt ? new Date(v.expiresAt).toLocaleDateString() : "—"}
                </td>
              </tr>
            ))}
            {vouchers.length === 0 && !loading && !error ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-stone-500">
                  No vouchers recorded.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
      {loading ? <p className="mt-3 text-xs text-stone-400">Loading…</p> : null}
    </main>
  );
}
