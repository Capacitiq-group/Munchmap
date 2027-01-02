/**
 * Earnings & settlements (iteration-15 §13). Per-order breakdown with the
 * locked register's fields; settlement is authoritative from payment state
 * (pending until Paystack confirms) — NO wallet, NO payout-request button,
 * gross sales never presented as settled money.
 */
import { useEffect, useState } from "react";
import { Button, Card, Money } from "@numo/ui";
import { earningsSummaryFn } from "../../server/insights";

interface Row {
  reference: string;
  status: string;
  createdAt: string;
  gross: number;
  discounts: number;
  fees: number;
  processing: number;
  credits: number;
  total: number;
  paystackRef: string;
  settled: boolean;
}

interface Summary {
  orders: Row[];
  totals: { grossFood: number; discounts: number; fees: number; processing: number; credits: number; netSettled: number; pending: number };
}

function zar(minor: number): string {
  return `R${(minor / 100).toFixed(2)}`;
}

export function EarningsScreen() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Summary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    earningsSummaryFn({ data: { days } })
      .then((res) => {
        setData(res as Summary);
        setError(null);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg.includes("not permitted") ? "Your role does not include earnings access (owner full, manager view-only)." : "Could not load earnings.");
        setData(null);
      })
      .finally(() => setLoading(false));
  }, [days]);

  const csv = () => {
    if (!data) return;
    const header = "date,reference,status,gross,discounts,fees,processing,credits,total,settled,paystack_ref";
    const lines = data.orders.map((r) => [r.createdAt, r.reference, r.status, r.gross, r.discounts, r.fees, r.processing, r.credits, r.total, r.settled ? "yes" : "pending", r.paystackRef].join(","));
    const blob = new Blob([[header, ...lines].join("\n")], { type: "text/csv" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `numo-earnings-${days}d.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="px-4 py-6" data-testid="earnings">
      <h1 className="font-display text-2xl text-ink">Earnings &amp; settlements</h1>
      <p className="mt-1 text-sm text-ink-soft">
        NUMO charges 0% food-order commission. Settlement runs through Paystack splits — amounts below are
        order value, not money already received. No wallet, no payout requests.
      </p>
      <div className="mt-3 flex gap-2">
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-sm font-semibold ${days === d ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`}>
            {d} days
          </button>
        ))}
        <Button variant="secondary" onClick={csv} disabled={!data}>Export CSV</Button>
      </div>
      {loading ? <p className="mt-4 text-sm text-ink-mute">Loading…</p> : null}
      {error ? <p className="mt-4 text-sm font-semibold text-brand">{error}</p> : null}
      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
            {[
              ["Gross food", data.totals.grossFood],
              ["Discounts", -data.totals.discounts],
              ["NUMO fees", -data.totals.fees],
              ["Processing", -data.totals.processing],
              ["Credits applied", -data.totals.credits],
              ["Net settled", data.totals.netSettled],
            ].map(([label, value]) => (
              <Card key={String(label)} className="p-3">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">{label}</p>
                <p className="mt-1 font-bold text-ink tabular">{zar(Number(value))}</p>
              </Card>
            ))}
          </div>
          {data.totals.pending > 0 ? (
            <p className="mt-3 text-sm text-ink-soft">{data.totals.pending} order(s) are pending settlement — amounts become final when Paystack confirms.</p>
          ) : null}
          <div className="mt-4 overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-xs uppercase tracking-wide text-ink-mute">
                  <th className="py-2">Reference</th><th>Status</th><th className="text-right">Gross</th><th className="text-right">Fees</th><th className="text-right">Processing</th><th className="text-right">Net</th><th>Settled</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-wash-2">
                {data.orders.map((r) => (
                  <tr key={r.reference + r.createdAt}>
                    <td className="py-2 font-mono text-xs text-ink">{r.reference}</td>
                    <td className="text-ink-soft">{r.status}</td>
                    <td className="text-right tabular">{zar(r.gross)}</td>
                    <td className="text-right tabular">{zar(r.fees)}</td>
                    <td className="text-right tabular">{zar(r.processing)}</td>
                    <td className="text-right font-semibold tabular">{zar(r.total - r.fees - r.processing)}</td>
                    <td className="text-ink-soft">{r.settled ? "settled" : "pending"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : null}
    </div>
  );
}
