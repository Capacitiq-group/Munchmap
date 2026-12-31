/**
 * Group order page (iteration 3 §6): /group/{orderId}. Participants add
 * items to their own list and see their running total; the signed-in
 * champion submits — services/api createOrder does the R6 apportionment and
 * the per-participant shares are displayed from order_participants.
 */
import { useCallback, useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, FeeLine, Field, Input, Money } from "@munchmap/ui";
import { addGroupOrderItemFn, groupOrderStateFn, submitGroupOrderFn, type GroupOrderState, type ParticipantShare } from "../server/group-orders";
import { currentCustomerToken } from "../lib/auth";
import { quoteExpired } from "../lib/quote-expiry";
import { fetchUberQuoteFn, type UberQuoteOutcome } from "../server/uber-quote";

/** Client-only share link (window is unavailable during SSR). */
function ShareLink() {
  const [href, setHref] = useState("");
  useEffect(() => {
    setHref(window.location.href);
  }, []);
  return <>{href}</>;
}

export function GroupOrderPage({ orderId }: { orderId: string }) {
  const navigate = useNavigate();
  const [state, setState] = useState<GroupOrderState | null>(null);
  const [displayName, setDisplayName] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitResult, setSubmitResult] = useState<{ ok: boolean; message?: string; orderReference?: string; shares?: ParticipantShare[] } | null>(null);
  const [fulfillment, setFulfillment] = useState<"delivery" | "collection">("collection");
  const [delivery, setDelivery] = useState({ contactName: "", contactPhone: "", addressLine1: "", city: "" });
  const [quote, setQuote] = useState<UberQuoteOutcome | null>(null);

  const refresh = useCallback(async () => {
    const res = await groupOrderStateFn({ data: { orderId } });
    setState(res);
    if (res.ok) {
      const saved = window.localStorage.getItem("munchmap-group-name");
      if (saved) setDisplayName((current) => current || saved);
    }
  }, [orderId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    // Persist the display name so returning participants keep theirs.
    if (displayName.trim()) window.localStorage.setItem("munchmap-group-name", displayName.trim());
  }, [displayName]);

  async function addItem(menuItemId: string) {
    if (!displayName.trim()) return;
    await addGroupOrderItemFn({
      data: { orderId, displayName: displayName.trim(), menuItemId, quantity: 1 },
    });
    await refresh();
  }

  async function checkQuote() {
    if (!delivery.addressLine1.trim() || !delivery.city.trim()) return null;
    const res = await fetchUberQuoteFn({
      data: { restaurantId: state?.restaurant.id ?? "", addressLine1: delivery.addressLine1.trim(), city: delivery.city.trim() },
    });
    setQuote(res);
    return res;
  }

  async function submit() {
    const token = currentCustomerToken();
    if (!token) {
      void navigate({ to: "/sign-in" });
      return;
    }
    setSubmitting(true);
    try {
      let activeQuote = quote?.ok ? quote.quote : undefined;
      if (fulfillment === "delivery" && (!activeQuote || quoteExpired(activeQuote))) {
        const fresh = await checkQuote();
        activeQuote = fresh?.ok ? fresh.quote : undefined;
      }
      const res = await submitGroupOrderFn({
        data: {
          orderId,
          token,
          fulfillment,
          ...(fulfillment === "delivery"
            ? {
                delivery: {
                  contactName: delivery.contactName || displayName,
                  contactPhone: delivery.contactPhone,
                  addressLine1: delivery.addressLine1,
                  city: delivery.city,
                },
              }
            : {}),
          ...(fulfillment === "delivery" && activeQuote ? { deliveryQuote: activeQuote } : {}),
        },
      });
      setSubmitResult(res.ok ? { ok: true, orderReference: res.orderReference, shares: res.shares } : { ok: false, message: res.message ?? res.code });
      // On success the draft is retired server-side — keep showing the
      // result card instead of re-fetching the (now deleted) draft.
      if (!res.ok) await refresh();
    } finally {
      setSubmitting(false);
    }
  }

  if (!state) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card>
          <p className="text-sm text-stone-500">Loading group order…</p>
        </Card>
      </main>
    );
  }
  if (!state.ok) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card>
          <h1 className="font-semibold text-stone-800">Group order unavailable</h1>
          <p className="mt-1 text-sm text-stone-500">{state.message ?? state.code}</p>
        </Card>
      </main>
    );
  }

  const myParticipant = state.participants.find(
    (p) => displayName.trim() && p.displayName.toLowerCase() === displayName.trim().toLowerCase(),
  );
  const categories = [...new Set(state.menu.map((m) => m.categoryName))];

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <header className="rounded-2xl bg-brand px-6 py-6 text-white">
        <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Group order</p>
        <h1 className="text-2xl font-bold">{state.restaurant.name}</h1>
        <p className="mt-1 text-sm text-white/75">
          Share this link — everyone adds their own items and pays their share.
        </p>
        <p className="mt-2 font-mono text-sm text-white/90">
          <ShareLink />
        </p>
      </header>

      <div className="mt-6 grid gap-6 lg:grid-cols-[1fr_320px]">
        <section>
          <Card>
            <Field label="Your name (keys your items)">
              <Input value={displayName} onChange={(e) => setDisplayName(e.target.value)} placeholder="e.g. Thandi" />
            </Field>
            {categories.map((categoryName) => (
              <div key={categoryName} className="mt-4">
                <h2 className="mb-2 font-semibold text-stone-700">{categoryName}</h2>
                <div className="flex flex-col gap-2">
                  {state.menu
                    .filter((m) => m.categoryName === categoryName)
                    .map((m) => (
                      <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg border border-stone-100 px-3 py-2">
                        <div>
                          <p className="text-sm font-medium text-stone-800">{m.name}</p>
                          <Money cents={m.priceCents} className="text-xs text-stone-400" />
                        </div>
                        <Button onClick={() => void addItem(m.id)} disabled={!displayName.trim()}>
                          Add
                        </Button>
                      </div>
                    ))}
                </div>
              </div>
            ))}
          </Card>
        </section>

        <aside className="flex flex-col gap-4">
          <Card>
            <h2 className="text-lg font-semibold text-stone-800">Participants</h2>
            <div className="mt-3 flex flex-col gap-3">
              {state.participants.map((p) => (
                <div
                  key={p.participantId}
                  className={`rounded-lg border p-3 text-sm ${
                    myParticipant?.participantId === p.participantId ? "border-[#B8E62E] bg-[#B8E62E]/10" : "border-stone-200"
                  }`}
                >
                  <div className="flex items-center justify-between">
                    <span className="font-medium text-stone-800">{p.displayName}</span>
                    <Money cents={p.runningTotalCents} className="font-semibold text-brand" />
                  </div>
                  <p className="mt-1 text-xs text-stone-500">
                    {p.items.map((i) => `${i.quantity} × ${i.name}`).join(", ") || "Nothing yet"}
                  </p>
                </div>
              ))}
            </div>
            {myParticipant ? (
              <p className="mt-3 rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand">
                Your running total: <Money cents={myParticipant.runningTotalCents} className="font-bold" />
              </p>
            ) : null}
          </Card>

          <Card>
            <h2 className="text-lg font-semibold text-stone-800">Submit the order</h2>
            <div className="mt-3 flex rounded-lg border border-stone-300 p-1 text-sm">
              {(["collection", "delivery"] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => setFulfillment(mode)}
                  className={`flex-1 rounded-md px-3 py-1.5 capitalize ${
                    fulfillment === mode ? "bg-brand text-white" : "text-stone-600 hover:bg-stone-100"
                  }`}
                >
                  {mode}
                </button>
              ))}
            </div>
            {fulfillment === "delivery" ? (
              <div className="mt-3 flex flex-col gap-2">
                <Field label="Contact phone">
                  <Input value={delivery.contactPhone} onChange={(e) => setDelivery({ ...delivery, contactPhone: e.target.value })} />
                </Field>
                <Field label="Address line 1">
                  <Input value={delivery.addressLine1} onChange={(e) => setDelivery({ ...delivery, addressLine1: e.target.value })} onBlur={() => void checkQuote()} />
                </Field>
                <Field label="City">
                  <Input value={delivery.city} onChange={(e) => setDelivery({ ...delivery, city: e.target.value })} onBlur={() => void checkQuote()} />
                </Field>
                {quote ? (
                  quote.ok ? (
                    <FeeLine label="Delivery (Uber Direct quote)" cents={quote.quote?.fee_cents ?? 0} muted />
                  ) : (
                    <p className="text-xs text-red-600">{quote.message ?? "Delivery unavailable — try collection."}</p>
                  )
                ) : null}
              </div>
            ) : null}
            <Button
              onClick={() => void submit()}
              disabled={submitting || !currentCustomerToken()}
              className="mt-3 w-full"
            >
              {submitting ? "Submitting…" : currentCustomerToken() ? "Submit group order" : "Sign in to submit"}
            </Button>
          </Card>

          {submitResult ? (
            submitResult.ok ? (
              <Card className="border-green-200">
                <h3 className="font-semibold text-green-700">Group order placed — {submitResult.orderReference}</h3>
                <div className="mt-3">
                  <h4 className="text-sm font-semibold text-stone-700">Each person's share</h4>
                  {(submitResult.shares ?? []).map((s) => (
                    <FeeLine key={s.displayName} label={s.displayName} cents={s.participantTotalCents} />
                  ))}
                </div>
              </Card>
            ) : (
              <Card className="border-red-200">
                <p className="text-sm text-red-600">{submitResult.message}</p>
              </Card>
            )
          ) : null}
        </aside>
      </div>
    </main>
  );
}
