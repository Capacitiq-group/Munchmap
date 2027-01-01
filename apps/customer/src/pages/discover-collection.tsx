/**
 * Curated collection page (iteration 3 §3 + §11): shared by the client
 * /discover/$collection route and the public SSR route. Honest empty state
 * when a collection has no supply.
 */
import { Link } from "@tanstack/react-router";
import { PhotoCard } from "../components/photo-card";
import type { CollectionPageData } from "../server/collections-fn";

export function DiscoverCollectionPage({
  data,
  publicMode = false,
}: {
  data: CollectionPageData;
  publicMode?: boolean;
}) {
  if (!data.found) {
    return (
      <main className="page page-narrow">
        <div className="rounded-2xl bg-brand-soft p-6 text-center">
          <h1 className="page-title text-ink">Collection not found</h1>
          <p className="mt-1 text-sm text-stone-600">That curated collection does not exist.</p>
          <Link to="/discover" className="mt-3 inline-block text-sm font-medium text-ink hover:underline">
            Back to Discover
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="page">
      <header className="rounded-3xl bg-brand-dark px-6 py-12 text-white sm:px-10 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-widest text-ink">Curated collection</p>
        <h1 className="page-title">{data.definition.title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-white/80">{data.definition.description}</p>
      </header>

      <section className="mt-6 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
        {data.restaurants.map((r) => (
          <PhotoCard key={r.id} restaurant={r} collectionPath={publicMode ? "public" : "customer"} />
        ))}
      </section>
      {data.restaurants.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-stone-300 p-10 text-center">
          <p className="font-medium text-stone-700">Nothing here yet</p>
          <p className="mt-1 text-sm text-stone-500">
            No kitchens match this collection right now — we add restaurants as they go live.
          </p>
        </div>
      ) : null}
    </main>
  );
}
