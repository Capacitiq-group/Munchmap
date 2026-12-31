/**
 * Loading skeletons (iteration 6): route-level pending components for the
 * orders / KDS / menu screens. Rendered by the router while a route's
 * async loader runs, so navigation never lands on a blank page.
 */

export function OrdersSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading orders">
      <div className="h-6 w-32 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
      <div className="mt-2 h-4 w-72 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
      <div className="mt-6 h-24 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-800/60" />
      <div className="mt-6 overflow-hidden rounded-xl border border-stone-200 dark:border-stone-800">
        {[0, 1, 2, 3].map((row) => (
          <div
            key={row}
            className="flex items-center justify-between border-b border-stone-100 px-4 py-3 last:border-0 dark:border-stone-800"
          >
            <div className="h-4 w-24 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
            <div className="h-4 w-16 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
            <div className="h-4 w-16 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
            <div className="h-4 w-12 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function KdsSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading kitchen board">
      <div className="h-6 w-24 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
      <div className="mt-6 grid gap-4 md:grid-cols-4">
        {[0, 1, 2, 3].map((column) => (
          <div key={column} className="flex flex-col gap-3">
            <div className="h-4 w-20 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
            <div className="h-28 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-800/60" />
            <div className="h-28 animate-pulse rounded-xl bg-stone-100 dark:bg-stone-800/60" />
          </div>
        ))}
      </div>
    </section>
  );
}

export function MenuSkeleton() {
  return (
    <section aria-busy="true" aria-label="Loading menu">
      <div className="h-6 w-20 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
      <div className="mt-6 flex gap-2">
        {[0, 1, 2].map((chip) => (
          <div key={chip} className="h-8 w-24 animate-pulse rounded-full bg-stone-100 dark:bg-stone-800/60" />
        ))}
      </div>
      <div className="mt-6 flex flex-col gap-3">
        {[0, 1, 2, 3, 4].map((row) => (
          <div key={row} className="flex items-center gap-3 rounded-xl border border-stone-200 px-4 py-3 dark:border-stone-800">
            <div className="h-10 w-10 animate-pulse rounded-lg bg-stone-200 dark:bg-stone-800" />
            <div className="flex-1">
              <div className="h-4 w-40 animate-pulse rounded bg-stone-200 dark:bg-stone-800" />
              <div className="mt-2 h-3 w-24 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
            </div>
            <div className="h-4 w-14 animate-pulse rounded bg-stone-100 dark:bg-stone-800/60" />
          </div>
        ))}
      </div>
    </section>
  );
}
