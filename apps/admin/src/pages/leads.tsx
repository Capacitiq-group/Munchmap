/**
 * Leads queue: marketing-site intake (customer waitlist, restaurant
 * applications, contact messages) with type/status filters, an expandable
 * detail view and staff status actions (mark contacted/closed — transitions
 * re-verified server-side in leadStatusFn).
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@numo/ui";
import { LEAD_TYPE_LABELS, LEAD_STATUS_LABELS, LEAD_STATUSES, LEAD_TYPES, canTransition, isNewLead, type LeadStatus, type LeadType } from "../lib/leads";
import { currentStaffToken, useStaffAuth } from "../lib/auth";
import { websiteLeadsFn, leadStatusFn, type LeadQueue, type LeadRow, type LeadActionResult } from "../server/leads";
import { ActionOutcome, EmptyState, QueueError, SignInPrompt, TableSkeleton, useStaffErrorRedirect } from "../components/staff-ui";

const TYPE_FILTERS: Array<{ value: LeadType | "all"; label: string }> = [
  { value: "all", label: "All types" },
  { value: "restaurant_application", label: "Applications" },
  { value: "customer_waitlist", label: "Waitlist" },
  { value: "contact", label: "Contact" },
];

const STATUS_FILTERS: Array<{ value: LeadStatus | "all"; label: string }> = [
  { value: "all", label: "Any status" },
  { value: "new", label: "New" },
  { value: "contacted", label: "Contacted" },
  { value: "closed", label: "Closed" },
];

function LeadDetail({ row, onChanged }: { row: LeadRow; onChanged: () => void }) {
  const [result, setResult] = useState<LeadActionResult | null>(null);
  const [busy, setBusy] = useState<LeadStatus | null>(null);

  async function move(to: LeadStatus) {
    const token = currentStaffToken();
    if (!token) return;
    setBusy(to);
    try {
      const outcome = await leadStatusFn({ data: { token, leadId: row.id, status: to } });
      setResult(outcome);
      if (outcome.ok) onChanged();
    } finally {
      setBusy(null);
    }
  }

  const targets = LEAD_STATUSES.filter((s) => s !== row.status && canTransition(row.status as LeadStatus, s));

  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-4 text-sm" data-lead-detail={row.id}>
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Contact</h3>
          <p className="mt-1 text-stone-800">{row.name}</p>
          <p>
            <a href={`mailto:${row.email}`} className="text-[#FF4000] hover:underline">
              {row.email}
            </a>
            {row.phone ? <span className="text-stone-600"> · {row.phone}</span> : null}
          </p>
          <p className="mt-1 text-xs text-stone-500">source: {row.source || "—"} · {new Date(row.createdAt).toLocaleString()}</p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Details</h3>
          {row.type === "restaurant_application" ? (
            <p className="mt-1 text-stone-800">
              {row.restaurantName || "—"}
              {row.area ? <span className="text-stone-600"> · {row.area}</span> : null}
            </p>
          ) : null}
          {row.type === "customer_waitlist" && row.area ? (
            <p className="mt-1 text-stone-800">{row.area}</p>
          ) : null}
          {row.cuisines.length > 0 ? (
            <p className="mt-1 text-xs text-stone-600">cuisines: {row.cuisines.join(", ")}</p>
          ) : null}
          <p className="mt-1 text-xs text-stone-500">consent: {row.consent ? "yes" : "NO"}</p>
        </div>
      </div>
      {row.message ? (
        <div className="mt-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Message</h3>
          <p className="mt-1 whitespace-pre-wrap text-stone-700">{row.message}</p>
        </div>
      ) : null}
      {targets.length > 0 ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {targets.map((t) => (
            <Button key={t} disabled={busy !== null} onClick={() => void move(t)}>
              Mark {LEAD_STATUS_LABELS[t].toLowerCase()}
            </Button>
          ))}
        </div>
      ) : null}
      <div className="mt-2">
        <ActionOutcome result={result} okMessage="Lead updated." />
      </div>
    </div>
  );
}

export function LeadsPage() {
  const { user } = useStaffAuth();
  const onStaffError = useStaffErrorRedirect();
  const [queue, setQueue] = useState<LeadQueue | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [typeFilter, setTypeFilter] = useState<LeadType | "all">("all");
  const [statusFilter, setStatusFilter] = useState<LeadStatus | "all">("all");

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await websiteLeadsFn({ data: { token, type: typeFilter, status: statusFilter } });
      setQueue(data);
      setError(null);
    } catch (err) {
      if (!onStaffError(err)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onStaffError, typeFilter, statusFilter]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (!user) {
    return <SignInPrompt title="Staff sign-in required for the leads queue" />;
  }

  const rows = queue?.rows ?? [];
  const now = Date.now();

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Leads</h1>
      <p className="mt-1 text-sm text-stone-500">
        Marketing-site intake: restaurant applications, customer waitlist sign-ups and contact
        messages. Created by the website's server functions only — this collection accepts no
        public writes. {queue ? `${queue.counts.new} new of ${queue.counts.total} shown.` : ""}
      </p>

      <div className="mt-4 flex flex-wrap gap-4">
        <div className="flex flex-wrap gap-2">
          {TYPE_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setTypeFilter(f.value)}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                typeFilter === f.value
                  ? "bg-brand text-white"
                  : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
        <div className="flex flex-wrap gap-2">
          {STATUS_FILTERS.map((f) => (
            <button
              key={f.value}
              type="button"
              onClick={() => setStatusFilter(f.value)}
              className={`rounded-full px-3 py-1.5 text-sm transition ${
                statusFilter === f.value
                  ? "bg-brand text-white"
                  : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>
      </div>

      {error ? <QueueError message={error} onRetry={() => void load()} /> : null}

      {loading && !queue ? (
        <div className="mt-4">
          <TableSkeleton rows={5} cols={5} />
        </div>
      ) : rows.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title="No leads in this view."
            hint="Waitlist, application and contact submissions from the marketing site land here."
          />
        </div>
      ) : (
        <Card className="mt-4 overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="px-4 py-3 font-medium">Lead</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Restaurant / area</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Received</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 align-top hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      className="font-medium text-[#FF4000] hover:underline"
                    >
                      {row.name}
                    </button>
                    <div className="text-xs text-stone-500">{row.email}</div>
                    <div className="text-xs text-stone-400">
                      {openId === row.id ? "hide detail" : "view + triage"}
                      {isNewLead(row.status, row.createdAt, now) ? <span className="ml-2 rounded-full bg-lime/40 px-2 py-0.5 text-[10px] font-semibold text-[#FF4000]">FRESH</span> : null}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-stone-600">
                    {LEAD_TYPE_LABELS[row.type as LeadType] ?? row.type}
                    {row.source ? <div className="text-xs text-stone-400">{row.source}</div> : null}
                  </td>
                  <td className="px-4 py-3 text-stone-600">
                    {row.restaurantName || row.area || "—"}
                    {row.cuisines.length > 0 ? (
                      <div className="text-xs text-stone-400">{row.cuisines.slice(0, 3).join(", ")}</div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-3 text-stone-500">{new Date(row.createdAt).toLocaleDateString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {openId && rows.find((r) => r.id === openId) ? (
            <div className="border-t border-stone-200 px-4 py-3">
              <LeadDetail row={rows.find((r) => r.id === openId)!} onChanged={() => void load()} />
            </div>
          ) : null}
        </Card>
      )}
    </main>
  );
}
