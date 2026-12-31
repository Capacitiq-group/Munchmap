/**
 * Reviews list (iteration-4 Gap 2 + iteration 6): published reviews for the
 * signed-in member's restaurant via reviewsListFn. Reviews are written by
 * customers on completed orders; the portal reads them and — since iteration
 * 6 — can REPORT a review, creating a content_reports row with
 * target_type="review" (membership-guarded server fn). Moderating
 * (unpublishing) a reported review stays an admin-app action.
 */
import { useState } from "react";
import { Button, Card, StatusBadge } from "@munchmap/ui";
import { reportReviewFn } from "../../server/reviews.js";
import { describeError } from "./orders.js";
import type { FnResult, ReportReviewDto, ReviewsListDto } from "../../lib/api-types.js";

const REPORT_REASONS: { value: string; label: string }[] = [
  { value: "wrong_info", label: "Wrong information" },
  { value: "inappropriate_content", label: "Inappropriate content" },
  { value: "ai_misrepresentation", label: "AI misrepresentation" },
  { value: "copyright", label: "Copyright" },
  { value: "other", label: "Other" },
];

function ReportDialog({
  reviewId,
  onClose,
}: {
  reviewId: string;
  onClose: () => void;
}) {
  const [reason, setReason] = useState("wrong_info");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    const result: FnResult<ReportReviewDto> = await reportReviewFn({
      data: { reviewId, reason, ...(note.trim() ? { note: note.trim() } : {}) },
    });
    setBusy(false);
    if (!result.ok) {
      setError(describeError(result.error));
      return;
    }
    setDone(result.data.reportId);
  }

  if (done) {
    return (
      <div className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
        Report filed — a MunchMap admin will review it.{" "}
        <button type="button" className="underline" onClick={onClose}>
          Close
        </button>
      </div>
    );
  }

  return (
    <div className="mt-2 rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 dark:border-stone-700 dark:bg-stone-800">
      <p className="text-xs font-medium uppercase tracking-wide text-stone-400">Report this review</p>
      <p className="mt-1 text-xs text-stone-500 dark:text-stone-400">
        Reports go to MunchMap moderation — you can't unpublish a review yourself.
      </p>
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <select
          value={reason}
          aria-label="Report reason"
          onChange={(event) => setReason(event.target.value)}
          className="rounded-lg border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-900"
        >
          {REPORT_REASONS.map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        <input
          value={note}
          maxLength={500}
          placeholder="Note (optional)"
          aria-label="Report note"
          onChange={(event) => setNote(event.target.value)}
          className="min-w-40 flex-1 rounded-lg border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-900"
        />
        <Button variant="secondary" disabled={busy} onClick={() => void submit()}>
          {busy ? "Reporting…" : "Submit report"}
        </Button>
        <Button variant="ghost" onClick={onClose} disabled={busy}>
          Cancel
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
    </div>
  );
}

export function ReviewsScreen({ data }: { data: ReviewsListDto | null }) {
  const [reportingId, setReportingId] = useState<string | null>(null);

  if (!data) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Reviews</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          Reviews could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Reviews</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Published guest feedback — one review per completed order. Read-only: moderation is handled by MunchMap, but
        you can report a review for admin review.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="rounded-lg bg-brand px-3 py-1.5 text-sm font-bold text-white">
          {data.averageRating.toFixed(1)} / 5
        </span>
        <span className="text-sm text-stone-600 dark:text-stone-300">
          {data.reviewCount} review{data.reviewCount === 1 ? "" : "s"} · kept up to date automatically as diners
          review their orders
        </span>
      </div>

      {data.reviews.length === 0 ? (
        <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            No published reviews yet — diners can rate the kitchen once their order completes.
          </p>
        </Card>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
          {data.reviews.map((review) => (
            <li key={review.id} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-amber-500">
                  {"★".repeat(review.rating)}
                  <span className="text-stone-300 dark:text-stone-600">{"★".repeat(5 - review.rating)}</span>
                </span>
                <span className="flex items-center gap-3">
                  <span className="text-xs text-stone-400">
                    {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ""}
                  </span>
                  {reportingId === review.id ? null : (
                    <button
                      type="button"
                      className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-600 hover:bg-stone-100 dark:border-stone-600 dark:text-stone-300 dark:hover:bg-stone-800"
                      onClick={() => setReportingId(review.id)}
                    >
                      Report
                    </button>
                  )}
                </span>
              </div>
              {reportingId === review.id ? (
                <ReportDialog reviewId={review.id} onClose={() => setReportingId(null)} />
              ) : (
                <>
                  {review.text ? (
                    <p className="text-sm text-stone-600 dark:text-stone-300">{review.text}</p>
                  ) : (
                    <p className="text-xs text-stone-400">Rated without a comment.</p>
                  )}
                </>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 flex items-center gap-2 text-xs text-stone-400">
        <StatusBadge status="active" /> published reviews only — reported reviews are queued for admin moderation.
      </p>
    </section>
  );
}
