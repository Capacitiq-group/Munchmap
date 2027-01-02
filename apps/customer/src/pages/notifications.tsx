/**
 * Notifications centre (iteration-13 §D34). The user's push history from
 * notification_log, read through the authenticated server function. Signed
 * out visitors get the sign-in hand-off. Statuses always carry readable
 * text (never colour alone, §39).
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { listNotificationsFn, type NotificationRow } from "../server/notifications";

export function NotificationsPage() {
  const [rows, setRows] = useState<NotificationRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const token = currentCustomerToken();

  useEffect(() => {
    if (!token) return;
    listNotificationsFn({ data: { token } })
      .then((res) => {
        if (res.ok) setRows(res.notifications);
        else setError(res.message ?? "Could not load notifications.");
      })
      .catch(() => setError("Could not load notifications."));
  }, [token]);

  if (!token) {
    return <AuthGate currentPath="/notifications" />;
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="notifications-centre">
      <h1 className="font-display text-2xl text-ink">Notifications</h1>
      <p className="mt-1 text-sm text-ink-soft">Push messages NUMO sent you — order updates, credits and alerts.</p>
      {error ? <p className="mt-3 text-sm font-semibold text-brand">{error}</p> : null}
      {rows !== null && rows.length === 0 ? (
        <Card className="mt-4">
          <p className="text-sm text-ink-soft">No notifications yet — order updates will appear here.</p>
        </Card>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {(rows ?? []).map((row) => (
          <li key={row.id}>
            <Card className="flex flex-col gap-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-ink">{row.type.replace(/_/g, " ")}</span>
                <span className="rounded-full bg-wash-2 px-2 py-0.5 text-xs font-semibold text-ink-soft">
                  {row.deliveryStatus}
                </span>
              </div>
              {row.summary ? <p className="text-sm text-ink-soft-2">{row.summary}</p> : null}
              {row.sentAt ? (
                <p className="text-xs text-ink-mute">{new Date(row.sentAt).toLocaleString()}</p>
              ) : null}
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
