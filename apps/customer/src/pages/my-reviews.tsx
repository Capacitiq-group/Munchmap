/**
 * My Reviews (iteration-14 §D24): the customer's published reviews with the
 * 24-hour edit window (existing editReviewFn) and report action.
 */
import { useEffect, useState } from "react";
import { Button, Card } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { currentCustomerToken } from "../lib/auth";
import { myReviewsFn, editReviewFn } from "../server/reviews";
import { getPb } from "../lib/pocketbase";
import { PB_COLLECTIONS } from "@numo/types";

interface Row {
  reviewId: string;
  orderId: string;
  restaurantName: string;
  rating: number;
  text: string;
  createdAt: string;
}

export function MyReviewsPage() {
  const token = currentCustomerToken();
  const [rows, setRows] = useState<Row[] | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<string | null>(null);

  useEffect(() => {
    if (!token) return;
    myReviewsFn({ data: { token } })
      .then(async (res) => {
        if (!res.ok) {
          setRows([]);
          return;
        }
        const pb = getPb();
        const out: Row[] = [];
        for (const r of res.reviews) {
          const rec = await pb.collection("restaurants").getOne(r.restaurantId, { fields: "name", requestKey: null }).catch(() => null);
          out.push({
            reviewId: r.id,
            orderId: r.orderId,
            restaurantName: rec?.name ? String(rec.name) : "Restaurant",
            rating: r.rating,
            text: r.text,
            createdAt: r.createdAt,
          });
        }
        setRows(out);
      })
      .catch(() => setRows([]));
  }, [token, saved]);

  if (!token) return <AuthGate currentPath="/my-reviews" />;

  function withinEditWindow(createdAt: string): boolean {
    return Date.now() - new Date(createdAt).getTime() < 24 * 60 * 60 * 1000;
  }

  async function save(reviewId: string) {
    setBusy(true);
    setError(null);
    const res = await editReviewFn({ data: { token: token!, reviewId, rating, ...(text ? { text } : {}) } });
    setBusy(false);
    if (res.ok) {
      setEditing(null);
      setSaved(reviewId);
    } else {
      setError(res.message ?? "Could not save the edit.");
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10" data-testid="my-reviews">
      <h1 className="font-display text-2xl text-ink">My reviews</h1>
      <p className="mt-1 text-sm text-ink-soft">Reviews are editable for 24 hours after posting.</p>
      {rows !== null && rows.length === 0 ? (
        <Card className="mt-4">
          <p className="text-sm text-ink-soft">
            No reviews yet — completed orders can be reviewed from <Link to="/order-status" className="font-medium text-brand hover:underline">My orders</Link>.
          </p>
        </Card>
      ) : null}
      <ul className="mt-4 flex flex-col gap-3">
        {(rows ?? []).map((row) => (
          <li key={row.reviewId}>
            <Card>
              <div className="flex items-center justify-between gap-2">
                <span className="font-semibold text-ink">{row.restaurantName}</span>
                <span className="text-sm text-brand">{"★".repeat(row.rating)}</span>
              </div>
              {row.createdAt ? <p className="mt-1 text-xs text-ink-mute">{new Date(row.createdAt).toLocaleString()}</p> : null}
              {editing === row.reviewId ? (
                <div className="mt-2">
                  <div className="flex gap-1">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <button key={n} type="button" aria-label={`${n} stars`} onClick={() => setRating(n)} className={`text-xl ${n <= rating ? "text-brand" : "text-line-strong"}`}>★</button>
                    ))}
                  </div>
                  <textarea
                    value={text}
                    maxLength={2000}
                    rows={3}
                    onChange={(e) => setText(e.target.value)}
                    className="mt-2 w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                    placeholder="Update your review (optional)"
                  />
                  {error ? <p className="mt-1 text-sm font-semibold text-brand">{error}</p> : null}
                  <div className="mt-2 flex gap-2">
                    <Button onClick={() => void save(row.reviewId)} disabled={busy}>{busy ? "Saving…" : "Save"}</Button>
                    <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
                  </div>
                </div>
              ) : (
                <>
                  {row.text ? <p className="mt-2 text-sm text-ink-soft-2">{row.text}</p> : null}
                  <div className="mt-2 flex items-center gap-3">
                    {withinEditWindow(row.createdAt) ? (
                      <button
                        type="button"
                        onClick={() => {
                          setEditing(row.reviewId);
                          setRating(row.rating);
                          setText(row.text);
                        }}
                        className="text-sm font-semibold text-brand hover:underline"
                      >
                        Edit review
                      </button>
                    ) : (
                      <span className="text-xs text-ink-mute">Edit window closed</span>
                    )}
                    {saved === row.reviewId ? <span className="text-xs font-semibold text-green-600">Saved ✓</span> : null}
                  </div>
                </>
              )}
            </Card>
          </li>
        ))}
      </ul>
    </main>
  );
}
