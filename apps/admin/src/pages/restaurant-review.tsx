import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Field, Input, StatusBadge } from "@munchmap/ui";
import type { RestaurantReviewData } from "../server/data";
import { restaurantReviewFn } from "../server/data";
import {
  approveRestaurantFn,
  rejectRestaurantFn,
  reviewDocumentFn,
  suspendRestaurantFn,
  type ActionResult,
} from "../server/actions";
import { formatUnmetRequirements } from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

export interface RestaurantReviewPageProps {
  restaurantId: string;
}

export function RestaurantReviewPage({ restaurantId }: RestaurantReviewPageProps) {
  const navigate = useNavigate();
  const [data, setData] = useState<RestaurantReviewData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [rejectReason, setRejectReason] = useState("");
  const [decisionResult, setDecisionResult] = useState<ActionResult | null>(null);
  const [docResults, setDocResults] = useState<Record<string, ActionResult>>({});
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendResult, setSuspendResult] = useState<ActionResult | null>(null);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    try {
      const result = await restaurantReviewFn({ data: { token, restaurantId } });
      setData(result);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  }, [restaurantId]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  async function reviewDoc(doc: "coa" | "premises", decision: "approved" | "rejected", reason?: string) {
    const token = currentStaffToken();
    if (!token) return;
    const result = await reviewDocumentFn({
      data: { token, restaurantId, doc, decision, ...(reason ? { rejectionReason: reason } : {}) },
    });
    setDocResults((prev) => ({ ...prev, [`${doc}:${decision}`]: result }));
    if (result.ok) setReloadKey((k) => k + 1);
  }

  async function decide(kind: "approve" | "reject") {
    const token = currentStaffToken();
    if (!token) return;
    if (kind === "reject" && !rejectReason.trim()) {
      setDecisionResult({ ok: false, code: "reason_required", message: "A rejection reason is required." });
      return;
    }
    const result =
      kind === "approve"
        ? await approveRestaurantFn({ data: { token, restaurantId } })
        : await rejectRestaurantFn({ data: { token, restaurantId, reason: rejectReason.trim() } });
    setDecisionResult(result);
    if (result.ok) setReloadKey((k) => k + 1);
  }

  async function suspend() {
    const token = currentStaffToken();
    if (!token) return;
    if (!suspendReason.trim()) {
      setSuspendResult({ ok: false, code: "reason_required", message: "A suspension reason is required." });
      return;
    }
    const result = await suspendRestaurantFn({ data: { token, restaurantId, reason: suspendReason.trim() } });
    setSuspendResult(result);
    if (result.ok) setReloadKey((k) => k + 1);
  }

  if (error) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Card className="border-red-200">
          <p className="text-sm text-red-600">{error}</p>
          <button onClick={() => void navigate({ to: "/" })} className="mt-3 text-sm font-medium text-brand hover:underline">
            Back to queue
          </button>
        </Card>
      </main>
    );
  }
  if (!data) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Card>
          <p className="text-sm text-stone-500">Loading review…</p>
        </Card>
      </main>
    );
  }

  const unmet = data.checks.filter((c) => !c.met);

  return (
    <main className="mx-auto max-w-3xl px-4 py-8">
      <div className="flex items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-stone-800">{data.restaurant.name}</h1>
        <div className="flex items-center gap-2">
          <StatusBadge status={data.restaurant.status} />
          <StatusBadge status={data.restaurant.verificationStatus} />
        </div>
      </div>
      <p className="mt-1 text-sm text-stone-500">
        {data.restaurant.city || "No city"} · slug <span className="font-mono">{data.restaurant.slug}</span> ·
        delivery mode {data.restaurant.deliveryMode || "—"} · Paystack subaccount{" "}
        {data.restaurant.paystackSubaccountPresent ? "present" : "missing"} ·{" "}
        <span className={data.restaurant.deliveryEnabled ? "text-stone-700" : "text-stone-400"}>
          delivery {data.restaurant.deliveryEnabled ? "on" : "off"}
        </span>{" "}
        ·{" "}
        <span className={data.restaurant.collectionEnabled ? "text-stone-700" : "text-stone-400"}>
          collection {data.restaurant.collectionEnabled ? "on" : "off"}
        </span>
      </p>

      {/* KYC status card */}
      <Card className="mt-6">
        <h2 className="font-semibold text-stone-800">KYC status</h2>
        {data.kyc ? (
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
            <dt className="text-stone-500">Trader type</dt>
            <dd className="text-stone-800">{data.kyc.traderType || "—"}</dd>
            <dt className="text-stone-500">Didit status</dt>
            <dd className="text-stone-800">
              <StatusBadge status={data.kyc.diditStatus || "unknown"} />
            </dd>
            <dt className="text-stone-500">Overall</dt>
            <dd className="text-stone-800">
              <StatusBadge status={data.kyc.overallStatus || "unknown"} />
            </dd>
            <dt className="text-stone-500">Live</dt>
            <dd className="text-stone-800">{data.kyc.isLive ? "Yes" : "No"}</dd>
            <dt className="text-stone-500">Submitted</dt>
            <dd className="text-stone-800">
              {data.kyc.submittedAt ? new Date(data.kyc.submittedAt).toLocaleString() : "—"}
            </dd>
            {data.kyc.rejectionReason ? (
              <>
                <dt className="text-stone-500">Previous rejection reason</dt>
                <dd className="text-stone-800">{data.kyc.rejectionReason}</dd>
              </>
            ) : null}
          </dl>
        ) : (
          <p className="mt-2 text-sm text-stone-500">No verification session started yet.</p>
        )}
        {/* Raw didit_decision JSON is deliberately never rendered — status
            selects only. */}
      </Card>

      {/* Documents card */}
      <Card className="mt-4">
        <h2 className="font-semibold text-stone-800">Documents</h2>
        {data.kyc ? (
          <div className="mt-3 grid gap-4 sm:grid-cols-2">
            {(
              [
                { doc: "coa" as const, label: "Certificate of Acceptability", status: data.kyc.coaStatus, present: data.kyc.coaFilePresent },
                { doc: "premises" as const, label: "Premises photo", status: data.kyc.premisesStatus, present: data.kyc.premisesFilePresent },
              ]
            ).map((entry) => (
              <div key={entry.doc} className="rounded-lg border border-stone-200 p-3">
                <div className="flex items-center justify-between">
                  <span className="font-medium text-stone-700">{entry.label}</span>
                  <StatusBadge status={entry.status || "pending"} />
                </div>
                <p className="mt-1 text-xs text-stone-400">{entry.present ? "File uploaded" : "No file uploaded"}</p>
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <Button variant="secondary" onClick={() => void reviewDoc(entry.doc, "approved")}>
                    Approve
                  </Button>
                  <Button variant="danger" onClick={() => void reviewDoc(entry.doc, "rejected", "Document rejected by reviewer")}>
                    Reject
                  </Button>
                </div>
                {Object.entries(docResults)
                  .filter(([key]) => key.startsWith(`${entry.doc}:`))
                  .map(([key, result]) => (
                    <p key={key} className={`mt-2 text-xs ${result.ok ? "text-green-700" : "text-red-600"}`}>
                      {result.ok ? "Saved." : result.message}
                    </p>
                  ))}
              </div>
            ))}
          </div>
        ) : (
          <p className="mt-2 text-sm text-stone-500">No documents to review yet.</p>
        )}
      </Card>

      {/* Payout card — bank name + verified_at ONLY, never account numbers */}
      <Card className="mt-4">
        <h2 className="font-semibold text-stone-800">Payout account</h2>
        {data.payout ? (
          <div className="mt-2 text-sm text-stone-700">
            <div>
              Bank: <span className="font-medium">{data.payout.bankName || "—"}</span>
            </div>
            <div className="text-stone-500">
              Verified at: {data.payout.verifiedAt ? new Date(data.payout.verifiedAt).toLocaleString() : "not verified"}
            </div>
            <p className="mt-2 text-xs text-stone-400">
              Account numbers are never displayed or exported from this console.
            </p>
          </div>
        ) : (
          <p className="mt-2 text-sm text-stone-500">No payout account captured yet.</p>
        )}
      </Card>

      {/* Requirements checklist */}
      <Card className="mt-4">
        <h2 className="font-semibold text-stone-800">Approval requirements</h2>
        <ul className="mt-3 flex flex-col gap-1.5 text-sm">
          {data.checks.map((check) => (
            <li key={check.requirement} className="flex items-start gap-2">
              <span className={check.met ? "text-green-600" : "text-red-500"}>{check.met ? "✓" : "✗"}</span>
              <span>
                <span className="font-medium text-stone-700">{check.requirement}</span>
                <span className="text-stone-400"> — {check.detail}</span>
              </span>
            </li>
          ))}
        </ul>
      </Card>

      {/* Final decision card */}
      <Card className="mt-4">
        <h2 className="font-semibold text-stone-800">Final decision</h2>
        <div className="mt-3 flex flex-col gap-3">
          <div className="flex flex-wrap items-center gap-3">
            <Button onClick={() => void decide("approve")}>
              Approve restaurant
            </Button>
            {unmet.length > 0 ? (
              <span className="text-xs text-stone-400">
                Server-side gate will reject with the unmet list below if you approve now.
              </span>
            ) : null}
          </div>
          <Field label="Rejection reason (required to reject)">
            <Input
              value={rejectReason}
              onChange={(e) => setRejectReason(e.target.value)}
              placeholder="e.g. Certificate of Acceptability expired"
              maxLength={500}
            />
          </Field>
          <Button variant="danger" onClick={() => void decide("reject")} disabled={!rejectReason.trim()}>
            Reject with reason
          </Button>
          {decisionResult ? (
            <div
              className={`rounded-lg px-3 py-2 text-sm ${
                decisionResult.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
              }`}
            >
              {decisionResult.ok ? (
                <span>Decision applied.</span>
              ) : (
                <span>
                  {decisionResult.code === "requirements_unmet" && decisionResult.message ? (
                    <>
                      <span className="font-medium">Unmet requirements:</span>
                      <ul className="mt-1 list-disc pl-5">
                        {formatUnmetRequirements(decisionResult.message).map((req) => (
                          <li key={req}>{req}</li>
                        ))}
                      </ul>
                    </>
                  ) : (
                    decisionResult.message ?? decisionResult.code
                  )}
                </span>
              )}
            </div>
          ) : null}
        </div>
      </Card>

      {/* Suspension — a superuser-side status change; reason lands on the KYC record */}
      {data.restaurant.status !== "suspended" ? (
        <Card className="mt-4">
          <h2 className="font-semibold text-stone-800">Suspend restaurant</h2>
          <p className="mt-1 text-sm text-stone-500">
            Suspends trading immediately (restaurants.status = suspended) and records the reason on the KYC record.
            Use rejection above for verification declines — suspension is for live restaurants.
          </p>
          <div className="mt-3 flex flex-col gap-3">
            <Field label="Suspension reason (required)">
              <Input
                value={suspendReason}
                onChange={(e) => setSuspendReason(e.target.value)}
                placeholder="e.g. Repeated food-safety complaints under review"
                maxLength={500}
              />
            </Field>
            <Button variant="danger" onClick={() => void suspend()} disabled={!suspendReason.trim()}>
              Suspend restaurant
            </Button>
            {suspendResult ? (
              <div
                className={`rounded-lg px-3 py-2 text-sm ${
                  suspendResult.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
                }`}
              >
                {suspendResult.ok ? "Restaurant suspended." : suspendResult.message ?? suspendResult.code}
              </div>
            ) : null}
          </div>
        </Card>
      ) : (
        <Card className="mt-4 border-red-200">
          <p className="text-sm text-red-700">This restaurant is currently suspended.</p>
        </Card>
      )}
    </main>
  );
}
