import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, StatusBadge } from "@numo/ui";
import { contentReportsFn, type ContentReportRow } from "../server/data";
import {
  hideReportedMediaFn,
  moderateContentReportFn,
  requestCorrectionFn,
  suspendFromReportFn,
  unpublishReviewFn,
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

const TARGET_TYPE_LABELS: Record<string, string> = {
  profile_header: "Profile header",
  image_lightbox: "Image",
  menu_item: "Menu item",
  review: "Review",
  other: "Other",
};

function ReasonBadge({ reason }: { reason: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
      {humanizeReportReason(reason)}
    </span>
  );
}

function TargetBadge({ targetType }: { targetType: string }) {
  return (
    <span className="inline-flex items-center rounded-full bg-stone-200 px-2.5 py-0.5 text-xs font-medium text-stone-700">
      {TARGET_TYPE_LABELS[targetType] ?? targetType.replace(/_/g, " ")}
    </span>
  );
}

function ModerationBadge({ status }: { status: string }) {
  if (status === "hidden" || status === "removed") {
    return (
      <span className="inline-flex items-center rounded-full bg-stone-300 px-2.5 py-0.5 text-xs font-semibold text-stone-700">
        {status === "removed" ? "Removed" : "Hidden by admin"}
      </span>
    );
  }
  if (status === "reported") {
    return (
      <span className="inline-flex items-center rounded-full bg-amber-100 px-2.5 py-0.5 text-xs font-medium text-amber-800">
        Reported
      </span>
    );
  }
  return (
    <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">
      Live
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
 *  - hide flagged media → status actioned + menu_item is_available=false or
 *    media moderation_status="hidden" (never a delete; Gap 5 column, no
 *    marker hacks)
 *  - unpublish review → status actioned + review published=false (Gap 2, via
 *    services/api unpublishReview — recomputes the aggregate rating)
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

  async function act(row: ContentReportRow, action: "dismiss" | "hide" | "correct" | "suspend" | "unpublish") {
    const token = currentStaffToken();
    if (!token) return;
    const note = (notes[row.id] ?? "").trim();
    let outcome: ActionResult;
    if (action === "dismiss") {
      outcome = await moderateContentReportFn({ data: { token, reportId: row.id, decision: "dismissed", note } });
    } else if (action === "hide") {
      outcome = await hideReportedMediaFn({ data: { token, reportId: row.id, note } });
    } else if (action === "unpublish") {
      outcome = await unpublishReviewFn({ data: { token, reportId: row.id, note } });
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
        Moderation reports on restaurant media, menu items and reviews. Hiding sets the media's
        moderation_status (never deletes); review reports can be unpublished; suspension is reserved for
        serious reports and suspends the restaurant immediately.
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
                : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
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
                  <div className="flex flex-wrap items-center gap-2">
                    <TargetBadge targetType={row.targetType} />
                    <ReasonBadge reason={row.reason} />
                    <StatusBadge status={row.status} />
                  </div>
                  <div className="mt-1 text-sm text-stone-500">
                    {row.restaurantName}
                    {row.menuItemId ? ` · menu item ${shortRef(row.menuItemId)}` : ""}
                    {row.mediaAssetId ? ` · media ${shortRef(row.mediaAssetId)}` : ""}
                    {row.reviewId ? ` · review ${shortRef(row.reviewId)}` : ""}
                    {row.createdAt ? ` · reported ${new Date(row.createdAt).toLocaleDateString()}` : ""}
                  </div>
                </div>
              </div>

              {/* Flagged media row: moderation status is the Gap-5 column. */}
              {row.mediaAssetId ? (
                <p className="mt-2 flex items-center gap-2 text-sm text-stone-600">
                  Media status: <ModerationBadge status={row.mediaModerationStatus || "live"} />
                </p>
              ) : null}

              {/* Flagged review detail (Gap 2): snippet + publish state. */}
              {row.reviewId ? (
                <div className="mt-2 rounded-lg bg-stone-50 px-3 py-2">
                  <p className="flex items-center gap-2 text-sm">
                    <span className="font-semibold text-amber-600">
                      {"★".repeat(Math.max(0, Math.min(5, row.reviewRating)))}
                    </span>
                    <span className={row.reviewPublished ? "text-green-700" : "text-stone-500"}>
                      {row.reviewPublished ? "Published" : "Unpublished"}
                    </span>
                  </p>
                  {row.reviewText ? <p className="mt-1 text-sm text-stone-600">“{row.reviewText}”</p> : null}
                </div>
              ) : null}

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
                {row.reviewId ? (
                  <Button onClick={() => void act(row, "unpublish")}>Unpublish review</Button>
                ) : (
                  <Button onClick={() => void act(row, "hide")}>Hide flagged media</Button>
                )}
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
