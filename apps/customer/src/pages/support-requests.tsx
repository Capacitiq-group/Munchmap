/**
 * My support requests (iteration-14 §D37): the customer's tickets from
 * support_tickets (own-records rule; direct PB read). Submitting a request
 * lives on the Support page — this list links each ticket to its detail.
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";

export interface SupportTicketRow {
  id: string;
  category: string;
  description: string;
  status: string;
  response: string;
  created: string;
}

export function useSupportTickets(token: string | undefined) {
  const [rows, setRows] = useState<SupportTicketRow[] | null>(null);
  useEffect(() => {
    if (!token) return;
    getPb()
      .collection(PB_COLLECTIONS.supportTickets)
      .getFullList({ sort: "-created", requestKey: null })
      .then((records) =>
        setRows(
          records.map((r) => ({
            id: String(r.id),
            category: String(r.category ?? ""),
            description: String(r.description ?? ""),
            status: String(r.status ?? ""),
            response: String(r.response ?? ""),
            created: String(r.created ?? ""),
          })),
        ),
      )
      .catch(() => setRows([]));
  }, [token]);
  return rows;
}

export function SupportRequestsPage() {
  const token = currentCustomerToken();
  const rows = useSupportTickets(token);
  if (!token) return <AuthGate currentPath="/support-requests" />;
  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="support-requests">
      <h1 className="font-display text-2xl text-ink">My support requests</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Tickets you submitted. NUMO support replies here and by email.
      </p>
      {rows !== null && rows.length === 0 ? (
        <Card className="mt-4">
          <p className="text-sm text-ink-soft">
            No requests yet — <Link to="/support" className="font-medium text-brand hover:underline">submit a support request</Link> if something went wrong.
          </p>
        </Card>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {(rows ?? []).map((row) => (
          <li key={row.id}>
            <Link to="/support-requests/$id" params={{ id: row.id }} className="block">
              <Card>
                <div className="flex items-center justify-between gap-2">
                  <span className="rounded-full bg-wash-2 px-2 py-0.5 text-xs font-semibold text-ink-soft capitalize">{row.category.replace(/_/g, " ")}</span>
                  <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${row.status === "open" ? "bg-amber-100 text-amber-600" : row.status === "responded" ? "bg-green-100 text-green-600" : "bg-wash-2 text-ink-soft"}`}>
                    {row.status}
                  </span>
                </div>
                <p className="mt-2 line-clamp-2 text-sm text-ink-soft-2">{row.description}</p>
                {row.created ? <p className="mt-1 text-xs text-ink-mute">{new Date(row.created).toLocaleString()}</p> : null}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
