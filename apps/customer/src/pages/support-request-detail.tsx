/**
 * Support ticket detail (iteration-14 §D38): description + NUMO's response.
 * Responses are written by NUMO support (no client writes — the customer
 * sees the authoritative reply here).
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { Link, useParams } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";

export function SupportRequestDetailPage() {
  const { id } = useParams({ from: "/support-requests/$id" });
  const token = currentCustomerToken();
  const [ticket, setTicket] = useState<Record<string, unknown> | null>(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    if (!token || !id) return;
    getPb()
      .collection(PB_COLLECTIONS.supportTickets)
      .getOne(id, { requestKey: null })
      .then(setTicket)
      .catch(() => setMissing(true));
  }, [id, token]);

  if (!token) return <AuthGate currentPath={`/support-requests/${id ?? ""}`} />;
  if (missing) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card><p className="text-sm text-ink-soft">This request is not available.</p></Card>
      </main>
    );
  }
  if (!ticket) {
    return <main className="mx-auto max-w-2xl px-4 py-10"><p className="text-sm text-ink-mute">Loading…</p></main>;
  }
  const status = String(ticket.status ?? "open");
  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="support-request-detail">
      <Link to="/support-requests" className="text-sm font-medium text-brand hover:underline">← My requests</Link>
      <h1 className="mt-2 font-display text-2xl text-ink capitalize">{String(ticket.category ?? "").replace(/_/g, " ")}</h1>
      <span className={`mt-2 inline-block rounded-full px-2 py-0.5 text-xs font-semibold ${status === "open" ? "bg-amber-100 text-amber-600" : status === "responded" ? "bg-green-100 text-green-600" : "bg-wash-2 text-ink-soft"}`}>
        {status}
      </span>
      <Card className="mt-4">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">Your request</p>
        <p className="mt-2 text-sm leading-relaxed text-ink">{String(ticket.description ?? "")}</p>
        {ticket.created ? <p className="mt-2 text-xs text-ink-mute">{new Date(String(ticket.created)).toLocaleString()}</p> : null}
      </Card>
      {ticket.response ? (
        <Card className="mt-3">
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">NUMO support response</p>
          <p className="mt-2 text-sm leading-relaxed text-ink">{String(ticket.response)}</p>
        </Card>
      ) : (
        <p className="mt-3 text-sm text-ink-soft">Waiting for a response — NUMO support replies here and by email.</p>
      )}
      <p className="mt-4 text-xs text-ink-mute">
        Need something urgent? Email <a className="font-semibold text-brand" href="mailto:support@numo.co.za">support@numo.co.za</a>.
      </p>
    </main>
  );
}
