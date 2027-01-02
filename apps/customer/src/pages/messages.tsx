/**
 * Messages inbox (iteration-14 §D27): the customer's Meet to Connect
 * messages — read via the collection's own customer rule (direct PB read).
 * Action blocks (label/details/deadline/button) and read state render here;
 * marking read goes through the authenticated server function.
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";

export interface CustomerMessage {
  id: string;
  restaurant: string;
  restaurantName: string;
  messageText: string;
  hasAction: boolean;
  actionLabel: string;
  actionDetails: string;
  actionDeadline: string;
  actionTaken: boolean;
  readAt: string;
  sentAt: string;
}

export function useCustomerMessages(token: string | undefined) {
  const [rows, setRows] = useState<CustomerMessage[] | null>(null);
  useEffect(() => {
    if (!token) return;
    const pb = getPb();
    pb.collection(PB_COLLECTIONS.meetToConnectMessages)
      .getFullList({ sort: "-sent_at", requestKey: null })
      .then(async (records) => {
        const names = new Map<string, string>();
        const out: CustomerMessage[] = [];
        for (const r of records) {
          const rid = String(r.restaurant ?? "");
          if (!names.has(rid)) {
            const rec = await pb.collection("restaurants").getOne(rid, { fields: "name", requestKey: null }).catch(() => null);
            names.set(rid, rec?.name ? String(rec.name) : "Restaurant");
          }
          out.push({
            id: String(r.id),
            restaurant: rid,
            restaurantName: names.get(rid) ?? "Restaurant",
            messageText: String(r.message_text ?? ""),
            hasAction: r.has_action === true,
            actionLabel: String(r.action_label ?? ""),
            actionDetails: String(r.action_details ?? ""),
            actionDeadline: String(r.action_deadline ?? ""),
            actionTaken: r.action_taken === true,
            readAt: String(r.read_at ?? ""),
            sentAt: String(r.sent_at ?? ""),
          });
        }
        setRows(out);
      })
      .catch(() => setRows([]));
  }, [token]);
  return rows;
}

export function MessagesPage() {
  const token = currentCustomerToken();
  const rows = useCustomerMessages(token);
  if (!token) return <AuthGate currentPath="/messages" />;
  const unread = (rows ?? []).filter((r) => !r.readAt).length;
  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="messages-inbox">
      <h1 className="font-display text-2xl text-ink">Messages</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Notes from the kitchens you have ordered from. {unread > 0 ? `${unread} unread.` : "All read."}
      </p>
      {rows !== null && rows.length === 0 ? (
        <Card className="mt-4">
          <p className="text-sm text-ink-soft">
            No messages yet — restaurants you order from can send you a note about your order.
          </p>
        </Card>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {(rows ?? []).map((m) => (
          <li key={m.id}>
            <Link to="/messages/$id" params={{ id: m.id }} className="block">
              <Card className={m.readAt ? "" : "border-brand"}>
                <div className="flex items-center justify-between gap-2">
                  <span className="font-semibold text-ink">{m.restaurantName}</span>
                  {!m.readAt ? <span className="rounded-full bg-brand px-2 py-0.5 text-xs font-bold text-white">New</span> : null}
                </div>
                <p className="mt-1 line-clamp-2 text-sm text-ink-soft-2">{m.messageText}</p>
                {m.hasAction ? (
                  <p className="mt-1 text-xs font-semibold text-brand">
                    {m.actionLabel}
                    {m.actionDeadline ? ` — by ${new Date(m.actionDeadline).toLocaleDateString()}` : ""}
                  </p>
                ) : null}
                {m.sentAt ? <p className="mt-1 text-xs text-ink-mute">{new Date(m.sentAt).toLocaleString()}</p> : null}
              </Card>
            </Link>
          </li>
        ))}
      </ul>
    </main>
  );
}
