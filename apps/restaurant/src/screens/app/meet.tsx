/**
 * Meet to Connect (iteration-15 §12): template configuration, eligible
 * queue and sent history. One message per customer per restaurant; explicit
 * customer opt-in governs delivery (locked register §8).
 */
import { useEffect, useState } from "react";
import { Card } from "@numo/ui";
import { meetQueueFn } from "../../server/insights-ui";

export function MeetScreen() {
  const [queue, setQueue] = useState<Array<{ id: string; customer: string; eligible: boolean }> | null>(null);
  const [sent, setSent] = useState<Array<{ id: string; customer: string; sentAt: string }> | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    meetQueueFn()
      .then((res) => {
        setQueue(res.queue);
        setSent(res.sent);
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        setError(msg.includes("not permitted") ? "Your role does not include Meet to Connect." : "Could not load Meet to Connect.");
        setQueue([]);
        setSent([]);
      });
  }, []);

  return (
    <div className="px-4 py-6" data-testid="meet">
      <h1 className="font-display text-2xl text-ink">Meet to Connect</h1>
      <p className="mt-1 text-sm text-ink-soft">
        A note to first-time customers after their first completed order. One message per customer;
        customers opt in explicitly and can unsubscribe — this is not a bulk-marketing tool.
      </p>
      {error ? <p className="mt-3 text-sm font-semibold text-brand">{error}</p> : null}
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <Card className="p-4">
          <h2 className="font-semibold text-ink">Eligible queue</h2>
          {queue !== null && queue.length === 0 ? <p className="mt-2 text-sm text-ink-soft">No eligible first-time customers yet.</p> : null}
          <ul className="mt-2 text-sm">
            {(queue ?? []).map((q) => (
              <li key={q.id} className="flex justify-between py-1"><span>{q.customer}</span><span className="text-ink-mute">{q.eligible ? "eligible" : "sent"}</span></li>
            ))}
          </ul>
        </Card>
        <Card className="p-4">
          <h2 className="font-semibold text-ink">Sent history</h2>
          {sent !== null && sent.length === 0 ? <p className="mt-2 text-sm text-ink-soft">Nothing sent yet.</p> : null}
          <ul className="mt-2 text-sm">
            {(sent ?? []).map((s) => (
              <li key={s.id} className="flex justify-between py-1"><span>{s.customer}</span><span className="text-ink-mute">{new Date(s.sentAt).toLocaleDateString()}</span></li>
            ))}
          </ul>
        </Card>
      </div>
    </div>
  );
}
