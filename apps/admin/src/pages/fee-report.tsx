import { useState } from "react";
import { Card, Money } from "@munchmap/ui";
import { feeReportFn, type FeeReportResult } from "../server/data";
import type { FeeReportTotals } from "../lib/validation";
import {
  feeBreakdownRows,
  feeReportRows,
  FEE_REPORT_NOTE,
  humanizeChannel,
  isValidDateRange,
} from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

function daysAgoIso(days: number): string {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
}

const FEE_IDENTIFIER_OPTIONS = [
  { value: "all", label: "All fee identifiers" },
  { value: "GROUP_ORDER_COORDINATION_FEE", label: "Group-order coordination fee" },
  { value: "LOW_ORDER_FEE", label: "Low-order fee" },
  { value: "RESTAURANT_COMMISSION", label: "Restaurant commission" },
  { value: "INDIVIDUAL_SERVICE_FEE", label: "Individual service fee" },
] as const;

const CHANNEL_OPTIONS = [
  { value: "all", label: "All channels" },
  { value: "MARKETPLACE_DELIVERY", label: "Marketplace delivery" },
  { value: "MARKETPLACE_COLLECTION", label: "Marketplace collection" },
  { value: "QR_TABLE", label: "QR table" },
  { value: "DINE_IN", label: "Dine-in" },
  { value: "COUNTER", label: "Counter" },
  { value: "WAITER", label: "Waiter" },
  { value: "CATERING", label: "Catering" },
] as const;

const selectClasses = "rounded-lg border border-stone-300 px-3 py-2 text-sm";

export function FeeReportPage() {
  const [from, setFrom] = useState(daysAgoIso(30));
  const [to, setTo] = useState(daysAgoIso(0));
  const [feeIdentifier, setFeeIdentifier] = useState<string>("all");
  const [restaurantId, setRestaurantId] = useState("");
  const [channel, setChannel] = useState<string>("all");
  const [report, setReport] = useState<FeeReportResult | null>(null);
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
      const result = await feeReportFn({
        data: {
          token,
          from,
          to,
          feeIdentifier,
          channel,
          ...(restaurantId.trim() ? { restaurantId: restaurantId.trim() } : {}),
        },
      });
      setReport(result);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  const totals: FeeReportTotals | null = report
    ? {
        lowOrderFeeCents: report.totals.lowOrderFeeCents,
        coordinationFeeCents: report.totals.coordinationFeeCents,
        commissionCents: report.totals.commissionCents,
        individualServiceFeeCents: report.totals.individualServiceFeeCents,
        ordersCount: report.totals.ordersCount,
        from: report.totals.from,
        to: report.totals.to,
      }
    : null;

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Fee report</h1>
      <p className="mt-1 text-sm text-stone-500">{FEE_REPORT_NOTE}</p>

      <Card className="mt-5">
        <form className="flex flex-wrap items-end gap-3" onSubmit={run}>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">From</span>
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={selectClasses} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">To</span>
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={selectClasses} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">Fee identifier</span>
            <select value={feeIdentifier} onChange={(e) => setFeeIdentifier(e.target.value)} className={selectClasses}>
              {FEE_IDENTIFIER_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">Channel</span>
            <select value={channel} onChange={(e) => setChannel(e.target.value)} className={selectClasses}>
              {CHANNEL_OPTIONS.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
          </label>
          <label className="block text-sm">
            <span className="mb-1 block font-medium text-stone-700">Restaurant ID (optional)</span>
            <input
              value={restaurantId}
              onChange={(e) => setRestaurantId(e.target.value)}
              placeholder="restaurant record id"
              className={`${selectClasses} font-mono`}
              maxLength={15}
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

        {totals ? (
          <div className="mt-5 border-t border-stone-200 pt-4">
            <p className="text-sm text-stone-500">
              {totals.ordersCount} charged orders between {totals.from.slice(0, 10)} and {totals.to.slice(0, 10)}
            </p>
            <div className="mt-3 flex flex-col gap-2">
              {feeReportRows(totals).map((row) => (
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

            {report?.perIdentifier.length ? (
              <>
                <h3 className="mt-5 font-semibold text-stone-800">Per-identifier breakdown</h3>
                <div className="mt-2 flex flex-col gap-2">
                  {feeBreakdownRows(report.perIdentifier).map((row) => (
                    <div key={row.label} className="flex items-center justify-between py-0.5 text-sm">
                      <span className="text-stone-700">
                        {row.label}
                        {row.note ? <span className="ml-2 text-xs text-stone-400">{row.note}</span> : null}
                      </span>
                      <Money cents={row.cents} className="text-stone-800" />
                    </div>
                  ))}
                </div>
              </>
            ) : null}

            {report?.perChannel.length ? (
              <>
                <h3 className="mt-5 font-semibold text-stone-800">Per-channel (via order join)</h3>
                <div className="mt-2 flex flex-col gap-2">
                  {report.perChannel.map((row) => (
                    <div key={row.channel} className="flex items-center justify-between py-0.5 text-sm">
                      <span className="text-stone-700">
                        {humanizeChannel(row.channel)}
                        <span className="ml-2 text-xs text-stone-400">
                          {row.orders} {row.orders === 1 ? "order" : "orders"}
                        </span>
                      </span>
                      <Money cents={row.totalCents} className="text-stone-800" />
                    </div>
                  ))}
                </div>
              </>
            ) : null}
          </div>
        ) : null}
      </Card>
    </main>
  );
}
