import { BRAND } from "@numo/ui";
import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Card, FeeLine, Money, StatusBadge } from "@numo/ui";
import { PB_COLLECTIONS } from "@numo/types";
import type PocketBase from "pocketbase";
import type { RecordModel } from "pocketbase";
import { getPb } from "../lib/pocketbase";
import { useCustomerAuth } from "../lib/auth";
import { StatusTimeline } from "../components/status-timeline";
import { ReportDialog, ReportButton, type ReportTarget } from "../components/report-dialog";
import { orderReceiptFn, type OrderReceipt } from "../server/order-receipt";
import { submitReviewFn, editReviewFn, myReviewsFn } from "../server/reviews";
import { buildReviewSubmission, isReviewableStatus } from "../lib/review-form";
import { reviewEditWindow, reviewEditLabel, type OwnReviewRow } from "../lib/review-edit";
import { isSessionExpiredError, sessionExpiredRedirect } from "../lib/routing";
import { AuthGate } from "../components/auth-gate";
import { EmptyOrders } from "../components/empty-state";
import { SkeletonLine } from "../components/skeletons";
import { ACTIVE_ORDER_STATUSES } from "../lib/order-timeline";
import { saveCart, type CartLine } from "../lib/cart";
import { currentCustomerToken } from "../lib/auth";

export interface CustomerOrderRow {
  id: string;
  orderReference: string;
  restaurantName: string;
  restaurantSlug: string;
  restaurantId: string;
  status: string;
  deliveryMode: string;
  isCollection: boolean;
  collectionReference: string;
  submittedAt: string;
  foodSubtotalPreDiscountCents: number;
  discountTotalCents: number;
  deliveryCents: number;
  lowOrderFeeCents: number;
  coordinationFeeTotalCents: number;
  deliveryProcessingFeeCents: number;
  creditsAppliedCents: number;
  orderTotalCents: number;
}

const POLL_MS = 5000;

export function OrderStatusPage() {
  const { user } = useCustomerAuth();
  const navigate = useNavigate();
  const [orders, setOrders] = useState<CustomerOrderRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expanded, setExpanded] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<OrderReceipt | null>(null);
  const [reportTarget, setReportTarget] = useState<ReportTarget | null>(null);
  const [ownReviews, setOwnReviews] = useState<Map<string, OwnReviewRow>>(new Map());
  const timer = useRef<ReturnType<typeof setInterval> | null>(null);

  const refresh = useCallback(async () => {
    const pb: PocketBase = getPb();
    if (!pb.authStore.isValid) return;
    setLoading(true);
    try {
      // The orders list rule already scopes to orders where the current
      // user is the champion or a participant — no client-side filtering.
      // Drafts are group-order workspaces, not orders.
      const records: RecordModel[] = await pb.collection(PB_COLLECTIONS.orders).getFullList({
        sort: "-submitted_at",
        expand: "restaurant",
        requestKey: null,
      });
      setOrders(records.filter((r) => String(r.status ?? "") !== "draft").map(mapOrderRow));
      setError(null);
      const token = currentCustomerToken();
      if (token) {
        // Own reviews for the edit UI (iteration 6 §B1): orderId -> review.
        const mine = await myReviewsFn({ data: { token } }).catch(() => null);
        if (mine?.ok) {
          setOwnReviews(new Map(mine.reviews.map((r) => [r.orderId, r])));
        }
      }
    } catch (err) {
      if (isSessionExpiredError(err)) {
        const href = sessionExpiredRedirect(err, "/order-status");
        if (href) {
          window.location.assign(href);
          return;
        }
      }
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  // Depend on the stable user id (not the object identity) so the polling
  // effect never re-runs per render.
  const userId = user?.id ?? null;

  useEffect(() => {
    if (!userId) {
      setOrders([]);
      return;
    }
    void refresh();
    timer.current = setInterval(() => void refresh(), POLL_MS);
    return () => {
      if (timer.current) clearInterval(timer.current);
    };
  }, [userId, refresh]);

  async function toggleReceipt(order: CustomerOrderRow) {
    if (expanded === order.id) {
      setExpanded(null);
      setReceipt(null);
      return;
    }
    setExpanded(order.id);
    setReceipt(null);
    const token = currentCustomerToken();
    if (!token) return;
    const res = await orderReceiptFn({ data: { orderId: order.id, token } });
    setReceipt(res);
  }

  async function reorder(order: CustomerOrderRow) {
    const token = currentCustomerToken();
    if (!token) return;
    const res = await orderReceiptFn({ data: { orderId: order.id, token } });
    if (!res.ok) return;
    const lines: CartLine[] = res.items.map((item) => ({
      menuItemId: item.menuItemId,
      name: item.name,
      priceCents: item.unitPriceCents,
      quantity: item.quantity,
    }));
    saveCart(window.sessionStorage, res.restaurantId, lines);
    void navigate({ to: "/restaurant/$slug", params: { slug: res.restaurantSlug } });
  }

  if (!user) {
    // Auth-gated route (iteration 6 §C): bounce to /sign-in?returnTo=….
    return <AuthGate currentPath="/order-status" />;
  }

  const active = orders.filter((o) => ACTIVE_ORDER_STATUSES.includes(o.status));
  const history = orders.filter((o) => !ACTIVE_ORDER_STATUSES.includes(o.status));

  return (
    <main className="page page-narrow">
      <div className="flex items-center justify-between">
        <h1 className="page-title text-stone-800">My orders</h1>
        <span className="text-xs text-stone-400">
          {loading ? "Refreshing…" : "Updates automatically"}
        </span>
      </div>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <h2 className="mt-6 section-title text-stone-700">Active</h2>
      <div className="mt-3 flex flex-col gap-4">
        {active.length === 0 ? (
          loading && orders.length === 0 ? (
            <Card aria-busy={true}><SkeletonLine className="h-16 w-full" /></Card>
          ) : (
            <Card>
              <p className="text-sm text-stone-500">No active orders right now.</p>
            </Card>
          )
        ) : null}
        {active.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            expanded={expanded === order.id}
            receipt={receipt}
            ownReview={ownReviews.get(order.id) ?? null}
            onToggle={() => void toggleReceipt(order)}
            onReorder={() => void reorder(order)}
            onReport={(target) => setReportTarget(target)}
          />
        ))}
      </div>

      <h2 className="mt-12 mb-3 section-title text-stone-700">History</h2>
      <div className="mt-3 flex flex-col gap-4">
        {history.length === 0 ? (
          loading && orders.length === 0 ? (
            <Card aria-busy={true}><SkeletonLine className="h-16 w-full" /></Card>
          ) : (
            <EmptyOrders />
          )
        ) : null}
        {history.map((order) => (
          <OrderCard
            key={order.id}
            order={order}
            expanded={expanded === order.id}
            receipt={receipt}
            ownReview={ownReviews.get(order.id) ?? null}
            onToggle={() => void toggleReceipt(order)}
            onReorder={() => void reorder(order)}
            onReport={(target) => setReportTarget(target)}
          />
        ))}
      </div>

      {reportTarget ? <ReportDialog target={reportTarget} open={true} onClose={() => setReportTarget(null)} /> : null}
    </main>
  );
}

function OrderCard({
  order,
  expanded,
  receipt,
  ownReview,
  onToggle,
  onReorder,
  onReport,
}: {
  order: CustomerOrderRow;
  expanded: boolean;
  receipt: OrderReceipt | null;
  ownReview: OwnReviewRow | null;
  onToggle: () => void;
  onReorder: () => void;
  onReport: (target: ReportTarget) => void;
}) {
  const showPassThrough = order.deliveryProcessingFeeCents > 0;
  return (
    <Card className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <div className="font-mono font-semibold text-ink">{order.orderReference}</div>
          <div className="text-sm text-stone-600">
            {order.restaurantName} · {order.isCollection ? "Collection" : "Delivery"}
            {order.submittedAt ? ` · ${new Date(order.submittedAt).toLocaleString()}` : ""}
          </div>
        </div>
        <StatusBadge status={order.status} />
      </div>

      {order.isCollection && order.collectionReference ? (
        <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-ink">
          Collection reference: <span className="font-mono font-bold">{order.collectionReference}</span>
        </p>
      ) : null}

      <StatusTimeline status={order.status} deliveryMode={order.deliveryMode} />

      {/* Fee breakdown straight from the order record's *_cents fields. */}
      <details className="border-t border-stone-200">
        <summary className="flex min-h-11 cursor-pointer items-center text-sm font-semibold text-ink">Price breakdown</summary>
        <div className="pb-2">
        <FeeLine label="Food subtotal" cents={order.foodSubtotalPreDiscountCents} />
        {order.discountTotalCents > 0 ? (
          <FeeLine label="Discount" cents={-order.discountTotalCents} />
        ) : null}
        <FeeLine label="Delivery" cents={order.deliveryCents} />
        <FeeLine label="Low-order fee" cents={order.lowOrderFeeCents} />
        <FeeLine label="Coordination fees" cents={order.coordinationFeeTotalCents} />
        {showPassThrough ? (
          <FeeLine label="Payment processing fee (delivery)" cents={order.deliveryProcessingFeeCents} />
        ) : null}
        {receipt?.ok && receipt.creditOffsetLines.length > 0
          ? receipt.creditOffsetLines.map((line) => (
              <FeeLine key={line.label} label={line.label} cents={line.cents} />
            ))
          : order.creditsAppliedCents > 0 && !receipt?.ok
            ? (
              <FeeLine label="Numo Credits applied" cents={-order.creditsAppliedCents} />
            )
            : null}
        <div className="mt-1 flex items-center justify-between pb-2 font-semibold">
          <span className="text-stone-800">Total</span>
          <Money cents={order.orderTotalCents} className="text-ink" />
        </div>
      </div>
      </details>

      {expanded && receipt?.ok ? (
        <div className="rounded-lg bg-stone-50 p-3">
          <div className="flex items-center gap-2 rounded-lg bg-brand-dark px-3 py-2">
            <img src={BRAND.assets.logo} alt="NUMO" width={32} height={32} />
            <h3 className="text-sm font-semibold text-white">Receipt — line items</h3>
          </div>
          <div className="mt-2 flex flex-col gap-1">
            {receipt.items.map((item) => (
              <div key={item.id} className="flex items-center justify-between text-sm">
                <span className="text-stone-600">
                  {item.quantity} × {item.name}
                  {item.participantName ? ` (${item.participantName})` : ""}
                </span>
                <Money cents={item.lineTotalCents} className="text-stone-700" />
              </div>
            ))}
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={onToggle}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          {expanded ? "Hide receipt" : "View receipt"}
        </button>
        <button
          type="button"
          onClick={onReorder}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          Reorder
        </button>
        <ReportButton
          label="Report order"
          onClick={() =>
            onReport({ restaurantId: order.restaurantId, restaurantName: order.restaurantName, targetType: "other" })
          }
        />
      </div>

      {/* Review submission (iteration-4 Gap 2): completed orders only —
          rating 1-5 + optional text, validated client-side and by
          services/api createReview server-side. */}
      {isReviewableStatus(order.status) ? (
        ownReview ? (
          <ReviewEditBox review={ownReview} />
        ) : (
          <ReviewBox orderId={order.id} />
        )
      ) : null}
    </Card>
  );
}

function ReviewBox({ orderId }: { orderId: string }) {
  const token = currentCustomerToken();
  const [rating, setRating] = useState(0);
  const [text, setText] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!token) {
    return (
      <p className="rounded-lg bg-stone-50 px-3 py-2 text-xs text-stone-500">
        Completed order — sign in to rate it and leave a review.
      </p>
    );
  }
  if (done) {
    return (
      <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
        Thanks — your review is published on the restaurant page.
      </p>
    );
  }

  async function submit() {
    const built = buildReviewSubmission(orderId, rating, text);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const outcome = await submitReviewFn({ data: { token: token!, ...built.payload } });
      if (outcome.ok) {
        setDone(true);
      } else {
        setError(outcome.message ?? outcome.code ?? "Could not submit the review.");
      }
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
      <p className="text-sm font-semibold text-stone-700">Rate this order</p>
      <div className="mt-1 flex items-center gap-1" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={rating === star}
            aria-label={`${star} star${star === 1 ? "" : "s"}`}
            onClick={() => setRating(star)}
            className={`text-xl leading-none ${star <= rating ? "text-amber-500" : "text-stone-300 hover:text-amber-300"}`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={2}
        maxLength={2000}
        placeholder="Optional — how was the food and service?"
        className="mt-2 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
      />
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      <button
        type="button"
        onClick={() => void submit()}
        disabled={submitting}
        className="mt-2 rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-ink-contrast hover:opacity-90 disabled:opacity-50"
      >
        {submitting ? "Sending…" : "Submit review"}
      </button>
    </div>
  );
}

function mapOrderRow(record: RecordModel): CustomerOrderRow {
  const restaurant = record.expand?.restaurant as RecordModel | undefined;
  return {
    id: String(record.id),
    orderReference: String(record.order_reference ?? ""),
    restaurantName: restaurant ? String(restaurant.name ?? "Restaurant") : "Restaurant",
    restaurantSlug: String(restaurant?.slug ?? ""),
    restaurantId: String(restaurant?.id ?? ""),
    status: String(record.status ?? ""),
    deliveryMode: String(record.delivery_mode ?? "collection"),
    isCollection: String(record.delivery_mode ?? "") === "collection",
    collectionReference: String(record.collection_reference ?? ""),
    submittedAt: String(record.submitted_at ?? ""),
    foodSubtotalPreDiscountCents: Number(record.food_subtotal_pre_discount_cents ?? 0),
    discountTotalCents: Number(record.discount_total_cents ?? 0),
    deliveryCents: Number(record.delivery_cents ?? 0),
    lowOrderFeeCents: Number(record.low_order_fee_cents ?? 0),
    coordinationFeeTotalCents: Number(record.coordination_fee_total_cents ?? 0),
    deliveryProcessingFeeCents: Number(record.delivery_processing_fee_cents ?? 0),
    creditsAppliedCents: Number(record.credits_applied_cents ?? 0),
    orderTotalCents: Number(record.order_total_cents ?? 0),
  };
}

/**
 * Review EDIT UI (iteration 6 §B1): the review exists for this completed
 * order. "Edit review" opens the prefilled rating/text editor for 24h after
 * creation; after the window the button is disabled with the honest
 * "Editing window closed (24h)" label. The server (editOwnReview) enforces
 * the same window authoritatively.
 */
function ReviewEditBox({ review }: { review: OwnReviewRow }) {
  const token = currentCustomerToken();
  const [, setTick] = useState(0);
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(review.rating);
  const [text, setText] = useState(review.text);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const window_ = reviewEditWindow(review.createdAt);

  if (done) {
    return (
      <p className="rounded-lg bg-green-50 px-3 py-2 text-sm text-green-800">
        Review updated — the restaurant page now shows your changes.
      </p>
    );
  }

  async function save() {
    const token = currentCustomerToken();
    if (!token) return;
    const built = buildReviewSubmission(review.orderId, rating, text);
    if (!built.ok) {
      setError(built.error);
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const outcome = await editReviewFn({
        data: { token, reviewId: review.id, rating: built.payload.rating, ...(built.payload.text !== undefined ? { text: built.payload.text } : {}) },
      });
      if (outcome.ok) {
        setDone(true);
      } else {
        setError(outcome.message ?? outcome.code ?? "Could not update the review.");
      }
    } finally {
      setSaving(false);
    }
  }

  if (!editing) {
    return (
      <div className="flex flex-wrap items-center gap-2 rounded-lg bg-stone-50 px-3 py-2">
        <span className="text-sm text-amber-600">
          {"★".repeat(review.rating)}
          <span className="text-stone-300">{"★".repeat(5 - review.rating)}</span>
        </span>
        <span className="min-w-0 flex-1 truncate text-sm text-stone-500">
          {review.text || "Your review (no text)"}
        </span>
        {window_.state === "expired" ? (
          <span title="Reviews are editable for 24 hours after posting." className="text-xs text-stone-400">
            {reviewEditLabel(window_)}
          </span>
        ) : (
          <button
            type="button"
            data-review-edit="enabled"
            onClick={() => {
              setEditing(true);
              setTick((t) => t + 1);
            }}
            className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            Edit review
          </button>
        )}
        {window_.state === "expired" ? null : (
          <span className="text-xs text-stone-400">{window_.hoursLeft}h left to edit</span>
        )}
      </div>
    );
  }

  return (
    <div className="rounded-lg border border-stone-200 bg-stone-50 p-3">
      <p className="text-sm font-semibold text-stone-700">Edit your review</p>
      <div className="mt-1 flex items-center gap-1" role="radiogroup" aria-label="Star rating">
        {[1, 2, 3, 4, 5].map((star) => (
          <button
            key={star}
            type="button"
            role="radio"
            aria-checked={rating === star}
            aria-label={`${star} star${star === 1 ? "" : "s"}`}
            onClick={() => setRating(star)}
            className={`text-xl leading-none ${star <= rating ? "text-amber-500" : "text-stone-300 hover:text-amber-300"}`}
          >
            ★
          </button>
        ))}
      </div>
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        rows={3}
        maxLength={2000}
        className="mt-2 w-full rounded-lg border border-stone-300 px-2 py-1.5 text-sm"
      />
      {error ? <p className="mt-1 text-xs text-red-600">{error}</p> : null}
      <div className="mt-2 flex gap-2">
        <button
          type="button"
          onClick={() => void save()}
          disabled={saving}
          className="rounded-lg bg-ink px-3 py-1.5 text-sm font-medium text-ink-contrast hover:opacity-90 disabled:opacity-50"
        >
          {saving ? "Saving…" : "Save changes"}
        </button>
        <button
          type="button"
          onClick={() => setEditing(false)}
          className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm font-medium text-stone-700 hover:bg-stone-50"
        >
          Cancel
        </button>
      </div>
    </div>
  );
}
