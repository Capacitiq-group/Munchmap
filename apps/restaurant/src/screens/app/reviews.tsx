/**
 * Read-only reviews list (iteration-4 Gap 2): published reviews for the
 * signed-in owner's restaurant via reviewsListFn. Reviews are written by
 * customers on completed orders; the portal reads them — moderating
 * (unpublishing) a reported review is an admin-app action.
 */
import { Card, StatusBadge } from "@munchmap/ui";
import type { ReviewsListDto } from "../../lib/api-types.js";

export function ReviewsScreen({ data }: { data: ReviewsListDto | null }) {
  if (!data) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Reviews</h1>
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          Reviews could not be loaded — refresh the page.
        </p>
      </section>
    );
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Reviews</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Published guest feedback — one review per completed order. Read-only: moderation is handled by MunchMap.
      </p>

      <div className="mt-4 flex flex-wrap items-center gap-3">
        <span className="rounded-lg bg-brand px-3 py-1.5 text-sm font-bold text-white">
          {data.averageRating.toFixed(1)} / 5
        </span>
        <span className="text-sm text-stone-600 dark:text-stone-300">
          {data.reviewCount} review{data.reviewCount === 1 ? "" : "s"} · kept up to date automatically as diners
          review their orders
        </span>
      </div>

      {data.reviews.length === 0 ? (
        <Card className="mt-4 dark:border-stone-800 dark:bg-stone-900">
          <p className="text-sm text-stone-500 dark:text-stone-400">
            No published reviews yet — diners can rate the kitchen once their order completes.
          </p>
        </Card>
      ) : (
        <ul className="mt-4 flex flex-col divide-y divide-stone-100 rounded-xl border border-stone-200 bg-white dark:divide-stone-800 dark:border-stone-800 dark:bg-stone-900">
          {data.reviews.map((review) => (
            <li key={review.id} className="flex flex-col gap-1 px-4 py-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-sm font-semibold text-amber-500">
                  {"★".repeat(review.rating)}
                  <span className="text-stone-300 dark:text-stone-600">{"★".repeat(5 - review.rating)}</span>
                </span>
                <span className="text-xs text-stone-400">
                  {review.createdAt ? new Date(review.createdAt).toLocaleDateString() : ""}
                </span>
              </div>
              {review.text ? (
                <p className="text-sm text-stone-600 dark:text-stone-300">{review.text}</p>
              ) : (
                <p className="text-xs text-stone-400">Rated without a comment.</p>
              )}
            </li>
          ))}
        </ul>
      )}

      <p className="mt-3 flex items-center gap-2 text-xs text-stone-400">
        <StatusBadge status="active" /> published reviews only — reported reviews are queued for admin moderation.
      </p>
    </section>
  );
}
