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
      <main className="mx-auto max-w-2xl px-4 py-10">
        <div className="rounded-2xl bg-brand-soft p-6 text-center">
          <h1 className="text-xl font-semibold text-brand">Collection not found</h1>
          <p className="mt-1 text-sm text-ink-soft-2">That curated collection does not exist.</p>
          <Link to="/discover" className="mt-3 inline-block text-sm font-medium text-brand hover:underline">
            Back to Discover
          </Link>
        </div>
      </main>
    );
  }
  return (
    <main className="mx-auto max-w-5xl px-4 py-8">
      <header className="rounded-2xl bg-gradient-to-br from-brand-dark to-navy-mid px-6 py-10 text-white">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand">Curated collection</p>
        <h1 className="mt-1 text-3xl font-bold">{data.definition.title}</h1>
        <p className="mt-2 max-w-2xl text-sm text-white/80">{data.definition.description}</p>
      </header>

      <section className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {data.restaurants.map((r) => (
          <PhotoCard key={r.id} restaurant={r} collectionPath={publicMode ? "public" : "customer"} />
        ))}
      </section>
      {data.restaurants.length === 0 ? (
        <div className="mt-6 rounded-2xl border border-dashed border-line-strong p-10 text-center">
          <p className="font-medium text-ink-deep">Nothing here yet</p>
          <p className="mt-1 text-sm text-ink-soft">
            No kitchens match this collection right now — we add restaurants as they go live.
          </p>
        </div>
      ) : null}
    </main>
  );
}
