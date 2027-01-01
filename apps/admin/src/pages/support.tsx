/**
 * Support ticket queue (iteration 6 §7). Lists support_tickets by status
 * (open | responded | closed | all) with customer email via expand and the
 * linked order. Actions: respond (writes response + status=responded, then
 * emails the customer via services/api sendEmail — skipped honestly when
 * RESEND_API_KEY is not configured) and close (status=closed).
 */
import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Button, Card, Field, StatusBadge } from "@numo/ui";
import { humanizeSupportCategory, buildSupportEmail } from "../lib/audit";
import { currentStaffToken, useStaffAuth } from "../lib/auth";
import { supportTicketsFn, type SupportTicketRow } from "../server/data";
import {
  closeSupportTicketFn,
  respondSupportTicketFn,
  type SupportRespondResult,
} from "../server/actions";
import {
  EmptyState,
  SignInPrompt,
  TableSkeleton,
  useStaffErrorRedirect,
} from "../components/staff-ui";

const STATUS_TABS = [
  { value: "open", label: "Open" },
  { value: "responded", label: "Responded" },
  { value: "closed", label: "Closed" },
  { value: "all", label: "All" },
] as const;

type StatusFilter = (typeof STATUS_TABS)[number]["value"];

function fmtDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

function TicketDetail({
  row,
  onChanged,
}: {
  row: SupportTicketRow;
  onChanged: () => void;
}) {
  const [response, setResponse] = useState("");
  const [result, setResult] = useState<SupportRespondResult | null>(null);
  const [busy, setBusy] = useState(false);

  async function respond() {
    const token = currentStaffToken();
    if (!token) return;
    if (!response.trim()) {
      setResult({ ok: false, code: "response_required", message: "A response is required." });
      return;
    }
    setBusy(true);
    try {
      // The email preview mirrors exactly what sendEmail sends when configured.
      const email = buildSupportEmail({
        customerEmail: row.customerEmail,
        category: row.category,
        orderReference: row.orderReference || undefined,
        response: response.trim(),
      });
      const outcome = await respondSupportTicketFn({
        data: { token, ticketId: row.id, response: response.trim() },
      });
      setResult(outcome);
      if (outcome.ok) {
        setResponse("");
        onChanged();
      }
    } finally {
      setBusy(false);
    }
  }

  async function close() {
    const token = currentStaffToken();
    if (!token) return;
    setBusy(true);
    try {
      const outcome = await closeSupportTicketFn({ data: { token, ticketId: row.id } });
      setResult(outcome);
      if (outcome.ok) onChanged();
    } finally {
      setBusy(false);
    }
  }

  const showRespond = row.status !== "closed";

  return (
    <div className="mt-3 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm">
      <div className="grid gap-3 sm:grid-cols-2">
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Customer</h3>
          <p className="mt-1 text-stone-800">{row.customerEmail || "(no email)"}</p>
          <p className="text-stone-600">{row.customerName || "—"}</p>
        </div>
        <div>
          <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Linked order</h3>
          {row.orderId ? (
            <p className="mt-1 font-mono text-stone-800">
              {row.orderReference || row.orderId}
              <span className="ml-2 font-sans text-xs">
                <Link to="/refunds" className="font-medium text-[#FF4000] hover:underline">
                  refunds →
                </Link>
              </span>
            </p>
          ) : (
            <p className="mt-1 text-stone-500">No order linked.</p>
          )}
        </div>
      </div>
      <div className="mt-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-stone-500">Description</h3>
        <p className="mt-1 whitespace-pre-line text-stone-700">{row.description}</p>
      </div>
      {row.response ? (
        <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-sm text-green-900">
          <span className="font-semibold">Response:</span> {row.response}
        </div>
      ) : null}

      {showRespond ? (
        <div className="mt-3">
          <Field
            label={`Response${row.customerEmail ? "" : " (no customer email — will be saved without an email send)"}`}
            helper={
              row.customerEmail
                ? `Email will be sent to ${row.customerEmail} when RESEND_API_KEY is configured; otherwise it is skipped and logged.`
                : undefined
            }
          >
            <textarea
              value={response}
              onChange={(e) => setResponse(e.target.value)}
              rows={3}
              maxLength={2000}
              placeholder="e.g. Your refund was processed — allow 5-7 business days."
              className="w-full rounded-lg border border-stone-300 px-3 py-2 text-sm outline-none focus:border-[#0A1045] focus:ring-1 focus:ring-[#0A1045]"
            />
          </Field>
          <div className="mt-2 flex flex-wrap gap-2">
            <Button disabled={busy || !response.trim()} onClick={() => void respond()}>
              Respond{row.customerEmail ? " + email customer" : ""}
            </Button>
            <Button variant="secondary" disabled={busy} onClick={() => void close()}>
              Close ticket
            </Button>
          </div>
        </div>
      ) : (
        <p className="mt-3 text-xs text-stone-500">This ticket is closed — no further actions.</p>
      )}

      {result ? (
        <div className={`mt-2 rounded-lg px-3 py-2 text-sm ${result.ok ? "bg-green-50 text-green-800" : "bg-red-50 text-red-700"}`}>
          {result.ok ? (
            <>
              Response saved, ticket marked responded.{" "}
              {result.emailSent
                ? "Reply email sent via Resend."
                : result.emailNote
                  ? result.emailNote
                  : "No email attempted."}
            </>
          ) : (
            result.message ?? result.code
          )}
        </div>
      ) : null}
    </div>
  );
}

export function SupportPage() {
  const { user } = useStaffAuth();
  const onStaffError = useStaffErrorRedirect();
  const [status, setStatus] = useState<StatusFilter>("open");
  const [rows, setRows] = useState<SupportTicketRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await supportTicketsFn({ data: { token, status } });
      setRows(data.rows);
      setError(null);
    } catch (err) {
      if (!onStaffError(err)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [status, onStaffError]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (!user) {
    return <SignInPrompt title="Staff sign-in required for the support queue" />;
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Support tickets</h1>
      <p className="mt-1 text-sm text-stone-500">
        Customer-submitted tickets (category, description, optional order link). Responding writes the response and
        marks the ticket responded; the customer is emailed via Resend when RESEND_API_KEY is configured — otherwise
        the email is skipped and logged honestly.
      </p>

      <div className="mt-4 flex flex-wrap gap-2">
        {STATUS_TABS.map((t) => (
          <button
            key={t.value}
            type="button"
            onClick={() => setStatus(t.value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              status === t.value
                ? "bg-brand text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      {loading && rows.length === 0 ? (
        <div className="mt-4">
          <TableSkeleton rows={5} cols={5} />
        </div>
      ) : rows.length === 0 && !loading && !error ? (
        <div className="mt-4">
          <EmptyState
            title={status === "open" ? "No open tickets — queue is clear." : `No ${status === "all" ? "" : status + " "}tickets.`}
            hint="Customers submit tickets from the customer app."
          />
        </div>
      ) : (
        <Card className="mt-4 overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="px-4 py-3 font-medium">Customer</th>
                <th className="px-4 py-3 font-medium">Category</th>
                <th className="px-4 py-3 font-medium">Order</th>
                <th className="px-4 py-3 font-medium">Status</th>
                <th className="px-4 py-3 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 align-top hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenId(openId === row.id ? null : row.id)}
                      className="text-left font-medium text-[#FF4000] hover:underline"
                    >
                      {row.customerEmail || "(no email)"}
                    </button>
                    <div className="text-xs text-stone-400">{openId === row.id ? "hide detail" : "view + respond"}</div>
                  </td>
                  <td className="px-4 py-3 text-stone-700">{humanizeSupportCategory(row.category)}</td>
                  <td className="px-4 py-3 font-mono text-stone-600">{row.orderReference || "—"}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.status} />
                  </td>
                  <td className="px-4 py-3 text-stone-500">{fmtDateTime(row.createdAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {openId ? (
            <div className="border-t border-stone-200 px-4 py-3">
              <TicketDetail row={rows.find((r) => r.id === openId)!} onChanged={() => void load()} />
            </div>
          ) : null}
          {loading ? <p className="px-4 py-2 text-xs text-amber-700">Loading…</p> : null}
        </Card>
      )}
    </main>
  );
}
