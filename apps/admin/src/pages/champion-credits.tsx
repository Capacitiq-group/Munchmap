import { useCallback, useEffect, useState } from "react";
import { Card, Money, StatusBadge } from "@numo/ui";
import { championCreditLedgerFn, type ChampionCreditRow } from "../server/data";
import { currentStaffToken } from "../lib/auth";

const ENTRY_TABS = [
  { value: "all", label: "All" },
  { value: "earned", label: "Earned" },
  { value: "spent", label: "Spent" },
  { value: "expired", label: "Expired" },
  { value: "reversed", label: "Reversed" },
] as const;

/** Signed amount label: positive entries get a +, negatives render with -. */
function signedCents(cents: number): number {
  return Math.round(cents);
}

export function ChampionCreditsPage() {
  const [entryType, setEntryType] = useState<string>("all");
  const [rows, setRows] = useState<ChampionCreditRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (filter: string) => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await championCreditLedgerFn({
        data: { token, entryType: filter as (typeof ENTRY_TABS)[number]["value"] },
      });
      setRows(data.rows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(entryType);
  }, [load, entryType]);

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Champion credit ledger</h1>
      <p className="mt-1 text-sm text-stone-500">
        Group-order champion credit entries (R20 / R30 / R40 tiers, funded from coordination fees, expiring 30 days
        after issue). Amounts are signed — earned is positive; spent, expired and reversed entries are negative.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {ENTRY_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setEntryType(tab.value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              entryType === tab.value
                ? "bg-brand text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <Card className="mt-5 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-3 font-medium">User</th>
              <th className="px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Entry type</th>
              <th className="px-4 py-3 font-medium">Amount</th>
              <th className="px-4 py-3 font-medium">Expires</th>
              <th className="px-4 py-3 font-medium">Recorded</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-3 font-medium text-stone-800">{row.userName}</td>
                <td className="px-4 py-3 font-mono text-stone-600">{row.orderReference || "—"}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={row.entryType} />
                </td>
                <td className="px-4 py-3">
                  <span className={row.amountCents < 0 ? "text-red-700" : "text-green-800"}>
                    {row.amountCents < 0 ? "" : "+"}
                    <Money cents={signedCents(row.amountCents)} className={row.amountCents < 0 ? "text-red-700" : "text-green-800"} />
                  </span>
                </td>
                <td className="px-4 py-3 text-stone-500">
                  {row.expiresAt ? new Date(row.expiresAt).toLocaleDateString() : "—"}
                </td>
                <td className="px-4 py-3 text-stone-500">
                  {row.createdAt ? new Date(row.createdAt).toLocaleDateString() : "—"}
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading && !error ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-stone-500">
                  No champion credit entries for this filter.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
      {loading ? <p className="mt-3 text-xs text-amber-700">Loading…</p> : null}
    </main>
  );
}
