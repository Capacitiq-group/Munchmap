/**
 * Friendly 404 (iteration 6 §C): used by the root notFoundComponent and the
 * deep-link guards on /restaurant/[slug], /restaurants/[slug] and
 * /discover/[collection] (unknown slug / collection -> this page, noindexed
 * via each route's head()).
 */
import { Link } from "@tanstack/react-router";

export function NotFoundPage() {
  return (
    <main data-not-found="true" className="mx-auto max-w-2xl px-4 py-16">
      <div className="rounded-2xl border border-dashed border-stone-300 bg-white p-10 text-center">
        <p className="font-serif text-6xl font-black text-[#FF4000]">404</p>
        <h1 className="mt-3 text-xl font-semibold text-stone-800">This page went off the map</h1>
        <p className="mx-auto mt-2 max-w-sm text-sm text-stone-500">
          The link may be stale, or the kitchen may no longer be listed. Try Discover — or head
          back home.
        </p>
        <div className="mt-5 flex flex-wrap justify-center gap-3">
          <Link
            to="/"
            className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark"
          >
            Back home
          </Link>
          <Link
            to="/discover"
            className="rounded-lg border border-stone-300 bg-white px-4 py-2 text-sm font-medium text-stone-700 hover:bg-stone-50"
          >
            Browse Discover
          </Link>
        </div>
      </div>
    </main>
  );
}
