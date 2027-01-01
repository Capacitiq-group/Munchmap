import { useCallback, useEffect, useState } from "react";
import { Button, Card, Field, Input, Money, StatusBadge } from "@numo/ui";
import {
  chargebacksFn,
  refundLookupFn,
  refundsListFn,
  type ChargebackRow,
  type RefundLookup,
  type RefundQueueRow,
} from "../server/data";
import { approveRefundFn, initiateRefundFn, rejectRefundFn, type ActionResult } from "../server/actions";
import {
  humanizeRefundMechanism,
  humanizeRefundStatus,
  refundDecision,
  validateRefundAmountCents,
} from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

function shortId(id: string): string {
  return id ? `${id.slice(0, 8)}…` : "—";
}

/**
 * Refunds: initiation by order reference plus the pending-refund queue
 * (approve / reject) and read-only chargeback tracking. There is NO wallet
 * on this platform — refunds go through Paystack where possible; settled
 * funds follow docs/refund-dispute-policy.md (clawback / invoice /
 * settlement hold).
 */
export function RefundsPage() {
  // ---- initiation by reference
  const [reference, setReference] = useState("");
  const [lookup, setLookup] = useState<RefundLookup | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  // ---- refund queue
  const [queue, setQueue] = useState<RefundQueueRow[]>([]);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [queueLoading, setQueueLoading] = useState(false);
  const [queueNotes, setQueueNotes] = useState<Record<string, string>>({});
  const [queueResults, setQueueResults] = useState<Record<string, ActionResult>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [reloadKey, setReloadKey] = useState(0);

  // ---- chargebacks
  const [chargebacks, setChargebacks] = useState<ChargebackRow[]>([]);
  const [chargebackError, setChargebackError] = useState<string | null>(null);

  const loadQueue = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setQueueLoading(true);
    try {
      const [refunds, disputes] = await Promise.all([
        refundsListFn({ data: { token } }),
        chargebacksFn({ data: { token } }),
      ]);
      setQueue(refunds.rows);
      setChargebacks(disputes.rows);
      setQueueError(null);
      setChargebackError(null);
    } catch (err) {
      setQueueError(err instanceof Error ? err.message : String(err));
      setChargebackError(err instanceof Error ? err.message : String(err));
    } finally {
      setQueueLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue, reloadKey]);

  async function findOrder(e: React.FormEvent) {
    e.preventDefault();
    const token = currentStaffToken();
    if (!token) return;
    setBusy(true);
    setLookupError(null);
    setLookup(null);
    setResult(null);
    try {
      const found = await refundLookupFn({ data: { token, orderReference: reference.trim() } });
      setLookup(found);
      if (!found.found) setLookupError("No order matches that reference.");
    } catch (err) {
      setLookupError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function refund(e: React.FormEvent) {
    e.preventDefault();
    const token = currentStaffToken();
    if (!token || !lookup?.found) return;
    const validation = validateRefundAmountCents(amount, lookup.orderTotalCents ?? 0);
    if (!validation.ok) {
      setAmountError(validation.error ?? "Invalid amount.");
      return;
    }
    setAmountError(null);
    setBusy(true);
    try {
      const outcome = await initiateRefundFn({
        data: {
          token,
          orderId: lookup.orderId!,
          reason: reason.trim(),
          ...(validation.cents ? { amountCents: validation.cents } : {}),
        },
      });
      setResult(outcome);
      if (outcome.ok) setReloadKey((k) => k + 1);
    } catch (err) {
      setResult({ ok: false, code: "action_failed", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  async function queueAction(row: RefundQueueRow, action: "approve" | "reject") {
    const token = currentStaffToken();
    if (!token) return;
    const outcome =
      action === "approve"
        ? await approveRefundFn({ data: { token, refundId: row.id } })
        : await rejectRefundFn({ data: { token, refundId: row.id, note: (queueNotes[row.id] ?? "").trim() } });
    setQueueResults((prev) => ({ ...prev, [row.id]: outcome }));
    if (outcome.ok) setReloadKey((k) => k + 1);
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Refunds</h1>
      <p className="mt-1 text-sm text-stone-500">
        Initiate a refund by order reference, work the pending-refund queue, and track chargebacks. Refunds start{" "}
        <span className="font-medium">pending</span> and complete via Paystack. There is no wallet on this platform —{" "}
        <a
          href="https://github.com/numo/numo/blob/main/docs/refund-dispute-policy.md"
          className="text-[#FF4000] hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          refund &amp; dispute policy
        </a>{" "}
        covers settled funds (clawback / invoice / settlement hold).
      </p>

      <Card className="mt-5">
        <h2 className="font-semibold text-stone-800">Initiate a refund</h2>
        <form className="mt-3 flex items-end gap-3" onSubmit={findOrder}>
          <Field label="Order reference">
            <Input
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              placeholder="MM-XXXXXXXX"
              required
              className="font-mono"
            />
          </Field>
          <Button type="submit" disabled={busy || reference.trim().length < 3}>
            Find order
          </Button>
        </form>
        {lookupError ? <p className="mt-3 text-sm text-red-600">{lookupError}</p> : null}

        {lookup?.found ? (
          <div className="mt-5 border-t border-stone-200 pt-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-mono font-semibold text-[#FF4000]">{lookup.orderReference}</div>
                <div className="text-sm text-stone-600">{lookup.restaurantName}</div>
              </div>
              <div className="text-right text-sm">
                <Money cents={lookup.orderTotalCents ?? 0} className="text-lg font-semibold text-stone-800" />
                <div className="mt-1 flex items-center gap-2">
                  <StatusBadge status={lookup.paymentStatus ?? ""} />
                  <StatusBadge status={lookup.status ?? ""} />
                </div>
              </div>
            </div>

            <form className="mt-4 flex flex-col gap-4" onSubmit={refund}>
              <Field label="Amount in Rands (empty = full refund)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={amount}
                  onChange={(e) => setAmount(e.target.value)}
                  placeholder={(lookup.orderTotalCents ?? 0) / 100 > 0 ? String(((lookup.orderTotalCents ?? 0) / 100).toFixed(2)) : ""}
                />
              </Field>
              {amountError ? <p className="text-sm text-red-600">{amountError}</p> : null}
              <Field label="Reason">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="Why is this order being refunded?"
                  maxLength={500}
                  required
                />
              </Field>
              <Button type="submit" disabled={busy || !reason.trim()}>
                {busy ? "Initiating…" : "Initiate refund"}
              </Button>
            </form>

            {result ? (
              <div
                className={`mt-4 rounded-lg px-3 py-2 text-sm ${
                  result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
                }`}
              >
                {result.ok ? (
                  <>
                    Refund <span className="font-mono">{result.refundId}</span> initiated — status{" "}
                    <span className="font-medium">{result.refundStatus}</span> (pending until Paystack processes it).
                  </>
                ) : (
                  result.message ?? result.code
                )}
              </div>
            ) : null}
          </div>
        ) : null}
      </Card>

      {/* ------------------------------------------------ refund queue */}
      <h2 className="mt-8 text-xl font-bold text-stone-800">Refund queue</h2>
      <p className="mt-1 text-sm text-stone-500">
        Every refunds row with its mechanism and status. Pending rows can be approved (runs the refund through the
        admin-service path) or rejected (recorded as failed with your note).
      </p>
      {queueError ? <p className="mt-3 text-sm text-red-600">{queueError}</p> : null}

      <Card className="mt-4 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-3 font-medium">Order</th>
              <th className="px-4 py-3 font-medium">Restaurant</th>
              <th className="px-4 py-3 font-medium">Amount</th>
              <th className="px-4 py-3 font-medium">Mechanism</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Actions</th>
            </tr>
          </thead>
          <tbody>
            {queue.map((row) => {
              const decision = refundDecision(row.mechanism, row.status);
              const expanded = expandedId === row.id;
              return (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 align-top hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <div className="font-mono font-medium text-stone-800">{row.orderReference || shortId(row.orderId)}</div>
                    <button
                      type="button"
                      onClick={() => setExpandedId(expanded ? null : row.id)}
                      className="mt-1 text-xs text-[#FF4000] hover:underline"
                    >
                      {expanded ? "Hide" : "View"} adjustments ({row.adjustments.length})
                    </button>
                    {expanded ? (
                      <div className="mt-2 rounded-lg border border-stone-200 bg-stone-50 p-2">
                        {row.adjustments.length === 0 ? (
                          <p className="text-xs text-stone-500">No order_adjustments rows for this order.</p>
                        ) : (
                          row.adjustments.map((adj) => (
                            <div key={adj.id} className="border-b border-stone-100 py-1.5 last:border-0">
                              <div className="flex items-center justify-between gap-3 text-xs">
                                <span className="font-medium capitalize text-stone-700">
                                  {adj.adjustmentType.replace(/_/g, " ")}
                                </span>
                                <Money cents={adj.amountCents} className="text-stone-800" />
                              </div>
                              <div className="mt-0.5 text-xs text-stone-500">{adj.reason}</div>
                            </div>
                          ))
                        )}
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-3 text-stone-600">{row.restaurantName || "—"}</td>
                  <td className="px-4 py-3">
                    <Money cents={row.amountCents} className="text-stone-800" />
                  </td>
                  <td className="px-4 py-3 text-stone-600">{humanizeRefundMechanism(row.mechanism)}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                    <div className="mt-1 text-xs text-stone-400">{humanizeRefundStatus(row.status)}</div>
                  </td>
                  <td className="px-4 py-3">
                    {decision.canApprove ? (
                      <div className="flex flex-col gap-2">
                        <Input
                          value={queueNotes[row.id] ?? ""}
                          onChange={(e) => setQueueNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                          placeholder="Note (used when rejecting)"
                          className="w-48"
                          maxLength={500}
                        />
                        <div className="flex gap-2">
                          <Button onClick={() => void queueAction(row, "approve")}>Approve</Button>
                          <Button variant="danger" onClick={() => void queueAction(row, "reject")}>
                            Reject
                          </Button>
                        </div>
                        <p className="text-xs text-stone-400">{decision.hint}</p>
                        {(() => {
                          const rowResult = queueResults[row.id];
                          return rowResult && !rowResult.ok ? (
                            <p className="text-xs text-red-600">{rowResult.message ?? rowResult.code}</p>
                          ) : null;
                        })()}
                      </div>
                    ) : (
                      <span className="text-xs text-stone-400">{decision.hint}</span>
                    )}
                  </td>
                </tr>
              );
            })}
            {queue.length === 0 && !queueLoading && !queueError ? (
              <tr>
                <td colSpan={6} className="px-4 py-6 text-center text-stone-500">
                  No refunds recorded yet.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
      {queueLoading ? <p className="mt-3 text-xs text-stone-400">Loading queue…</p> : null}

      {/* ------------------------------------------------- chargebacks */}
      <h2 className="mt-8 text-xl font-bold text-stone-800">Chargebacks</h2>
      <p className="mt-1 text-sm text-stone-500">
        Read-only tracking of Paystack disputes (status open | under_review | won | lost | resolved) with stage and
        evidence deadlines.
      </p>
      {chargebackError ? <p className="mt-3 text-sm text-red-600">{chargebackError}</p> : null}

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
              <th className="px-4 py-3 font-medium">Resolution</th>
            </tr>
          </thead>
          <tbody>
            {chargebacks.map((cb) => (
              <tr key={cb.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-3 font-mono text-stone-800">{cb.orderReference || shortId(cb.id)}</td>
                <td className="px-4 py-3 text-stone-600">{cb.restaurantName || "—"}</td>
                <td className="px-4 py-3">
                  <Money cents={cb.amountCents} className="text-stone-800" />
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={cb.status} />
                </td>
                <td className="px-4 py-3 text-stone-600">{cb.stage ? cb.stage.replace(/_/g, " ") : "—"}</td>
                <td className="px-4 py-3 text-stone-500">
                  {cb.evidenceDueAt ? new Date(cb.evidenceDueAt).toLocaleDateString() : "—"}
                </td>
                <td className="px-4 py-3 text-stone-500">{cb.resolutionNote || "—"}</td>
              </tr>
            ))}
            {chargebacks.length === 0 ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-stone-500">
                  No chargebacks recorded.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
    </main>
  );
}
