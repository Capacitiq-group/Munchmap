import { useCallback, useEffect, useState } from "react";
import { Card, Money } from "@munchmap/ui";
import { creditsDashboardFn, type CreditsDashboardData } from "../server/data";
import { budgetDashboardView } from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

const SOURCE_LABELS: Record<string, string> = {
  welcome_credit: "Welcome credit",
  referral: "Referral",
  champion_credit: "Champion credit",
  refund_reversal: "Refund reversal",
  spend: "Spend",
  expiry: "Expiry",
};

function humanizeSource(source: string): string {
  return SOURCE_LABELS[source] ?? source.replace(/_/g, " ");
}

/**
 * Credit budget dashboard: monthly issuance vs the cap (max of the R200
 * floor and 5% of active/trial MRR — computed by getCreditBudgetStatus in
 * services/api), plus recent credits_ledger entries and issuance by source.
 */
export function CreditsDashboardPage() {
  const [data, setData] = useState<CreditsDashboardData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const result = await creditsDashboardFn({ data: { token } });
      setData(result);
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

  const view = data ? budgetDashboardView(data.budget) : null;
  const barColor = view?.paused ? "bg-red-600" : view && view.percentUsed >= 90 ? "bg-amber-500" : "bg-brand";

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Credits budget dashboard</h1>
      <p className="mt-1 text-sm text-stone-500">
        Monthly credit issuance against the budget cap — cap = max(R200 floor, 5% of MRR from active/trial
        subscriptions). When the cap is hit, NEW issuances pause; existing credits stay spendable.
      </p>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      {view ? (
        <Card className="mt-5">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 className="font-semibold text-stone-800">Issuance budget — {view.monthKey}</h2>
            <span className="text-sm text-stone-500">
              MRR <Money cents={view.mrrCents} className="text-stone-700" />
            </span>
          </div>
          <div className="mt-4 h-4 w-full overflow-hidden rounded-full bg-stone-100">
            <div className={`h-full ${barColor} transition-all`} style={{ width: `${view.barPercent}%` }} />
          </div>
          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-sm">
            <span className="text-stone-700">
              Issued <Money cents={view.issuedCents} className="text-stone-800" /> of cap{" "}
              <Money cents={view.capCents} className="text-stone-800" /> ({view.percentUsed}%)
            </span>
            <span className="text-stone-500">
              Remaining <Money cents={view.remainingCents} className="text-stone-700" />
            </span>
          </div>
          {view.paused ? (
            <div className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              <span className="font-medium">Issuances paused.</span> {view.warning}
            </div>
          ) : view.warning ? (
            <div className="mt-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{view.warning}</div>
          ) : null}
        </Card>
      ) : null}

      {data ? (
        <Card className="mt-4">
          <h2 className="font-semibold text-stone-800">Issuance this month by source</h2>
          <div className="mt-3 flex flex-col gap-2">
            {data.issuanceBySource.map((row) => (
              <div key={row.source} className="flex items-center justify-between py-0.5 text-sm">
                <span className="text-stone-700">{humanizeSource(row.source)}</span>
                <Money cents={row.cents} className="text-stone-800" />
              </div>
            ))}
          </div>
          <p className="mt-2 text-xs text-stone-400">
            Spend, expiry and refund-reversal rows are not counted against the issuance budget.
          </p>
        </Card>
      ) : null}

      {data ? (
        <Card className="mt-4 overflow-x-auto p-0">
          <h2 className="px-4 pt-4 font-semibold text-stone-800">Recent credits_ledger entries</h2>
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="px-4 py-2 font-medium">Source</th>
                <th className="px-4 py-2 font-medium">User</th>
                <th className="px-4 py-2 font-medium">Amount</th>
                <th className="px-4 py-2 font-medium">Recorded</th>
                <th className="px-4 py-2 font-medium">Note</th>
              </tr>
            </thead>
            <tbody>
              {data.recent.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                  <td className="px-4 py-2 text-stone-700">{humanizeSource(row.source)}</td>
                  <td className="px-4 py-2 text-stone-600">{row.userName}</td>
                  <td className="px-4 py-2">
                    <Money cents={row.amountCents} className={row.amountCents < 0 ? "text-red-700" : "text-stone-800"} />
                  </td>
                  <td className="px-4 py-2 text-stone-500">
                    {row.createdAt ? new Date(row.createdAt).toLocaleDateString() : "—"}
                  </td>
                  <td className="px-4 py-2 text-stone-500">{row.note || "—"}</td>
                </tr>
              ))}
              {data.recent.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-stone-500">
                    No credits ledger entries yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}
      {loading ? <p className="mt-3 text-xs text-stone-400">Loading…</p> : null}
    </main>
  );
}
