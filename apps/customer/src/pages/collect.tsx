import { useEffect, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Card, Money } from "@numo/ui";
import { collectionPreviewFn, confirmCollectionFn, type CollectionPreview } from "../server/collection";

export interface CollectPageProps {
  orderId: string;
  code: string;
}

/**
 * Counter-side collection verification — deliberately UNAUTHENTICATED
 * (ported from the source). The reference + status verification happens in
 * the server function, which is rate-limited server-side.
 */
export function CollectPage({ orderId, code }: CollectPageProps) {
  const navigate = useNavigate();
  const [preview, setPreview] = useState<CollectionPreview | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [confirmedRef, setConfirmedRef] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    collectionPreviewFn({ data: { orderId, code } })
      .then((result) => {
        if (cancelled) return;
        setPreview(result);
        if (!result.ok) setError(result.message ?? result.code ?? "Could not load this order.");
      })
      .catch((err) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : String(err));
        setPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [orderId, code]);

  async function confirm() {
    setConfirming(true);
    setError(null);
    try {
      const result = await confirmCollectionFn({ data: { orderId, code } });
      if (result.ok) {
        setConfirmedRef(result.orderReference ?? "");
      } else {
        setError(result.message ?? result.code ?? "Could not confirm collection.");
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setConfirming(false);
    }
  }

  return (
    <main className="mx-auto max-w-lg px-4 py-12">
      <Card>
        <div className="flex items-center justify-between">
          <h1 className="text-xl font-bold text-stone-800">Counter collection</h1>
          <button
            type="button"
            onClick={() => void navigate({ to: "/" })}
            className="text-sm text-stone-400 hover:text-stone-600"
          >
            Close
          </button>
        </div>

        {confirmedRef !== null ? (
          <div className="mt-4 rounded-lg bg-green-50 px-4 py-3 text-green-800">
            <p className="font-semibold">Collected — {confirmedRef}</p>
            <p className="mt-1 text-sm">The order was marked as collected by the kitchen.</p>
          </div>
        ) : preview?.ok ? (
          <div className="mt-4 flex flex-col gap-3">
            <p className="text-sm text-stone-600">
              Order <span className="font-mono font-semibold text-[#FF4000]">{preview.orderReference}</span> —{" "}
              {preview.restaurantName}
            </p>
            <div className="rounded-lg border border-stone-200 px-3 py-2 text-sm">
              <div className="mb-1 font-medium text-stone-700">Items preview</div>
              {(preview.items ?? []).map((item, idx) => (
                <div key={idx} className="flex justify-between text-stone-600">
                  <span>
                    {item.quantity} × {item.name}
                  </span>
                  <Money cents={item.lineTotalCents} className="text-stone-500" />
                </div>
              ))}
              <div className="mt-1 flex justify-between border-t border-stone-200 pt-1 font-semibold text-stone-800">
                <span>Total (server-computed)</span>
                <Money cents={preview.orderTotalCents ?? 0} />
              </div>
            </div>
            {preview.alreadyCollected ? (
              <p className="rounded-lg bg-stone-100 px-3 py-2 text-sm text-stone-600">
                This order is already collected or completed.
              </p>
            ) : (
              <button
                type="button"
                onClick={confirm}
                disabled={confirming || preview.status !== "ready_for_collection"}
                className="rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
              >
                {confirming ? "Confirming…" : "Confirm collection"}
              </button>
            )}
          </div>
        ) : (
          <p className="mt-4 text-sm text-stone-500">{error ?? "Loading order…"}</p>
        )}

        {error && preview?.ok ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}
      </Card>
      <p className="mt-3 text-center text-xs text-stone-400">
        Staff action — public page, verified server-side against the order's collection reference.
      </p>
    </main>
  );
}
