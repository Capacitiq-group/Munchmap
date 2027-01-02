/**
 * Analytics (iteration-15 §14) — definitions from the locked register:
 * revenue = post-discount food subtotal of completed/collected/delivered
 * orders less refunds; AOV; top items by qty + revenue; channel split; peak
 * hours (local time); repeat customers. Date-range labelled.
 */
import { useEffect, useState } from "react";
import { Button, Card } from "@numo/ui";
import { analyticsSummaryFn } from "../../server/insights";

function zar(minor: number): string {
  return `R${(minor / 100).toFixed(2)}`;
}

export function AnalyticsScreen() {
  const [days, setDays] = useState(30);
  const [data, setData] = useState<Awaited<ReturnType<typeof analyticsSummaryFn>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    setLoading(true);
    analyticsSummaryFn({ data: { days } })
      .then((res) => {
        setData(res);
        setError(null);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg.includes("not permitted") ? "Your role does not include analytics access." : "Could not load analytics.");
        setData(null);
      })
      .finally(() => setLoading(false));
  }, [days]);

  return (
    <div className="px-4 py-6" data-testid="analytics">
      <h1 className="font-display text-2xl text-ink">Analytics</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Last {days} days (inclusive start, exclusive end, local time). Revenue is food revenue after
        discounts and refunds — not settlement amount.
      </p>
      <div className="mt-3 flex gap-2">
        {[7, 30, 90].map((d) => (
          <button key={d} type="button" onClick={() => setDays(d)} className={`rounded-full px-3 py-1 text-sm font-semibold ${days === d ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`}>
            {d} days
          </button>
        ))}
      </div>
      {loading ? <p className="mt-4 text-sm text-ink-mute">Loading…</p> : null}
      {error ? <p className="mt-4 text-sm font-semibold text-brand">{error}</p> : null}
      {data ? (
        <>
          <div className="mt-4 grid gap-3 sm:grid-cols-3">
            <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Revenue</p><p className="mt-1 font-display text-2xl text-ink">{zar(data.revenueMinor)}</p></Card>
            <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Orders</p><p className="mt-1 font-display text-2xl text-ink tabular">{data.orders}</p></Card>
            <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Average order value</p><p className="mt-1 font-display text-2xl text-ink">{zar(data.aovMinor)}</p></Card>
          </div>
          <div className="mt-4 grid gap-4 lg:grid-cols-2">
            <Card className="p-4">
              <h2 className="font-semibold text-ink">Top items by quantity</h2>
              <ul className="mt-2 text-sm">
                {data.topByQuantity.map(([name, qty]) => (
                  <li key={name} className="flex justify-between py-1"><span>{name}</span><span className="tabular">{qty}</span></li>
                ))}
              </ul>
              <h2 className="mt-4 font-semibold text-ink">Top items by revenue</h2>
              <ul className="mt-2 text-sm">
                {data.topByRevenue.map(([name, minor]) => (
                  <li key={name} className="flex justify-between py-1"><span>{name}</span><span className="tabular">{zar(minor)}</span></li>
                ))}
              </ul>
            </Card>
            <Card className="p-4">
              <h2 className="font-semibold text-ink">Channel mix</h2>
              <ul className="mt-2 text-sm">
                {data.channels.map(([ch, n]) => (
                  <li key={ch} className="flex justify-between py-1"><span>{ch.replace(/_/g, " ").toLowerCase()}</span><span className="tabular">{n}</span></li>
                ))}
              </ul>
              <h2 className="mt-4 font-semibold text-ink">Peak hours (local)</h2>
              <div className="mt-2 flex items-end gap-1">
                {data.peakHours.map(([h, n]) => (
                  <div key={h} className="flex flex-1 flex-col items-center" title={`${h}:00 — ${n} orders`}>
                    <div className="w-full rounded-t bg-brand" style={{ height: `${Math.max(4, (n / Math.max(...data.peakHours.map((x) => x[1]))) * 48)}px` }} />
                    <span className="mt-1 text-[10px] text-ink-mute">{h}</span>
                  </div>
                ))}
              </div>
              <p className="mt-3 text-sm text-ink-soft">Repeat customers: <strong className="text-ink tabular">{data.repeatCustomers}</strong> (2+ completed orders ever, active in range)</p>
            </Card>
          </div>
        </>
      ) : null}
    </div>
  );
}
