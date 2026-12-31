/**
 * Manual subscription management card (iteration 6 §2) — shared by the
 * /subscriptions page and the restaurant detail page's billing tab.
 *
 * Four staff-guarded, audited actions per organisation (org-anchored
 * billing): pilot waiver (audit-only — NO subscriptions row is written),
 * mark paid (creates/updates a subscriptions row, +30d period), extend
 * trial +14d, force renew (Paystack MOCK charge via services/api
 * chargeSubscription(pb, null, id)). Every action requires a reason and
 * writes the matching admin_audit_log entry server-side.
 */
import { useState } from "react";
import { Button, Card, Field, Input, Money, StatusBadge } from "@munchmap/ui";
import { currentStaffToken } from "../lib/auth";
import type { ActionResult } from "../server/actions";
import {
  extendTrialFn,
  forceRenewFn,
  markSubscriptionPaidFn,
  setPilotWaiverFn,
} from "../server/actions";

export interface SubscriptionSummary {
  id: string;
  planId: string;
  status: string;
  priceCents: number;
  currentPeriodEnd: string;
  trialEndsAt: string;
  ordersDisabled: boolean;
  cancelAtPeriodEnd: boolean;
}

function fmtDate(iso: string): string {
  return iso ? new Date(iso).toLocaleDateString() : "—";
}

export function SubscriptionActionsCard({
  organisationId,
  organisationName,
  sub,
  waiver,
  onChanged,
}: {
  organisationId: string;
  organisationName: string;
  sub: SubscriptionSummary | null;
  waiver: { reason: string; createdAt: string; actorEmail: string } | null;
  onChanged: () => void;
}) {
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function run(action: "waiver" | "paid" | "trial" | "renew") {
    const token = currentStaffToken();
    if (!token || !organisationId) return;
    if (!reason.trim()) {
      setResult({ ok: false, code: "reason_required", message: "A reason is required — it is written to the audit log." });
      return;
    }
    setBusy(true);
    setResult(null);
    try {
      const input = { token, organisationId, reason: reason.trim() };
      const outcome =
        action === "waiver"
          ? await setPilotWaiverFn({ data: input })
          : action === "paid"
            ? await markSubscriptionPaidFn({ data: input })
            : action === "trial"
              ? await extendTrialFn({ data: input })
              : await forceRenewFn({ data: input });
      setResult(outcome);
      if (outcome.ok) {
        setReason("");
        onChanged();
      }
    } catch (err) {
      setResult({ ok: false, code: "action_failed", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="mt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="font-semibold text-stone-800">{organisationName || "Organisation"} — manual billing</h3>
        {sub ? (
          <div className="flex items-center gap-2 text-sm text-stone-600">
            <StatusBadge status={sub.status} />
            <span className="capitalize">{sub.planId}</span>
            <Money cents={sub.priceCents} className="text-stone-800" />
            <span className="text-xs text-stone-400">
              period ends {fmtDate(sub.currentPeriodEnd)} · trial ends {fmtDate(sub.trialEndsAt)}
            </span>
            {sub.ordersDisabled ? (
              <span className="rounded bg-red-100 px-1.5 py-0.5 text-xs font-medium text-red-800">orders disabled</span>
            ) : null}
          </div>
        ) : (
          <span className="text-xs text-stone-400">No subscription row — waiver is audit-only; “Mark paid” creates one.</span>
        )}
      </div>

      {waiver ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800">
          Pilot waiver in effect (from audit log): “{waiver.reason}” — by {waiver.actorEmail || "staff"} on{" "}
          {new Date(waiver.createdAt).toLocaleString()}. Waivers create no subscription rows.
        </p>
      ) : null}

      <div className="mt-3">
        <Field label="Reason (required — written to admin_audit_log)">
          <Input
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="e.g. Pilot partner — billing waived until 2027-03"
            maxLength={500}
          />
        </Field>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => void run("waiver")}>
            Set pilot waiver
          </Button>
          <Button disabled={busy || !reason.trim()} onClick={() => void run("paid")}>
            Mark paid (+30d)
          </Button>
          <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => void run("trial")}>
            Extend trial +14d
          </Button>
          <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => void run("renew")}>
            Force renew (mock charge)
          </Button>
        </div>
      </div>

      {result ? (
        <div
          className={`mt-3 rounded-lg px-3 py-2 text-sm ${
            result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"
          }`}
        >
          {result.ok ? "Billing action applied and audited." : result.message ?? result.code}
        </div>
      ) : null}
    </Card>
  );
}
