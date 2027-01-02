/**
 * Restaurant detail screen (iteration 6 §5) — ONE screen with everything:
 * profile, KYC (+ manual override), hours (operating + special-hours
 * editing), menu summary, subscription state, recent orders, disputes and
 * moderation reports, and the admin audit log. Tabs render from a single
 * restaurantDetailFn load.
 *
 * MANUAL KYC OVERRIDE (iteration 6 §1): sets the kyc_verifications row to
 * the full approved state (creating it when none exists) via kycOverrideFn,
 * which also writes the kyc_override admin_audit_log entry. The banner
 * warns staff that overrides are temporary.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Field, Input, Money, StatusBadge, BUTTON_STYLES } from "@numo/ui";
import { formatUnmetRequirements, humanizeReportReason } from "../lib/validation";
import { humanizeAuditAction } from "../lib/audit";
import { currentStaffToken, useStaffAuth } from "../lib/auth";
import { restaurantDetailFn, type RestaurantDetailData } from "../server/data";
import {
  addSpecialHoursFn,
  approveRestaurantFn,
  deleteSpecialHoursFn,
  kycOverrideFn,
  rejectRestaurantFn,
  reviewDocumentFn,
  suspendRestaurantFn,
  type ActionResult,
} from "../server/actions";
import { SubscriptionActionsCard } from "../components/subscription-actions";
import {
  ActionOutcome,
  CardSkeleton,
  EmptyState,
  SignInPrompt,
  useStaffErrorRedirect,
} from "../components/staff-ui";

const DAY_LABELS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

const TABS = [
  { value: "overview", label: "Overview" },
  { value: "hours", label: "Hours" },
  { value: "menu", label: "Menu" },
  { value: "orders", label: "Orders" },
  { value: "billing", label: "Billing" },
  { value: "disputes", label: "Disputes & reports" },
  { value: "audit", label: "Audit log" },
] as const;

type Tab = (typeof TABS)[number]["value"];

function fmtDate(iso: string): string {
  return iso ? new Date(iso).toLocaleDateString() : "—";
}

function fmtDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

function AuditRows({ entries }: { entries: RestaurantDetailData["auditLog"] }) {
  if (entries.length === 0) {
    return <EmptyState title="No audit entries for this restaurant yet." hint="Manual overrides (KYC, billing) appear here." />;
  }
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-line text-left text-ink-soft">
          <th className="px-3 py-2 font-medium">When</th>
          <th className="px-3 py-2 font-medium">Action</th>
          <th className="px-3 py-2 font-medium">Target</th>
          <th className="px-3 py-2 font-medium">Reason</th>
          <th className="px-3 py-2 font-medium">Actor</th>
        </tr>
      </thead>
      <tbody>
        {entries.map((entry) => (
          <tr key={entry.id} className="border-b border-wash-2 last:border-0 align-top hover:bg-wash">
            <td className="whitespace-nowrap px-3 py-2 text-ink-soft">{fmtDateTime(entry.createdAt)}</td>
            <td className="px-3 py-2 font-medium text-ink">{humanizeAuditAction(entry.action)}</td>
            <td className="px-3 py-2 font-mono text-xs text-ink-soft">
              {entry.targetCollection}/{entry.targetId.slice(0, 8)}…
            </td>
            <td className="px-3 py-2 text-ink-deep">{entry.reason}</td>
            <td className="px-3 py-2 text-ink-soft">{entry.actorEmail || "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function HoursTab({ data, onChanged }: { data: RestaurantDetailData; onChanged: () => void }) {
  // ---- special hours add form
  const [date, setDate] = useState("");
  const [status, setStatus] = useState<"open" | "closed">("closed");
  const [openTime, setOpenTime] = useState("");
  const [closeTime, setCloseTime] = useState("");
  const [note, setNote] = useState("");
  const [formError, setFormError] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function addSpecialDay() {
    const token = currentStaffToken();
    if (!token) return;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      setFormError("Pick a date (YYYY-MM-DD).");
      return;
    }
    if (status === "open" && (!/^\d{2}:\d{2}$/.test(openTime) || !/^\d{2}:\d{2}$/.test(closeTime))) {
      setFormError("An opening override needs open and close times (HH:MM).");
      return;
    }
    setFormError(null);
    setBusy(true);
    try {
      const outcome = await addSpecialHoursFn({
        data: {
          token,
          restaurantId: data.restaurant.id,
          date,
          status,
          ...(status === "open" ? { openTime, closeTime } : {}),
          ...(note.trim() ? { note: note.trim() } : {}),
        },
      });
      setResult(outcome);
      if (outcome.ok) {
        setDate("");
        setOpenTime("");
        setCloseTime("");
        setNote("");
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  async function removeSpecialDay(id: string) {
    const token = currentStaffToken();
    if (!token) return;
    const outcome = await deleteSpecialHoursFn({ data: { token, specialHoursId: id } });
    setResult(outcome);
    if (outcome.ok) onChanged();
  }

  return (
    <div className="mt-4 flex flex-col gap-4">
      <Card>
        <h2 className="font-semibold text-ink">Operating hours (weekly template)</h2>
        {data.operatingHours.length === 0 ? (
          <div className="mt-3">
            <EmptyState title="No operating hours configured." hint="The owner sets these from the restaurant portal." />
          </div>
        ) : (
          <table className="mt-3 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-soft">
                <th className="px-3 py-2 font-medium">Day</th>
                <th className="px-3 py-2 font-medium">Open</th>
                <th className="px-3 py-2 font-medium">Close</th>
                <th className="px-3 py-2 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {data.operatingHours.map((h) => (
                <tr key={h.id} className="border-b border-wash-2 last:border-0">
                  <td className="px-3 py-2 text-ink">{DAY_LABELS[h.dayOfWeek] ?? h.dayOfWeek}</td>
                  <td className="px-3 py-2 text-ink-soft-2">{h.openTime || "—"}</td>
                  <td className="px-3 py-2 text-ink-soft-2">{h.closeTime || "—"}</td>
                  <td className="px-3 py-2">
                    {h.isClosed ? <StatusBadge status="closed" /> : <StatusBadge status="active" />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-2 text-xs text-ink-mute">
          Weekly hours belong to the restaurant portal — this console overrides only special dates below.
        </p>
      </Card>

      <Card>
        <h2 className="font-semibold text-ink">Special hours (admin override)</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Add or delete date-specific overrides — public hours resolution applies these over the weekly template.
        </p>
        <div className="mt-3 grid gap-3 sm:grid-cols-6 sm:items-end">
          <Field label="Date">
            <Input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
          </Field>
          <Field label="Status">
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value === "open" ? "open" : "closed")}
              className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark focus:ring-1 focus:ring-brand-dark"
            >
              <option value="closed">Closed</option>
              <option value="open">Open</option>
            </select>
          </Field>
          {status === "open" ? (
            <>
              <Field label="Open HH:MM">
                <Input value={openTime} onChange={(e) => setOpenTime(e.target.value)} placeholder="09:00" maxLength={5} />
              </Field>
              <Field label="Close HH:MM">
                <Input value={closeTime} onChange={(e) => setCloseTime(e.target.value)} placeholder="17:00" maxLength={5} />
              </Field>
            </>
          ) : null}
          <div className="sm:col-span-2">
            <Field label="Note">
              <Input value={note} onChange={(e) => setNote(e.target.value)} placeholder="e.g. Public holiday" maxLength={300} />
            </Field>
          </div>
        </div>
        <div className="mt-3">
          <Button disabled={busy || !date} onClick={() => void addSpecialDay()}>
            Add special hours entry
          </Button>
        </div>
        {formError ? <p className="mt-2 text-sm text-red-600">{formError}</p> : null}
        <div className="mt-2">
          <ActionOutcome result={result} okMessage="Special hours saved." />
        </div>

        {data.specialHours.length === 0 ? (
          <div className="mt-4">
            <EmptyState title="No special hours overrides." hint="The weekly template applies to every day." />
          </div>
        ) : (
          <table className="mt-4 w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-soft">
                <th className="px-3 py-2 font-medium">Date</th>
                <th className="px-3 py-2 font-medium">Status</th>
                <th className="px-3 py-2 font-medium">Times</th>
                <th className="px-3 py-2 font-medium">Note</th>
                <th className="px-3 py-2 font-medium"> </th>
              </tr>
            </thead>
            <tbody>
              {data.specialHours.map((s) => (
                <tr key={s.id} className="border-b border-wash-2 last:border-0">
                  <td className="px-3 py-2 font-mono text-ink">{fmtDate(s.date)}</td>
                  <td className="px-3 py-2">
                    <StatusBadge status={s.status} />
                  </td>
                  <td className="px-3 py-2 text-ink-soft-2">
                    {s.status === "open" ? `${s.openTime || "—"} – ${s.closeTime || "—"}` : "closed all day"}
                  </td>
                  <td className="px-3 py-2 text-ink-soft-2">{s.note || "—"}</td>
                  <td className="px-3 py-2 text-right">
                    <button
                      type="button"
                      className={`rounded-lg px-3 py-1.5 text-sm font-medium transition ${BUTTON_STYLES.danger}`}
                      onClick={() => void removeSpecialDay(s.id)}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
    </div>
  );
}

export function RestaurantDetailPage({ restaurantId }: { restaurantId: string }) {
  const navigate = useNavigate();
  const { user } = useStaffAuth();
  const onStaffError = useStaffErrorRedirect();
  const [data, setData] = useState<RestaurantDetailData | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [tab, setTab] = useState<Tab>("overview");

  // ---- KYC override state
  const [overrideReason, setOverrideReason] = useState("");
  const [overrideResult, setOverrideResult] = useState<ActionResult | null>(null);
  const [overrideBusy, setOverrideBusy] = useState(false);

  // ---- review-decision state (carried over from the review screen)
  const [rejectReason, setRejectReason] = useState("");
  const [decisionResult, setDecisionResult] = useState<ActionResult | null>(null);
  const [docResults, setDocResults] = useState<Record<string, ActionResult>>({});
  const [suspendReason, setSuspendReason] = useState("");
  const [suspendResult, setSuspendResult] = useState<ActionResult | null>(null);

  const reload = useCallback(() => setReloadKey((k) => k + 1), []);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    try {
      const result = await restaurantDetailFn({ data: { token, restaurantId } });
      setData(result);
      setLoadError(null);
    } catch (err) {
      if (!onStaffError(err)) {
        setLoadError(err instanceof Error ? err.message : String(err));
      }
    }
  }, [restaurantId, onStaffError]);

  useEffect(() => {
    void load();
  }, [load, reloadKey]);

  if (!user) {
    return <SignInPrompt title="Staff sign-in required for restaurant details" />;
  }

  if (loadError) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Card className="border-red-200">
          <p className="text-sm text-red-600">{loadError}</p>
          <button
            onClick={() => void navigate({ to: "/" })}
            className="mt-3 text-sm font-medium text-brand hover:underline"
          >
            Back to queue
          </button>
        </Card>
      </main>
    );
  }

  if (!data) {
    return (
      <main className="mx-auto max-w-5xl px-4 py-8">
        <h1 className="text-2xl font-bold text-ink">Restaurant detail</h1>
        <div className="mt-4">
          <CardSkeleton lines={8} />
        </div>
      </main>
    );
  }

  const kycOverrides = data.auditLog.filter(
    (e) => e.action === "kyc_override" && e.targetCollection === "restaurants",
  );

  async function reviewDoc(doc: "coa" | "premises", decision: "approved" | "rejected", reason?: string) {
    const token = currentStaffToken();
    if (!token) return;
    const result = await reviewDocumentFn({
      data: { token, restaurantId, doc, decision, ...(reason ? { rejectionReason: reason } : {}) },
    });
    setDocResults((prev) => ({ ...prev, [`${doc}:${decision}`]: result }));
    if (result.ok) reload();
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
    if (result.ok) reload();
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
    if (result.ok) reload();
  }

  async function overrideKyc() {
    const token = currentStaffToken();
    if (!token) return;
    if (!overrideReason.trim()) {
      setOverrideResult({ ok: false, code: "reason_required", message: "A reason is required — it is written to the audit log." });
      return;
    }
    setOverrideBusy(true);
    try {
      const result = await kycOverrideFn({ data: { token, restaurantId, reason: overrideReason.trim() } });
      setOverrideResult(result);
      if (result.ok) {
        setOverrideReason("");
        reload();
      }
    } finally {
      setOverrideBusy(false);
    }
  }

  const unmet = data.checks.filter((c) => !c.met);
  const r = data.restaurant;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold text-ink">{r.name}</h1>
        <div className="flex items-center gap-2">
          <StatusBadge status={r.status} />
          <StatusBadge status={r.verificationStatus} />
        </div>
      </div>
      <p className="mt-1 text-sm text-ink-soft">
        {r.city || "No city"} · slug <span className="font-mono">{r.slug}</span> · organisation{" "}
        {r.organisationName || "—"} · delivery mode {r.deliveryMode || "—"} · Paystack subaccount{" "}
        {r.paystackSubaccountPresent ? "present" : "missing"} ·{" "}
        <span className={r.deliveryEnabled ? "text-ink-deep" : "text-ink-mute"}>
          delivery {r.deliveryEnabled ? "on" : "off"}
        </span>{" "}
        ·{" "}
        <span className={r.collectionEnabled ? "text-ink-deep" : "text-ink-mute"}>
          collection {r.collectionEnabled ? "on" : "off"}
        </span>
      </p>

      {/* -------------------------------------------------------- tabs */}
      <div className="mt-5 flex flex-wrap gap-2 border-b border-line pb-2">
        {TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setTab(t.value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              tab === t.value ? "bg-brand text-white" : "border border-line-strong bg-white text-ink-deep hover:border-brand"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* ------------------------------------------------------ OVERVIEW */}
      {tab === "overview" ? (
        <div className="mt-4 flex flex-col gap-4">
          <Card>
            <h2 className="font-semibold text-ink">Profile</h2>
            <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
              <dt className="text-ink-soft">Name</dt>
              <dd className="text-ink">{r.name}</dd>
              <dt className="text-ink-soft">Slug</dt>
              <dd className="font-mono text-ink">{r.slug}</dd>
              <dt className="text-ink-soft">Status</dt>
              <dd>
                <StatusBadge status={r.status} />
              </dd>
              <dt className="text-ink-soft">Verification</dt>
              <dd>
                <StatusBadge status={r.verificationStatus} />
              </dd>
              <dt className="text-ink-soft">City</dt>
              <dd className="text-ink">{r.city || "—"}</dd>
              <dt className="text-ink-soft">Organisation</dt>
              <dd className="text-ink">{r.organisationName || "—"}</dd>
              <dt className="text-ink-soft">Created</dt>
              <dd className="text-ink">{fmtDateTime(r.createdAt)}</dd>
            </dl>
          </Card>

          <Card>
            <h2 className="font-semibold text-ink">KYC status</h2>
            {data.kyc ? (
              <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm">
                <dt className="text-ink-soft">Trader type</dt>
                <dd className="text-ink">{data.kyc.traderType || "—"}</dd>
                <dt className="text-ink-soft">Didit status</dt>
                <dd>
                  <StatusBadge status={data.kyc.diditStatus || "unknown"} />
                </dd>
                <dt className="text-ink-soft">Overall</dt>
                <dd>
                  <StatusBadge status={data.kyc.overallStatus || "unknown"} />
                </dd>
                <dt className="text-ink-soft">Live</dt>
                <dd className="text-ink">{data.kyc.isLive ? "Yes" : "No"}</dd>
                <dt className="text-ink-soft">COA</dt>
                <dd>
                  <StatusBadge status={data.kyc.coaStatus || "pending"} />
                </dd>
                <dt className="text-ink-soft">Premises</dt>
                <dd>
                  <StatusBadge status={data.kyc.premisesStatus || "pending"} />
                </dd>
                <dt className="text-ink-soft">Submitted</dt>
                <dd className="text-ink">{fmtDateTime(data.kyc.submittedAt)}</dd>
                {data.kyc.rejectionReason ? (
                  <>
                    <dt className="text-ink-soft">Rejection reason</dt>
                    <dd className="text-ink">{data.kyc.rejectionReason}</dd>
                  </>
                ) : null}
              </dl>
            ) : (
              <p className="mt-2 text-sm text-ink-soft">No verification session started yet.</p>
            )}
          </Card>

          {/* Manual KYC override — audited, banner warns it is temporary */}
          <Card className="border-amber-300">
            <h2 className="font-semibold text-ink">Manual KYC override</h2>
            <div className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Manual overrides are temporary — revert when Didit is live.
            </div>
            <p className="mt-2 text-xs text-ink-soft">
              Sets kyc_verifications to Didit “Approved”, overall “approved”, live, COA + premises “approved”
              (creating the row when none exists) and writes a kyc_override entry to the append-only audit log.
            </p>
            <div className="mt-3">
              <Field label="Reason (required — written to admin_audit_log)">
                <textarea
                  value={overrideReason}
                  onChange={(e) => setOverrideReason(e.target.value)}
                  placeholder="e.g. Didit outage blocking pilot launch — approved manually, revert when Didit is live"
                  rows={3}
                  maxLength={500}
                  className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark focus:ring-1 focus:ring-brand-dark"
                />
              </Field>
              <div className="mt-3">
                <Button disabled={overrideBusy || !overrideReason.trim()} onClick={() => void overrideKyc()}>
                  Override KYC (manual)
                </Button>
              </div>
            </div>
            <div className="mt-2">
              <ActionOutcome result={overrideResult} okMessage="KYC override applied and audited." />
            </div>
            <h3 className="mt-4 text-sm font-semibold text-ink-deep">
              Existing overrides for this restaurant ({kycOverrides.length})
            </h3>
            {kycOverrides.length === 0 ? (
              <p className="mt-1 text-xs text-ink-mute">None recorded.</p>
            ) : (
              <ul className="mt-2 flex flex-col gap-2">
                {kycOverrides.map((entry) => (
                  <li key={entry.id} className="rounded-lg border border-line bg-wash px-3 py-2 text-xs">
                    <span className="font-medium text-ink-deep">{fmtDateTime(entry.createdAt)}</span>
                    <span className="text-ink-soft"> by {entry.actorEmail || "staff"}</span>
                    <p className="mt-1 text-ink-deep">{entry.reason}</p>
                  </li>
                ))}
              </ul>
            )}
          </Card>

          <Card>
            <h2 className="font-semibold text-ink">Documents</h2>
            {data.kyc ? (
              <div className="mt-3 grid gap-4 sm:grid-cols-2">
                {[
                  {
                    doc: "coa" as const,
                    label: "Certificate of Acceptability",
                    status: data.kyc.coaStatus,
                    present: data.kyc.coaFilePresent,
                  },
                  {
                    doc: "premises" as const,
                    label: "Premises photo",
                    status: data.kyc.premisesStatus,
                    present: data.kyc.premisesFilePresent,
                  },
                ].map((entry) => (
                  <div key={entry.doc} className="rounded-lg border border-line p-3">
                    <div className="flex items-center justify-between">
                      <span className="font-medium text-ink-deep">{entry.label}</span>
                      <StatusBadge status={entry.status || "pending"} />
                    </div>
                    <p className="mt-1 text-xs text-ink-mute">{entry.present ? "File uploaded" : "No file uploaded"}</p>
                    <div className="mt-3 flex flex-wrap items-center gap-2">
                      <Button variant="secondary" onClick={() => void reviewDoc(entry.doc, "approved")}>
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        onClick={() => void reviewDoc(entry.doc, "rejected", "Document rejected by reviewer")}
                      >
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
              <p className="mt-2 text-sm text-ink-soft">No documents to review yet.</p>
            )}
          </Card>

          <Card>
            <h2 className="font-semibold text-ink">Payout account</h2>
            {data.payout ? (
              <div className="mt-2 text-sm text-ink-deep">
                <div>
                  Bank: <span className="font-medium">{data.payout.bankName || "—"}</span>
                </div>
                <div className="text-ink-soft">
                  Verified at: {data.payout.verifiedAt ? fmtDateTime(data.payout.verifiedAt) : "not verified"}
                </div>
                <p className="mt-2 text-xs text-ink-mute">
                  Account numbers are never displayed or exported from this console.
                </p>
              </div>
            ) : (
              <p className="mt-2 text-sm text-ink-soft">No payout account captured yet.</p>
            )}
          </Card>

          <Card>
            <h2 className="font-semibold text-ink">Approval requirements</h2>
            <ul className="mt-3 flex flex-col gap-1.5 text-sm">
              {data.checks.map((check) => (
                <li key={check.requirement} className="flex items-start gap-2">
                  <span className={check.met ? "text-green-600" : "text-red-500"}>{check.met ? "✓" : "✗"}</span>
                  <span>
                    <span className="font-medium text-ink-deep">{check.requirement}</span>
                    <span className="text-ink-mute"> — {check.detail}</span>
                  </span>
                </li>
              ))}
            </ul>
          </Card>

          <Card>
            <h2 className="font-semibold text-ink">Final decision</h2>
            <div className="mt-3 flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                <Button onClick={() => void decide("approve")}>Approve restaurant</Button>
                {unmet.length > 0 ? (
                  <span className="text-xs text-ink-mute">
                    The server-side gate rejects with the unmet list below if you approve now (a manual KYC override
                    clears the KYC/document gates).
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

          {r.status !== "suspended" ? (
            <Card>
              <h2 className="font-semibold text-ink">Suspend restaurant</h2>
              <p className="mt-1 text-sm text-ink-soft">
                Suspends trading immediately (restaurants.status = suspended) and records the reason on the KYC record.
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
                <ActionOutcome result={suspendResult} okMessage="Restaurant suspended." />
              </div>
            </Card>
          ) : (
            <Card className="border-red-200">
              <p className="text-sm text-red-700">This restaurant is currently suspended.</p>
            </Card>
          )}
        </div>
      ) : null}

      {/* -------------------------------------------------------- HOURS */}
      {tab === "hours" ? <HoursTab data={data} onChanged={reload} /> : null}

      {/* -------------------------------------------------------- MENU */}
      {tab === "menu" ? (
        <Card className="mt-4">
          <h2 className="font-semibold text-ink">Menu summary</h2>
          <p className="mt-1 text-sm text-ink-soft">
            {data.menu.categoriesCount} categories · {data.menu.itemsCount} items (newest {data.menu.sample.length}{" "}
            sampled)
          </p>
          {data.menu.itemsCount === 0 ? (
            <div className="mt-3">
              <EmptyState title="No menu items yet." hint="The owner builds the menu from the restaurant portal." />
            </div>
          ) : (
            <table className="mt-3 w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-soft">
                  <th className="px-3 py-2 font-medium">Item</th>
                  <th className="px-3 py-2 font-medium">Category</th>
                  <th className="px-3 py-2 font-medium">Price</th>
                  <th className="px-3 py-2 font-medium">Available</th>
                </tr>
              </thead>
              <tbody>
                {data.menu.sample.map((item) => (
                  <tr key={item.id} className="border-b border-wash-2 last:border-0">
                    <td className="px-3 py-2 font-medium text-ink">{item.name}</td>
                    <td className="px-3 py-2 text-ink-soft-2">{item.category}</td>
                    <td className="px-3 py-2">
                      <Money cents={item.priceCents} className="text-ink" />
                    </td>
                    <td className="px-3 py-2">
                      {item.isAvailable ? <StatusBadge status="active" /> : <StatusBadge status="cancelled" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </Card>
      ) : null}

      {/* ------------------------------------------------------ ORDERS */}
      {tab === "orders" ? (
        <Card className="mt-4 overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-line text-left text-ink-soft">
                <th className="px-4 py-3 font-medium">Reference</th>
                <th className="px-4 py-3 font-medium">Channel</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Payment</th>
                <th className="px-4 py-3 font-medium">Total</th>
                <th className="px-4 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {data.recentOrders.map((o) => (
                <tr key={o.id} className="border-b border-wash-2 last:border-0 hover:bg-wash">
                  <td className="px-4 py-3 font-mono text-ink">{o.orderReference || o.id}</td>
                  <td className="px-4 py-3 text-ink-soft-2">{o.channel.toLowerCase().replace(/_/g, " ")}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={o.status} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={o.paymentStatus} />
                  </td>
                  <td className="px-4 py-3">
                    <Money cents={o.orderTotalCents} className="text-ink" />
                  </td>
                  <td className="px-4 py-3 text-ink-soft">{fmtDateTime(o.createdAt)}</td>
                </tr>
              ))}
              {data.recentOrders.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-6 text-center text-ink-soft">
                    No orders for this restaurant yet.
                  </td>
                </tr>
              ) : null}
            </tbody>
          </table>
        </Card>
      ) : null}

      {/* ----------------------------------------------------- BILLING */}
      {tab === "billing" ? (
        <div className="mt-4">
          {r.organisationId ? (
            <>
              {data.waiver ? (
                <div className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
                  Pilot waiver in effect for this organisation: “{data.waiver.reason}” —{" "}
                  {fmtDateTime(data.waiver.createdAt)} by {data.waiver.actorEmail || "staff"}.
                </div>
              ) : null}
              {data.subscription ? (
                <Card className="mb-3">
                  <h2 className="font-semibold text-ink">Subscription state</h2>
                  <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-3">
                    <dt className="text-ink-soft">Plan</dt>
                    <dd className="capitalize text-ink">{data.subscription.planId}</dd>
                    <dt className="text-ink-soft">Status</dt>
                    <dd>
                      <StatusBadge status={data.subscription.status} />
                    </dd>
                    <dt className="text-ink-soft">Price</dt>
                    <dd>
                      <Money cents={data.subscription.priceCents} className="text-ink" />
                    </dd>
                    <dt className="text-ink-soft">Period ends</dt>
                    <dd className="text-ink">{fmtDate(data.subscription.currentPeriodEnd)}</dd>
                    <dt className="text-ink-soft">Trial ends</dt>
                    <dd className="text-ink">{fmtDate(data.subscription.trialEndsAt)}</dd>
                    <dt className="text-ink-soft">Flags</dt>
                    <dd className="text-ink">
                      {data.subscription.ordersDisabled ? "orders disabled" : "orders allowed"}
                      {data.subscription.cancelAtPeriodEnd ? " · cancels at period end" : ""}
                    </dd>
                  </dl>
                </Card>
              ) : (
                <EmptyState
                  title="No subscription row for this organisation."
                  hint="Waivers are audit-only; “Mark paid” creates the subscriptions row."
                />
              )}
              <SubscriptionActionsCard
                organisationId={r.organisationId}
                organisationName={r.organisationName || r.name}
                sub={data.subscription}
                waiver={data.waiver}
                onChanged={reload}
              />
            </>
          ) : (
            <EmptyState
              title="This restaurant has no organisation."
              hint="Subscription billing is org-anchored — no billing actions are available."
            />
          )}
        </div>
      ) : null}

      {/* ---------------------------------------------------- DISPUTES */}
      {tab === "disputes" ? (
        <div className="mt-4 flex flex-col gap-4">
          <Card className="overflow-x-auto p-0">
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-semibold text-ink">Chargebacks</h2>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-soft">
                  <th className="px-4 py-3 font-medium">Order</th>
                  <th className="px-4 py-3 font-medium">Amount</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Stage</th>
                  <th className="px-4 py-3 font-medium">Evidence due</th>
                </tr>
              </thead>
              <tbody>
                {data.chargebacks.map((cb) => (
                  <tr key={cb.id} className="border-b border-wash-2 last:border-0 hover:bg-wash">
                    <td className="px-4 py-3 font-mono text-ink">{cb.orderReference || "—"}</td>
                    <td className="px-4 py-3">
                      <Money cents={cb.amountCents} className="text-ink" />
                    </td>
                    <td className="px-4 py-3">
                      <StatusBadge status={cb.status} />
                    </td>
                    <td className="px-4 py-3 text-ink-soft-2">{cb.stage ? cb.stage.replace(/_/g, " ") : "—"}</td>
                    <td className="px-4 py-3 text-ink-soft">{fmtDate(cb.evidenceDueAt)}</td>
                  </tr>
                ))}
                {data.chargebacks.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-ink-soft">
                      No chargebacks for this restaurant.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Card>

          <Card className="overflow-x-auto p-0">
            <div className="border-b border-line px-4 py-3">
              <h2 className="font-semibold text-ink">Moderation reports</h2>
            </div>
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-line text-left text-ink-soft">
                  <th className="px-4 py-3 font-medium">Reason</th>
                  <th className="px-4 py-3 font-medium">Target</th>
                  <th className="px-4 py-3 font-medium">Status</th>
                  <th className="px-4 py-3 font-medium">Note</th>
                  <th className="px-4 py-3 font-medium">Created</th>
                </tr>
              </thead>
              <tbody>
                {data.reports.map((rep) => (
                  <tr key={rep.id} className="border-b border-wash-2 last:border-0 hover:bg-wash">
                    <td className="px-4 py-3 text-ink">{humanizeReportReason(rep.reason)}</td>
                    <td className="px-4 py-3 text-ink-soft-2">{rep.targetType.replace(/_/g, " ")}</td>
                    <td className="px-4 py-3">
                      <StatusBadge status={rep.status} />
                    </td>
                    <td className="px-4 py-3 text-ink-soft-2">{rep.note || "—"}</td>
                    <td className="px-4 py-3 text-ink-soft">{fmtDateTime(rep.createdAt)}</td>
                  </tr>
                ))}
                {data.reports.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-ink-soft">
                      No content reports for this restaurant.
                    </td>
                  </tr>
                ) : null}
              </tbody>
            </table>
          </Card>
        </div>
      ) : null}

      {/* ------------------------------------------------------- AUDIT */}
      {tab === "audit" ? (
        <Card className="mt-4 overflow-x-auto p-0">
          <div className="border-b border-line px-4 py-3">
            <h2 className="font-semibold text-ink">Admin audit log</h2>
            <p className="text-xs text-ink-mute">
              Append-only entries targeting this restaurant or its organisation (actor, action, reason are required).
            </p>
          </div>
          <div className="px-4 py-3">
            <AuditRows entries={data.auditLog} />
          </div>
        </Card>
      ) : null}
    </main>
  );
}
