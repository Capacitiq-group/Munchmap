/**
 * Dispute / chargeback workflow (iteration 6 §6). Lists chargebacks with
 * status/stage/amount/evidence deadline, shows the linked order + payment +
 * refunds, and lets staff record a decision (won | lost | resolved) with a
 * required resolution note via chargebackDecisionFn.
 *
 * NOTE: the admin_audit_log action select covers the seven manual overrides
 * only — dispute decisions are recorded on the chargebacks row itself
 * (status + resolution_note), visible here and on the restaurant page.
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Card, Field, Input, Money, StatusBadge } from "@numo/ui";
import { humanizeRefundStatus } from "../lib/validation";
import { currentStaffToken, useStaffAuth } from "../lib/auth";
import { chargebacksFn, type ChargebackRow } from "../server/data";
import { chargebackDecisionFn, type ActionResult } from "../server/actions";
import {
  EmptyState,
  SignInPrompt,
  TableSkeleton,
  useStaffErrorRedirect,
} from "../components/staff-ui";

function fmtDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

const OPEN_STATUSES = ["open", "under_review"];

function DecisionForm({ row, onDone }: { row: ChargebackRow; onDone: () => void }) {
  const [decision, setDecision] = useState<"won" | "lost" | "resolved">("resolved");
  const [note, setNote] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit() {
    const token = currentStaffToken();
    if (!token) return;
    if (!note.trim()) {
      setResult({ ok: false, code: "reason_required", message: "A resolution note is required." });
      return;
    }
    setBusy(true);
    try {
      const outcome = await chargebackDecisionFn({
        data: { token, chargebackId: row.id, decision, resolutionNote: note.trim() },
      });
      setResult(outcome);
      if (outcome.ok) onDone();
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3">
      <div className="flex flex-wrap items-end gap-3">
        <Field label="Decision">
          <select
            value={decision}
            onChange={(e) => setDecision(e.target.value as "won" | "lost" | "resolved")}
            className="w-40 rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#0A1045] focus:ring-1 focus:ring-[#0A1045]"
          >
            <option value="won">Won</option>
            <option value="lost">Lost</option>
            <option value="resolved">Resolved</option>
          </select>
        </Field>
        <div className="min-w-56 flex-1">
          <Field label="Resolution note (required)">
            <Input
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="e.g. Proof of delivery accepted by Paystack"
              maxLength={500}
            />
          </Field>
        </div>
        <Button disabled={busy || !note.trim()} onClick={() => void submit()}>
          Record decision
        </Button>
      </div>
      {result ? (
        <div className={`mt-2 rounded-lg px-3 py-2 text-sm ${result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {result.ok ? "Decision recorded." : result.message ?? result.code}
        </div>
      ) : null}
    </div>
  );
}

function ChargebackDetail({ row, onChanged }: { row: ChargebackRow; onChanged: () => void }) {
  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-3">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Linked order</h3>
          <p className="mt-1 font-mono text-stone-800">{row.orderReference || row.orderId || "—"}</p>
          <p className="text-stone-600">{row.restaurantName || "—"}</p>
          <Link
            to="/restaurants/$id"
            params={{ id: row.restaurantId }}
            className="text-xs font-medium text-[#FF4000] hover:underline"
          >
            Open restaurant
          </Link>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Payment</h3>
          {row.payment ? (
            <div className="mt-1 text-stone-700">
              <div className="font-mono text-xs">{row.payment.reference || "—"}</div>
              <div>
                provider {row.payment.provider || "—"} · <StatusBadge status={row.payment.status} /> ·{" "}
                <Money cents={row.payment.amountCents} />
              </div>
              <div className="text-xs text-stone-500">paid at {fmtDateTime(row.payment.paidAt)}</div>
            </div>
          ) : (
            <p className="mt-1 text-stone-500">No payment row linked.</p>
          )}
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Refunds on this order</h3>
          {row.refunds.length === 0 ? (
            <p className="mt-1 text-stone-500">
              None.{" "}
              <Link to="/refunds" className="font-medium text-[#FF4000] hover:underline">
                Open refund queue →
              </Link>
            </p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1 text-stone-700">
              {row.refunds.map((rf) => (
                <li key={rf.id}>
                  <Money cents={rf.amountCents} /> — {humanizeRefundStatus(rf.status)}
                  {rf.reason ? <span className="text-xs text-stone-500"> · {rf.reason}</span> : null}
                </li>
              ))}
              <li>
                <Link to="/refunds" className="text-xs font-medium text-[#FF4000] hover:underline">
                  Refund queue →
                </Link>
              </li>
            </ul>
          )}
        </div>
      </div>
      {row.paystackDisputeId ? (
        <p className="mt-2 text-xs text-stone-500">Paystack dispute: <span className="font-mono">{row.paystackDisputeId}</span></p>
      ) : null}
      {row.resolutionNote ? (
        <p className="mt-2 text-xs text-stone-600">Resolution note: {row.resolutionNote}</p>
      ) : null}
      {OPEN_STATUSES.includes(row.status) ? <DecisionForm row={row} onDone={onChanged} /> : null}
    </div>
  );
}

export function DisputesPage() {
  const { user } = useStaffAuth();
  const onStaffError = useStaffErrorRedirect();
  const [rows, setRows] = useState<ChargebackRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [statusFilter, setStatusFilter] = useState<"all" | "open">("all");

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await chargebacksFn({ data: { token } });
      setRows(data.rows);
      setError(null);
    } catch (err) {
      if (!onStaffError(err)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [onStaffError]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (!user) {
    return <SignInPrompt title="Staff sign-in required for disputes" />;
  }

  const visible = statusFilter === "open" ? rows.filter((r) => OPEN_STATUSES.includes(r.status)) : rows;

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Disputes &amp; chargebacks</h1>
      <p className="mt-1 text-sm text-stone-500">
        Paystack disputes with the linked order, payment and refunds. Record a decision (won | lost | resolved) with a
        required note — the decision is stored on the chargebacks row (the audit log covers manual overrides only).
        Refund initiation lives in the{" "}
        <Link to="/refunds" className="font-medium text-[#FF4000] hover:underline">
          refund queue
        </Link>
        .
      </p>

      <div className="mt-4 flex gap-2">
        {(["all", "open"] as const).map((value) => (
          <button
            key={value}
            type="button"
            onClick={() => setStatusFilter(value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              statusFilter === value
                ? "bg-brand text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
            }`}
          >
            {value === "all" ? "All" : "Open / under review"}
          </button>
        ))}
      </div>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      {loading && rows.length === 0 ? (
        <div className="mt-4">
          <TableSkeleton rows={5} cols={6} />
        </div>
      ) : visible.length === 0 ? (
        <div className="mt-4">
          <EmptyState
            title={statusFilter === "open" ? "No open chargebacks — nothing awaiting evidence or review." : "No chargebacks recorded."}
            hint="Chargebacks are created from the payments pipeline (Paystack dispute events)."
          />
        </div>
      ) : (
        <Card className="mt-4 overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Restaurant</th>
                <th className="px-4 py-3 font-medium">Amount</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Stage</th>
                <th className="px-4 py-3 font-medium">Evidence due</th>
              </tr>
            </thead>
            <tbody>
              {visible.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 align-top hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      className="font-mono font-medium text-[#FF4000] hover:underline"
                    >
                      {row.orderReference || row.orderId || "—"}
                    </button>
                    <div className="text-xs text-stone-400">{openId === row.id ? "hide detail" : "view order + payment + refunds"}</div>
                  </td>
                  <td className="px-4 py-3 text-stone-600">{row.restaurantName || "—"}</td>
                  <td className="px-4 py-3">
                    <Money cents={row.amountCents} className="text-stone-800" />
                  </td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-3 text-stone-600">{row.stage ? row.stage.replace(/_/g, " ") : "—"}</td>
                  <td className="px-4 py-3 text-stone-500">{row.evidenceDueAt ? fmtDateTime(row.evidenceDueAt) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {openId ? (
            <div className="border-t border-stone-200 px-4 py-3">
              <ChargebackDetail row={rows.find((r) => r.id === openId)!} onChanged={() => void load()} />
            </div>
          ) : null}
        </Card>
      )}
    </main>
  );
}
