/**
 * Message detail (iteration-14 §D28): full message + action block; opening
 * marks it read via the authenticated server function (the collection has
 * no client update rule).
 */
import { useEffect, useState } from "react";
import { Button, Card } from "@numo/ui";
import { Link, useNavigate, useParams } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { getSuperuserClient, PB_COLLECTIONS as PBC } from "@numo/types";

const markSchema = z.object({ token: z.string().min(1), id: z.string().min(1), action: z.boolean() });
const markReadFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => markSchema.parse(i))
  .handler(async ({ data }): Promise<{ ok: boolean }> => {
    const pb = await getSuperuserClient({ browserUrl: "", serverUrl: process.env.POCKETBASE_URL ?? "" });
    const patch: Record<string, unknown> = {};
    if (!data.action) patch.read_at = new Date().toISOString();
    else patch.action_taken = true;
    await pb.collection(PBC.meetToConnectMessages).update(data.id, patch);
    return { ok: true };
  });

export function MessageDetailPage() {
  const { id } = useParams({ from: "/messages/$id" });
  const navigate = useNavigate();
  const token = currentCustomerToken();
  const [msg, setMsg] = useState<Record<string, unknown> | null>(null);
  const [restaurantName, setRestaurantName] = useState("Restaurant");
  const [missing, setMissing] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!token || !id) return;
    const pb = getPb();
    pb.collection(PB_COLLECTIONS.meetToConnectMessages)
      .getOne(id, { requestKey: null })
      .then(async (r) => {
        setMsg(r);
        const rec = await pb.collection("restaurants").getOne(String(r.restaurant ?? ""), { fields: "name", requestKey: null }).catch(() => null);
        if (rec?.name) setRestaurantName(String(rec.name));
        if (!r.read_at) void markReadFn({ data: { token, id, action: false } });
      })
      .catch(() => setMissing(true));
  }, [id, token]);

  if (!token) return <AuthGate currentPath={`/messages/${id ?? ""}`} />;
  if (missing) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card><p className="text-sm text-ink-soft">This message is not available.</p></Card>
      </main>
    );
  }
  if (!msg) {
    return <main className="mx-auto max-w-2xl px-4 py-10"><p className="text-sm text-ink-mute">Loading…</p></main>;
  }
  const hasAction = msg.has_action === true;
  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="message-detail">
      <Link to="/messages" className="text-sm font-medium text-brand hover:underline">← Messages</Link>
      <h1 className="mt-2 font-display text-2xl text-ink">{restaurantName}</h1>
      {msg.sent_at ? <p className="mt-1 text-xs text-ink-mute">{new Date(String(msg.sent_at)).toLocaleString()}</p> : null}
      <Card className="mt-4">
        <p className="text-sm leading-relaxed text-ink">{String(msg.message_text ?? "")}</p>
        {hasAction ? (
          <div className="mt-4 rounded-xl border border-line bg-wash p-4">
            <p className="font-semibold text-ink">{String(msg.action_label ?? "")}</p>
            {msg.action_details ? <p className="mt-1 text-sm text-ink-soft-2">{String(msg.action_details)}</p> : null}
            {msg.action_deadline ? (
              <p className="mt-1 text-xs font-semibold text-brand">
                By {new Date(String(msg.action_deadline)).toLocaleDateString()}
              </p>
            ) : null}
            <div className="mt-3">
              {msg.action_taken ? (
                <span className="text-sm font-semibold text-green-600">Done ✓</span>
              ) : (
                <Button
                  onClick={() => {
                    setBusy(true);
                    void markReadFn({ data: { token: token!, id: String(id), action: true } }).then(() => {
                      setBusy(false);
                      setMsg({ ...msg, action_taken: true });
                    });
                  }}
                  disabled={busy}
                >
                  {busy ? "Saving…" : String(msg.action_label ?? "Done")}
                </Button>
              )}
            </div>
          </div>
        ) : null}
      </Card>
    </main>
  );
}
