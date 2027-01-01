/**
 * Landing page: hero + value props + how-it-works + featured restaurants
 * strip + the trust line. Featured restaurants come from the same public
 * projection pattern as the customer app (superuser fetch server-side).
 */
import { Link } from "@tanstack/react-router";
import { customerAppUrl } from "../lib/site";
import type { FeaturedData } from "../server/restaurants";

const VALUE_PROPS = [
  {
    title: "0% commission",
    body: "Restaurants keep 100% of their food revenue. NUMO charges a monthly subscription — never a cut of the food.",
  },
  {
    title: "In-store prices",
    body: "Menu prices are the same prices you see in the store. No inflated menu to cover a commission.",
  },
  {
    title: "No service fees on individual orders",
    body: "No per-order service fee added to your basket. Small orders carry a small R6 fee; group orders split a tiny coordination fee.",
  },
  {
    title: "Collection-first",
    body: "Built around collection and local delivery — the way neighbourhood kitchens actually work.",
  },
  {
    title: "Busy Mode honesty",
    body: "When a kitchen is slammed, Busy Mode extends the ETA honestly instead of letting you wait blind.",
  },
] as const;

const HOW_IT_WORKS = [
  {
    customer: [
      "Browse local kitchens by cuisine and area.",
      "Order for collection or delivery — prices match the store.",
      "Track the order and collect with a code, or meet the courier.",
    ],
    restaurant: [
      "Apply on NUMO — one subscription, no commission.",
      "Manage your menu, hours and areas from the portal.",
      "Take orders on the live queue, kitchen display or counter.",
    ],
  },
];

export function LandingPage({ featured }: { featured: FeaturedData }) {
  return (
    <main>
      {/* ---------------------------------------------------------- hero */}
      <section className="bg-cream">
        <div className="mx-auto max-w-6xl px-4 py-16 text-center sm:py-24">
          <p className="text-sm font-semibold uppercase tracking-widest text-[#FF4000]">
            NUMO — South African food platform
          </p>
          <h1 className="mx-auto mt-3 max-w-3xl font-display text-4xl font-bold text-[#FF4000] sm:text-6xl">
            Local food, fair to restaurants.
          </h1>
          <p className="mx-auto mt-4 max-w-2xl text-lg text-stone-600">
            Order from independent local kitchens at in-store prices. Restaurants keep 100% of
            their food revenue — we charge a subscription, not commission.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <a
              href={customerAppUrl()}
              className="rounded-lg bg-brand px-6 py-3 text-sm font-medium text-white hover:bg-brand-dark"
            >
              Order from local restaurants
            </a>
            <Link
              to="/for-restaurants"
              className="rounded-lg border border-[#FF4000] bg-transparent px-6 py-3 text-sm font-medium text-[#FF4000] hover:bg-brand-soft"
            >
              List your restaurant
            </Link>
          </div>
        </div>
      </section>

      {/* ---------------------------------------------------- value props */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-display text-3xl font-bold text-[#FF4000]">Fair by design</h2>
        <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {VALUE_PROPS.map((p) => (
            <div key={p.title} className="rounded-xl border border-stone-200 bg-white p-5">
              <h3 className="font-semibold text-[#FF4000]">{p.title}</h3>
              <p className="mt-2 text-sm text-stone-600">{p.body}</p>
            </div>
          ))}
        </div>
        <p className="mt-6 rounded-xl bg-brand px-6 py-5 text-center text-sm font-medium text-white">
          Restaurants keep 100% of food revenue. We charge a subscription, not commission.
        </p>
      </section>

      {/* -------------------------------------------------- how it works */}
      <section className="bg-white py-14">
        <div className="mx-auto max-w-6xl px-4">
          <h2 className="font-display text-3xl font-bold text-[#FF4000]">How it works</h2>
          <div className="mt-6 grid gap-8 md:grid-cols-2">
            <div>
              <h3 className="text-lg font-semibold text-stone-800">For customers</h3>
              <ol className="mt-3 space-y-2 text-sm text-stone-600">
                {HOW_IT_WORKS[0]!.customer.map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-[#FF4000] tabular">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <Link to="/how-it-works" className="mt-3 inline-block text-sm font-medium text-[#FF4000] hover:underline">
                The full journey →
              </Link>
            </div>
            <div>
              <h3 className="text-lg font-semibold text-stone-800">For restaurants</h3>
              <ol className="mt-3 space-y-2 text-sm text-stone-600">
                {HOW_IT_WORKS[0]!.restaurant.map((step, i) => (
                  <li key={i} className="flex gap-3">
                    <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-brand-soft text-xs font-bold text-[#FF4000] tabular">
                      {i + 1}
                    </span>
                    {step}
                  </li>
                ))}
              </ol>
              <Link to="/for-restaurants" className="mt-3 inline-block text-sm font-medium text-[#FF4000] hover:underline">
                Apply to list →
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* --------------------------------------------- featured strip */}
      <section className="mx-auto max-w-6xl px-4 py-14">
        <h2 className="font-display text-3xl font-bold text-[#FF4000]">Kitchens on NUMO</h2>
        {featured.found && featured.restaurants.length > 0 ? (
          <div className="mt-6 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {featured.restaurants.map((r) => (
              <a
                key={r.slug}
                href={`${customerAppUrl()}/restaurants/${encodeURIComponent(r.slug)}`}
                className="flex items-center gap-4 rounded-xl border border-stone-200 bg-white p-4 hover:shadow-md"
              >
                {r.logoUrl ? (
                  <img src={r.logoUrl} alt={r.name} className="h-14 w-14 rounded-lg object-cover" loading="lazy" />
                ) : (
                  <span className="flex h-14 w-14 items-center justify-center rounded-lg bg-brand-soft font-display text-xl font-bold text-[#FF4000]">
                    {r.name.slice(0, 1).toUpperCase()}
                  </span>
                )}
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-stone-800">{r.name}</span>
                  <span className="block truncate text-xs text-stone-500">
                    {r.cuisines.length > 0 ? r.cuisines.join(" · ") : r.city || "Local kitchen"}
                  </span>
                  {r.reviewCount > 0 ? (
                    <span className="block text-xs text-stone-400 tabular">
                      {r.averageRating.toFixed(1)} ({r.reviewCount})
                    </span>
                  ) : null}
                </span>
              </a>
            ))}
          </div>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed border-stone-300 bg-white px-6 py-10 text-center text-sm text-stone-600">
            Founding restaurants coming soon —{" "}
            <Link to="/for-restaurants" className="font-medium text-[#FF4000] hover:underline">
              apply to be one
            </Link>
            .
          </p>
        )}
      </section>
    </main>
  );
}
