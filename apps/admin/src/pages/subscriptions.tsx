import { useCallback, useEffect, useState } from "react";
import { Card, Money, StatusBadge } from "@munchmap/ui";
import { subscriptionsFn, type SubscriptionRow } from "../server/data";
import { currentStaffToken } from "../lib/auth";

/**
 * Org-anchored subscription list (read-only in this console): plan, status,
 * price, period end, and the two operational flags — orders_disabled (billing
 * failure past grace) and cancel_at_period_end.
 */
export function SubscriptionsPage() {
  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await subscriptionsFn({ data: { token } });
      setRows(data.rows);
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
      <h1 className="text-2xl font-bold text-stone-800">Subscriptions</h1>
      <p className="mt-1 text-sm text-stone-500">
        One subscription per organisation (monthly in advance). Trial → active → past_due → grace; after grace new
        orders are disabled until payment succeeds. Cancellation keeps access until the paid period ends.
      </p>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <Card className="mt-5 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-3 font-medium">Organisation</th>
              <th className="px-4 py-3 font-medium">Restaurant</th>
              <th className="px-4 py-3 font-medium">Plan</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Price</th>
              <th className="px-4 py-3 font-medium">Period ends</th>
              <th className="px-4 py-3 font-medium">Flags</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-3 font-medium text-stone-800">{row.organisationName}</td>
                <td className="px-4 py-3 text-stone-600">{row.restaurantName || "—"}</td>
                <td className="px-4 py-3 capitalize text-stone-700">{row.planId}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={row.status} />
                </td>
                <td className="px-4 py-3">
                  <Money cents={row.priceCents} className="text-stone-800" />
                </td>
                <td className="px-4 py-3 text-stone-500">
                  {row.currentPeriodEnd ? new Date(row.currentPeriodEnd).toLocaleDateString() : "—"}
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    {row.ordersDisabled ? (
                      <span className="inline-flex items-center rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">
                        orders disabled
                      </span>
                    ) : null}
                    {row.cancelAtPeriodEnd ? (
                      <span className="inline-flex items-center rounded bg-amber-100 px-1.5 py-0.5 text-xs font-medium text-amber-800">
                        cancels at period end
                      </span>
                    ) : null}
                    {!row.ordersDisabled && !row.cancelAtPeriodEnd ? (
                      <span className="text-xs text-stone-400">—</span>
                    ) : null}
                  </div>
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading && !error ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-stone-500">
                  No subscriptions recorded.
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
