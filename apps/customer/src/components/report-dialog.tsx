/**
 * Report dialog (iteration 3 §4 + iteration-4 Gap 2): the report button lives
 * on the profile header, in the image lightbox, on menu item detail rows and
 * on review rows. Writing goes through submitContentReportFn (authenticated;
 * six reasons only) with target_type matching the surface — review reports
 * carry the review id, image reports the media asset id. When the user is
 * not signed in we prompt for sign-in instead of opening the form.
 */
import { useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Card, Field, Input } from "@munchmap/ui";
import { CONTENT_REPORT_REASONS, CONTENT_REPORT_REASON_LABELS, type ContentReportReason } from "../lib/report-reasons";
import { buildReportRequest, type ReportTargetType } from "../lib/review-form";
import { submitContentReportFn } from "../server/reports";
import { currentCustomerToken } from "../lib/auth";

export interface ReportTarget {
  restaurantId: string;
  restaurantName: string;
  /** Which surface raised the report (content_reports.target_type). */
  targetType: ReportTargetType;
  menuItemId?: string;
  mediaAssetId?: string;
  reviewId?: string;
}

export function ReportDialog({
  target,
  open,
  onClose,
}: {
  target: ReportTarget;
  open: boolean;
  onClose: () => void;
}) {
  const [reason, setReason] = useState<ContentReportReason | "">("");
  const [note, setNote] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; message?: string } | null>(null);

  if (!open) return null;

  const token = currentCustomerToken();

  async function submit() {
    if (!token || !reason) return;
    setSubmitting(true);
    setResult(null);
    try {
      const built = buildReportRequest({
        restaurantId: target.restaurantId,
        targetType: target.targetType,
        ...(target.menuItemId ? { menuItemId: target.menuItemId } : {}),
        ...(target.mediaAssetId ? { mediaAssetId: target.mediaAssetId } : {}),
        ...(target.reviewId ? { reviewId: target.reviewId } : {}),
      });
      if (!built.ok) {
        setResult({ ok: false, message: built.error });
        return;
      }
      const outcome = await submitContentReportFn({
        data: {
          token,
          ...built.payload,
          reason,
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setResult(outcome.ok ? { ok: true } : { ok: false, message: outcome.message ?? outcome.code });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4"
      role="dialog"
      aria-modal="true"
      aria-label={`Report content — ${target.restaurantName}`}
    >
      <Card className="w-full max-w-lg">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-stone-800">Report content</h2>
            <p className="mt-1 text-sm text-stone-500">
              Flag something on {target.restaurantName} for moderation.
            </p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close report dialog" className="text-stone-400 hover:text-stone-600">
            Close
          </button>
        </div>

        {!token ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm text-stone-600">Sign in to report content — reports are tied to your account.</p>
            <div className="flex gap-2">
              <Link
                to="/sign-in"
                className="rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark"
              >
                Sign in
              </Link>
              <Button variant="secondary" onClick={onClose}>
                Not now
              </Button>
            </div>
          </div>
        ) : result?.ok ? (
          <p className="mt-4 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
            Thanks — the report was sent to moderation.
          </p>
        ) : (
          <div className="mt-4 flex flex-col gap-3">
            <fieldset>
              <legend className="mb-1 text-sm font-medium text-stone-700">Reason</legend>
              <div className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {CONTENT_REPORT_REASONS.map((r) => (
                  <label key={r} className="flex items-center gap-2 rounded-lg px-2 py-1.5 text-sm text-stone-700 hover:bg-stone-50">
                    <input
                      type="radio"
                      name="report-reason"
                      value={r}
                      checked={reason === r}
                      onChange={() => setReason(r)}
                    />
                    {CONTENT_REPORT_REASON_LABELS[r]}
                  </label>
                ))}
              </div>
            </fieldset>
            <Field label="Details (optional)">
              <Input value={note} onChange={(e) => setNote(e.target.value)} maxLength={1000} />
            </Field>
            {result && !result.ok ? <p className="text-sm text-red-600">{result.message}</p> : null}
            <div className="flex justify-end gap-2">
              <Button variant="ghost" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={() => void submit()} disabled={!reason || submitting}>
                {submitting ? "Sending…" : "Send report"}
              </Button>
            </div>
          </div>
        )}
      </Card>
    </div>
  );
}

/** The small "Report" button used on headers, lightboxes and dish rows. */
export function ReportButton({ onClick, label = "Report" }: { onClick: () => void; label?: string }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="rounded-lg border border-stone-300 bg-white/90 px-2.5 py-1 text-xs font-medium text-stone-600 hover:bg-white"
    >
      {label}
    </button>
  );
}
