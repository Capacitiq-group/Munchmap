import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, StatusBadge } from "@munchmap/ui";
import { contentReportsFn, type ContentReportRow } from "../server/data";
import {
  hideReportedMediaFn,
  moderateContentReportFn,
  requestCorrectionFn,
  suspendFromReportFn,
  type ActionResult,
} from "../server/actions";
import { humanizeReportReason } from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

const STATUS_TABS = [
  { value: "queue", label: "Queue (open + reviewing)" },
  { value: "open", label: "Open" },
  { value: "reviewing", label: "Reviewing" },
  { value: "actioned", label: "Actioned" },
  { value: "dismissed", label: "Dismissed" },
  { value: "all", label: "All" },
] as const;

function ReasonBadge({ reason }: { reason: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
      {humanizeReportReason(reason)}
    </span>
  );
}

function shortRef(id: string): string {
  return id ? `${id.slice(0, 8)}…` : "";
}

/**
 * Content report moderation. Actions:
 *  - request correction → status reviewing + note (nothing hidden yet)
 *  - dismiss → status dismissed (via admin-service moderateContentReport)
 *  - hide flagged media → status actioned + menu_item is_available=false or a
 *    hidden marker on the media asset — never a delete
 *  - suspend restaurant → status actioned + restaurants.status=suspended
 */
export function ReportsPage() {
  const [status, setStatus] = useState<string>("queue");
  const [rows, setRows] = useState<ContentReportRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ActionResult>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (statusFilter: string) => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await contentReportsFn({
        data: { token, status: statusFilter as (typeof STATUS_TABS)[number]["value"] },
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
    void load(status);
  }, [load, status]);

  async function act(row: ContentReportRow, action: "dismiss" | "hide" | "correct" | "suspend") {
    const token = currentStaffToken();
    if (!token) return;
    const note = (notes[row.id] ?? "").trim();
    let outcome: ActionResult;
    if (action === "dismiss") {
      outcome = await moderateContentReportFn({ data: { token, reportId: row.id, decision: "dismissed", note } });
    } else if (action === "hide") {
      outcome = await hideReportedMediaFn({ data: { token, reportId: row.id, note } });
    } else if (action === "correct") {
      if (!note) {
        outcome = { ok: false, code: "note_required", message: "Describe the correction you are requesting." };
      } else {
        outcome = await requestCorrectionFn({ data: { token, reportId: row.id, note } });
      }
    } else {
      if (!note) {
        outcome = { ok: false, code: "reason_required", message: "A suspension reason is required." };
      } else {
        outcome = await suspendFromReportFn({ data: { token, reportId: row.id, reason: note } });
      }
    }
    setResults((prev) => ({ ...prev, [row.id]: outcome }));
    if (outcome.ok) void load(status);
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Content reports</h1>
      <p className="mt-1 text-sm text-stone-500">
        Moderation reports on restaurant media and menu items. Hiding marks the flagged media (never deletes);
        suspension is reserved for serious reports and suspends the restaurant immediately.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setStatus(tab.value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              status === tab.value
                ? "bg-brand text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:border-brand"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-5 flex flex-col gap-4">
        {rows.map((row) => {
          const outcome = results[row.id];
          return (
            <Card key={row.id}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <ReasonBadge reason={row.reason} />
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="mt-1 text-sm text-stone-500">
                    {row.restaurantName}
                    {row.menuItemId ? ` · menu item ${shortRef(row.menuItemId)}` : ""}
                    {row.mediaAssetId ? ` · media ${shortRef(row.mediaAssetId)}` : ""}
                    {row.createdAt ? ` · reported ${new Date(row.createdAt).toLocaleDateString()}` : ""}
                  </div>
                </div>
              </div>
              {row.note ? <p className="mt-2 text-sm text-stone-600">Report note: {row.note}</p> : null}
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Input
                  value={notes[row.id] ?? ""}
                  onChange={(e) => setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                  placeholder="Moderation note / correction request / suspension reason"
                  className="min-w-64 flex-1"
                  maxLength={500}
                />
              </div>
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Button variant="secondary" onClick={() => void act(row, "correct")}>
                  Request correction
                </Button>
                <Button variant="secondary" onClick={() => void act(row, "dismiss")}>
                  Dismiss
                </Button>
                <Button onClick={() => void act(row, "hide")}>Hide flagged media</Button>
                <Button variant="danger" onClick={() => void act(row, "suspend")}>
                  Suspend restaurant
                </Button>
                {outcome && !outcome.ok ? (
                  <span className="text-xs text-red-600">{outcome.message ?? outcome.code}</span>
                ) : null}
                {outcome?.ok ? <span className="text-xs text-green-700">Saved.</span> : null}
              </div>
            </Card>
          );
        })}
        {rows.length === 0 && !loading && !error ? (
          <Card>
            <p className="text-sm text-stone-500">No content reports for this status.</p>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
