import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input } from "@munchmap/ui";
import { contentReportsFn, type ContentReportRow } from "../server/data";
import { moderateContentReportFn, type ActionResult } from "../server/actions";
import { currentStaffToken } from "../lib/auth";

export function ReportsPage() {
  const [rows, setRows] = useState<ContentReportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ActionResult>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await contentReportsFn({ data: { token } });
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

  async function moderate(reportId: string, decision: "actioned" | "dismissed") {
    const token = currentStaffToken();
    if (!token) return;
    const outcome = await moderateContentReportFn({
      data: { token, reportId, decision, note: (notes[reportId] ?? "").trim() },
    });
    setResults((prev) => ({ ...prev, [reportId]: outcome }));
    if (outcome.ok) setRows((prev) => prev.filter((r) => r.id !== reportId));
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Content reports</h1>
      <p className="mt-1 text-sm text-stone-500">Open moderation reports on restaurant media and menu items.</p>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-5 flex flex-col gap-4">
        {rows.map((row) => (
          <Card key={row.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium text-stone-800">{row.reason.replace(/_/g, " ")}</div>
                <div className="text-sm text-stone-500">
                  {row.restaurantName}
                  {row.menuItemId ? ` · menu item ${row.menuItemId.slice(0, 8)}…` : ""}
                  {row.mediaAssetId ? ` · media ${row.mediaAssetId.slice(0, 8)}…` : ""}
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                value={notes[row.id] ?? ""}
                onChange={(e) => setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                placeholder="Moderation note (optional)"
                className="max-w-xs flex-1"
                maxLength={500}
              />
              <Button onClick={() => void moderate(row.id, "actioned")}>Actioned</Button>
              <Button variant="secondary" onClick={() => void moderate(row.id, "dismissed")}>
                Dismissed
              </Button>
              {(() => {
                const outcome = results[row.id];
                return outcome && !outcome.ok ? <span className="text-xs text-red-600">{outcome.message}</span> : null;
              })()}
            </div>
          </Card>
        ))}
        {rows.length === 0 && !loading && !error ? (
          <Card>
            <p className="text-sm text-stone-500">No open content reports. Nothing to moderate.</p>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
