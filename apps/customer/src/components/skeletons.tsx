/**
 * Loading skeletons (iteration 6 §C) — list/detail placeholders rendered
 * while loaders or client refetches are in flight. Pure presentational,
 * SSR-safe (aria-busy + no animation on the server path).
 */
export function SkeletonLine({ className = "" }: { className?: string }) {
  return <div aria-hidden={true} className={`animate-pulse rounded bg-amber-100 ${className}`} />;
}

export function SkeletonCard() {
  return (
    <div className="rounded-2xl border border-stone-200 bg-white p-4 shadow-sm" data-skeleton="card">
      <SkeletonLine className="h-40 w-full" />
      <SkeletonLine className="mt-3 h-5 w-2/3" />
      <SkeletonLine className="mt-2 h-4 w-1/2" />
      <SkeletonLine className="mt-2 h-4 w-1/3" />
    </div>
  );
}

export function SkeletonGrid({ count = 6 }: { count?: number }) {
  return (
    <div data-skeleton="grid" aria-busy={true} className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
      {Array.from({ length: count }, (_, i) => (
        <SkeletonCard key={i} />
      ))}
    </div>
  );
}

export function SkeletonDetail() {
  return (
    <div data-skeleton="detail" aria-busy={true} className="flex flex-col gap-4">
      <SkeletonLine className="h-72 w-full rounded-3xl" />
      <SkeletonLine className="h-6 w-1/2" />
      <SkeletonLine className="h-4 w-2/3" />
      <div className="grid gap-4 lg:grid-cols-[1fr_360px]">
        <div className="flex flex-col gap-3">
          {Array.from({ length: 4 }, (_, i) => (
            <SkeletonLine key={i} className="h-20 w-full rounded-xl" />
          ))}
        </div>
        <SkeletonLine className="h-64 w-full rounded-xl" />
      </div>
    </div>
  );
}
