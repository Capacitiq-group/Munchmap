/**
 * Review gate UI (iteration-12 §3.5). Only signed-in users with a
 * completed order AT THIS RESTAURANT can review — no guest mode. States:
 * guest → "Sign in to review"; no completed order → quiet info line;
 * already reviewed → confirmation + edit link; eligible → Coquelicot
 * "Write a review" opening the star + text modal.
 */
import { useEffect, useState } from "react";
import { Button, Field, Input } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { currentCustomerToken } from "../lib/auth";
import { reviewEligibilityFn, submitReviewFn, type ReviewEligibility } from "../server/reviews";

export function ReviewGate({ restaurantId, restaurantName }: { restaurantId: string; restaurantName: string }) {
  const [eligibility, setEligibility] = useState<ReviewEligibility | null>(null);
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(5);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const token = currentCustomerToken();
    reviewEligibilityFn({ data: { ...(token ? { token } : {}), restaurantId } })
      .then((res) => {
        if (!cancelled) setEligibility(res);
      })
      .catch(() => {
        if (!cancelled) setEligibility({ state: "guest" });
      });
    return () => {
      cancelled = true;
    };
  }, [restaurantId, done]);

  if (!eligibility) return null;

  async function submit() {
    if (!eligibility?.orderId) return;
    setBusy(true);
    setError(null);
    const token = currentCustomerToken();
    const res = await submitReviewFn({
      data: { ...(token ? { token } : { token: "" }), orderId: eligibility.orderId, rating, ...(text ? { text } : {}) },
    });
    setBusy(false);
    if (res.ok) {
      setDone(true);
      setOpen(false);
    } else {
      setError(res.message ?? "Could not submit the review.");
    }
  }

  if (eligibility.state === "guest") {
    return (
      <div className="mt-3" data-testid="review-gate-guest">
        <Link
          to="/sign-in"
          search={{ returnTo: window.location.pathname }}
          className="inline-block rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
        >
          Sign in to review
        </Link>
        <p className="mt-1 text-xs text-ink-mute">Reviews are for diners with a completed order — no guest reviews.</p>
      </div>
    );
  }

  if (eligibility.state === "no_completed_order") {
    return (
      <p className="mt-3 text-sm text-ink-soft" data-testid="review-gate-no-order">
        Order from {restaurantName} to leave a review.
      </p>
    );
  }

  if (eligibility.state === "already_reviewed") {
    return (
      <p className="mt-3 text-sm text-ink-soft" data-testid="review-gate-done">
        You reviewed this restaurant
        {eligibility.existing?.createdAt ? ` on ${new Date(eligibility.existing.createdAt).toLocaleDateString()}` : ""}.
        {" "}
        <a href="/order-status" className="font-semibold text-brand hover:underline">Manage your review</a>
      </p>
    );
  }

  if (done) {
    return (
      <p className="mt-3 text-sm font-semibold text-green-600" data-testid="review-submitted">
        Thanks — your review is live.
      </p>
    );
  }

  return (
    <div className="mt-3">
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="rounded-full bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
        data-testid="write-review"
      >
        Write a review
      </button>
      {open ? (
        <div className="fixed inset-0 z-[80] flex items-end justify-center bg-brand-dark/60 md:items-center" role="dialog" aria-label="Write a review" data-testid="review-modal">
          <div className="w-full max-w-md rounded-t-2xl bg-canvas p-5 md:rounded-2xl">
            <h3 className="font-display text-xl text-ink">Review {restaurantName}</h3>
            <div className="mt-3 flex gap-1" role="radiogroup" aria-label="Star rating">
              {[1, 2, 3, 4, 5].map((n) => (
                <button
                  key={n}
                  type="button"
                  role="radio"
                  aria-checked={rating === n}
                  aria-label={`${n} star${n === 1 ? "" : "s"}`}
                  onClick={() => setRating(n)}
                  className={`text-2xl leading-none ${n <= rating ? "text-brand" : "text-line-strong"}`}
                >
                  ★
                </button>
              ))}
            </div>
            <Field label="Your review (optional)">
              <textarea
                value={text}
                onChange={(e) => setText(e.target.value)}
                maxLength={2000}
                rows={4}
                className="w-full rounded-lg border border-line bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none"
                placeholder="What did you think?"
              />
            </Field>
            {error ? <p className="text-sm font-semibold text-red-600">{error}</p> : null}
            <div className="mt-3 flex justify-end gap-2">
              <Button variant="ghost" onClick={() => setOpen(false)}>
                Cancel
              </Button>
              <Button onClick={() => void submit()} disabled={busy}>
                {busy ? "Submitting…" : "Submit review"}
              </Button>
            </div>
          </div>
        </div>
      ) : null}
    </div>
  );
}

export { Input };
