import { useState } from "react";
import { Button, Card, Field, Input, Money, StatusBadge } from "@munchmap/ui";
import { refundLookupFn, type RefundLookup } from "../server/data";
import { initiateRefundFn, type ActionResult } from "../server/actions";
import { validateRefundAmountCents } from "../lib/validation";
import { currentStaffToken } from "../lib/auth";

/**
 * Refund initiation by order reference. There is NO wallet on this
 * platform — refunds go through Paystack where possible; settled funds
 * follow docs/refund-dispute-policy.md (clawback / invoice / settlement
 * hold). The policy link below points at the docs.
 */
export function RefundsPage() {
  const [reference, setReference] = useState("");
  const [lookup, setLookup] = useState<RefundLookup | null>(null);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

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
    } catch (err) {
      setResult({ ok: false, code: "action_failed", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Refunds</h1>
      <p className="mt-1 text-sm text-stone-500">
        Initiate a refund by order reference. Refunds start <span className="font-medium">pending</span> and complete
        via Paystack. There is no wallet on this platform —{" "}
        <a
          href="https://github.com/munchmap/munchmap/blob/main/docs/refund-dispute-policy.md"
          className="text-brand hover:underline"
          target="_blank"
          rel="noreferrer"
        >
          refund &amp; dispute policy
        </a>{" "}
        covers settled funds (clawback / invoice / settlement hold).
      </p>

      <Card className="mt-5">
        <form className="flex items-end gap-3" onSubmit={findOrder}>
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
                <div className="font-mono font-semibold text-brand">{lookup.orderReference}</div>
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
    </main>
  );
}
