/**
 * Dashboard spec-§C blocks (iteration-16 §2): alerts strip, storefront
 * completeness meter, Meet to Connect prompt.
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { dashboardSummaryFn } from "../../server/insights-ui";

export function DashboardBlocks() {
  const [data, setData] = useState<Awaited<ReturnType<typeof dashboardSummaryFn>> | null>(null);

  useEffect(() => {
    dashboardSummaryFn().then(setData).catch(() => setData(null));
  }, []);

  if (!data) return null;

  return (
    <>
      {data.alerts.length > 0 ? (
        <Card className="border-brand" data-testid="alerts-strip">
          <h2 className="text-sm font-bold uppercase tracking-wide text-brand">Needs attention</h2>
          <ul className="mt-2 flex flex-col divide-y divide-wash-2">
            {data.alerts.map((a, i) => (
              <li key={i} className="flex items-center justify-between py-2 text-sm">
                <span className="text-ink">{a.label}</span>
                <Link to={a.href} className="text-xs font-semibold text-brand hover:underline">Open</Link>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}

      <Card data-testid="completeness-meter">
        <div className="flex items-center justify-between gap-3">
          <h2 className="text-sm font-bold uppercase tracking-wide text-ink-mute">Storefront completeness</h2>
          <span className={`rounded-full px-2 py-0.5 text-xs font-bold ${data.completeness.done === data.completeness.total ? "bg-green-100 text-green-600" : "bg-amber-100 text-amber-600"}`}>
            {data.completeness.done === data.completeness.total ? "Ready to publish" : `${data.completeness.done} of ${data.completeness.total}`}
          </span>
        </div>
        <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-wash-2">
          <div className="h-full rounded-full bg-brand" style={{ width: `${Math.round((data.completeness.done / data.completeness.total) * 100)}%` }} />
        </div>
        <ul className="mt-3 grid gap-1 text-sm sm:grid-cols-2">
          {data.completeness.checks.map((c) => (
            <li key={c.label} className={c.done ? "text-ink-soft" : "text-ink-soft"}>
              {c.done ? "✓" : "○"} {c.label}
              {!c.done ? <Link to={c.href} className="ml-1 text-xs font-semibold text-brand hover:underline">fix</Link> : null}
            </li>
          ))}
        </ul>
      </Card>

      {data.meetQueueCount > 0 ? (
        <Card data-testid="meet-prompt">
          <div className="flex items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-ink">{data.meetQueueCount} first-time customer(s) queued this week</p>
              <p className="text-xs text-ink-soft">Send each a welcome note — one per customer, opt-in required.</p>
            </div>
            <Link to="/app/meet" className="rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark">Send a welcome message</Link>
          </div>
        </Card>
      ) : null}
    </>
  );
}
