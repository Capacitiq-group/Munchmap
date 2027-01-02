/**
 * /food/{cuisine}/{area} SSR page (iteration 3 §11). With real supply:
 * photo grid + intro copy. Without: honest noindex empty state.
 */
import { Link } from "@tanstack/react-router";
import { PhotoCard } from "../components/photo-card";
import type { FoodPageData } from "../server/food-page";

export function FoodPage({ data }: { data: FoodPageData }) {
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      {data.hasSupply ? (
        <>
          <header className="rounded-2xl bg-gradient-to-br from-brand-dark to-navy-mid px-6 py-10 text-white">
            <p className="text-xs font-semibold uppercase tracking-widest text-brand">
              {data.cuisineName} in {data.area}
            </p>
            <h1 className="mt-1 text-3xl font-bold">
              {data.cuisineName} delivery & collection in {data.area}
            </h1>
            <p className="mt-2 max-w-2xl text-sm text-white/80">
              {data.restaurants.length} live {data.restaurants.length === 1 ? "kitchen" : "kitchens"} serving{" "}
              {data.cuisineName.toLowerCase()} in {data.area} — order with server-computed fees and
              Munch Credits support.
            </p>
          </header>
          <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.restaurants.map((r) => (
              <PhotoCard key={r.id} restaurant={r} collectionPath="public" />
            ))}
          </section>
        </>
      ) : (
        <div className="rounded-2xl border border-dashed border-line-strong p-10 text-center">
          <h1 className="text-xl font-semibold text-ink">
            {data.cuisineName} in {data.area}
          </h1>
          <p className="mt-2 text-sm text-ink-soft">
            {data.validArea
              ? "Nothing here yet — no live kitchens for this cuisine in this area."
              : "Nothing here yet — that combination isn't on the map."}
          </p>
          <Link to="/discover" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
            Browse Discover
          </Link>
        </div>
      )}
    </main>
  );
}
