import { useState } from "react";
import { Card, Money } from "@munchmap/ui";
import { feeReportFn } from "../server/data";
import type { FeeReportTotals } from "../lib/validation";
import { feeReportRows, FEE_REPORT_NOTE, isValidDateRange } from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

export function FeeReportPage() {
  const [from, setFrom] = useState(daysAgoIso(30));
  const [to, setTo] = useState(daysAgoIso(0));
  const [report, setReport] = useState<FeeReportTotals | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(e: React.FormEvent) {
    e.preventDefault();
    if (!isValidDateRange(from, to)) {
      setError("Enter a valid from/to pair (YYYY-MM-DD, from <= to).");
      return;
    }
    const token = currentStaffToken();
    if (!token) return;
    setBusy(true);
    setError(null);
    try {
      const result = await feeReportFn({ data: { token, from, to } });
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Fee report</h1>
      <p className="mt-1 text-sm text-stone-500">{FEE_REPORT_NOTE}</p>

      <Card className="mt-5">
        <form className="flex items-end gap-3" onSubmit={run}>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">From</span>
            <input
              type="date"
              value={from}
              onChange={(e) => setFrom(e.target.value)}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">To</span>
            <input
              type="date"
              value={to}
              onChange={(e) => setTo(e.target.value)}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm"
            />
          </label>
          <button
            type="submit"
            disabled={busy}
            className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark disabled:opacity-50"
          >
            {busy ? "Running…" : "Run report"}
          </button>
        </form>
        {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

        {report ? (
          <div className="mt-5 border-t border-stone-200 pt-4">
            <p className="text-sm text-stone-500">
              {report.ordersCount} charged orders between {report.from.slice(0, 10)} and {report.to.slice(0, 10)}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {feeReportRows(report).map((row) => (
                <div key={row.label} className="flex items-center justify-between py-0.5 text-sm">
                  <span className="text-stone-700">
                    {row.label}
                    {row.note ? <span className="ml-2 text-xs font-medium text-stone-400">{row.note}</span> : null}
                  </span>
                  <Money cents={row.cents} className="text-stone-800" />
                </div>
              ))}
            </div>
            <p className="mt-3 text-xs text-stone-400">
              Commission and the individual service fee are locked at zero by the fee engine; the rows above read the
              fee_ledger to prove it for this period.
            </p>
          </div>
        ) : null}
      </Card>
    </main>
  );
}
