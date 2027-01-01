import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button, Card, Input, StatusBadge } from "@numo/ui";
import { PhotoCard } from "../components/photo-card";
import { homeDataFn, type HomeData, type HomeActiveOrder } from "../server/home-data";
import { StatusTimeline } from "../components/status-timeline";
import { useCustomerAuth, currentCustomerToken } from "../lib/auth";

export function HomePage({ data: ssrData }: { data: HomeData }) {
  const navigate = useNavigate();
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");
  const [data, setData] = useState<HomeData>(ssrData);
  const { user } = useCustomerAuth();

  function search() {
    const target = city.trim() ? city.trim() : "all";
    void navigate({
      to: "/search/$city",
      params: { city: target },
      search: cuisine ? { cuisine } : {},
    });
  }

  // The SSR loader renders the guest view (auth lives in localStorage), so
  // once signed in re-fetch the dashboard WITH the token to swap in the
  // active-order / order-again top block.
  useEffect(() => {
    const token = currentCustomerToken();
    if (!token || data.activeOrder || data.lastCompletedOrder) return;
    let cancelled = false;
    homeDataFn({ data: { token } })
      .then((fresh) => {
        if (!cancelled && (fresh.activeOrder || fresh.lastCompletedOrder)) setData(fresh);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [user?.id]);

  return (
    <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6 sm:py-10 lg:px-8">
      {/* CONDITIONAL TOP BLOCK: active order card OR order-again + discovery
          strip — never both (the server resolves exactly one). */}
      {data.activeOrder ? (
        <ActiveOrderCard order={data.activeOrder} />
      ) : (
        <section className="rounded-3xl bg-brand-dark px-5 py-10 text-white sm:px-10 sm:py-14 lg:px-16 lg:py-20">
          {data.lastCompletedOrder ? (
            <div className="mb-10 max-w-2xl rounded-2xl bg-white/10 p-5">
              <p className="text-xs font-semibold uppercase tracking-wide text-white/70">Order again</p>
              <div className="mt-1 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-lg font-bold">{data.lastCompletedOrder.restaurantName}</p>
                  <p className="text-xs text-white/70">Your last order · {data.lastCompletedOrder.orderReference}</p>
                </div>
                <div className="flex gap-2">
                  <Link
                    to="/restaurant/$slug"
                    params={{ slug: data.lastCompletedOrder.restaurantSlug }}
                    className="rounded-lg bg-ink px-4 py-2 text-sm font-semibold text-ink-contrast hover:opacity-90"
                  >
                    Order again
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      void navigate({ to: "/order-status" });
                    }}
                    className="rounded-lg border border-white/30 px-4 py-2 text-sm font-medium text-white hover:bg-white/10"
                  >
                    View receipt
                  </button>
                </div>
              </div>
            </div>
          ) : null}

          <h1 className="max-w-3xl text-[clamp(2.75rem,8vw,5.5rem)] leading-[0.95]">Order from local kitchens near you</h1>
          <p className="mt-4 max-w-md text-base leading-relaxed text-white/80">
            Find food you love from South African kitchens. You’ll see every fee before you pay.
          </p>
          <div className="mt-8 flex max-w-3xl flex-col gap-2 rounded-2xl bg-white p-2 md:flex-row">
            <Input
              aria-label="City"
              placeholder="City, e.g. Cape Town"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && search()}
              className="border-transparent md:flex-1"
            />
            <select
              aria-label="Cuisine"
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              className="min-h-12 w-full rounded-xl bg-stone-100 px-4 text-base text-stone-800 md:w-52 md:text-sm"
            >
              <option value="">Any cuisine</option>
              {data.cuisines.map((c) => (
                <option key={c.slug} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button onClick={search} className="min-h-12 md:w-36">
              Search
            </Button>
          </div>

          {/* Discovery strip: curated collections */}
          <div className="mt-8 flex flex-wrap gap-2">
            {data.collections.map((c) => (
              <Link
                key={c.id}
                to="/discover/$collection"
                params={{ collection: c.id }}
                className="rounded-full border border-white/25 bg-white/10 px-4 py-2.5 text-sm font-medium text-white hover:bg-white/20"
              >
                {c.title}
              </Link>
            ))}
          </div>
          {!user && !data.lastCompletedOrder ? (
            <p className="mt-6 text-sm text-white/70">
              Sign in to track active orders and earn Numo Credits.
            </p>
          ) : null}
        </section>
      )}

      {/* Search + taxonomy grid */}
      <section className="mt-16 sm:mt-24">
        <h2 className="mb-6 text-3xl text-stone-800 sm:text-4xl">What are you eating today?</h2>
        <div className="grid grid-cols-1 gap-x-8 min-[360px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
          {data.cuisines.map((c) => (
            <Link
              key={c.slug}
              to="/discover"
              search={{ cuisineSlug: c.slug }}
              className="group border-t border-stone-300 py-5 transition-colors hover:border-ink"
            >
              <span className="block font-display text-2xl tracking-wide text-stone-800">{c.name}</span>
              <span className="mt-1 block text-sm leading-relaxed text-stone-500">{c.blurb}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Deals worth grabbing */}
      <section className="mt-16 sm:mt-24">
        <h2 className="mb-6 text-3xl text-stone-800 sm:text-4xl">Deals worth grabbing</h2>
        {data.deals.length === 0 ? (
          <Card>
            <p className="text-sm text-stone-500">No active deals right now — check back soon.</p>
          </Card>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {data.deals.slice(0, 10).map((deal) => (
              <div
                key={`${deal.kind}-${deal.code}`}
                className="min-w-56 shrink-0 rounded-xl border border-ink/60 bg-white p-4 shadow-sm"
              >
                <span className="rounded-full bg-ink/30 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-[#0A1045]">
                  {deal.kind === "promotion" ? "Restaurant promo" : "Voucher"}
                </span>
                <p className="mt-2 font-semibold text-stone-800">{deal.label}</p>
                {deal.kind === "promotion" && deal.restaurantSlug ? (
                  <Link to="/restaurant/$slug" params={{ slug: deal.restaurantSlug }} className="text-sm text-ink hover:underline">
                    {deal.restaurantName}
                  </Link>
                ) : (
                  <p className="text-sm text-stone-500">{deal.restaurantName}</p>
                )}
                <p className="mt-1 font-mono text-xs text-stone-500">Code: {deal.code}</p>
                {deal.expiresAt ? (
                  <p className="text-[11px] text-stone-400">Until {new Date(deal.expiresAt).toLocaleDateString()}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Popular near you */}
      <section className="mt-16 sm:mt-24">
        <h2 className="mb-6 text-3xl text-stone-800 sm:text-4xl">Popular near you</h2>
        {data.popular.length === 0 ? (
          <Card>
            <p className="text-sm text-stone-500">
              No restaurants are live yet. Check back soon.
            </p>
          </Card>
        ) : (
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {data.popular.map((r) => (
              <PhotoCard key={r.id} restaurant={r} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}

/** Status + ETA card for an in-flight order (takes the top slot). */
function ActiveOrderCard({ order }: { order: HomeActiveOrder }) {
  const isCollection = order.deliveryMode === "collection";
  return (
    <section className="rounded-2xl border-2 border-ink bg-white px-6 py-6 shadow">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-stone-400">Your active order</p>
          <h1 className="mt-0.5 text-2xl font-bold text-stone-800">
            {order.restaurantName}
            <span className="ml-2 font-mono text-base font-semibold text-ink">{order.orderReference}</span>
          </h1>
          <p className="mt-1 text-sm text-stone-500">
            {isCollection ? "Collection" : "Delivery"}
            {order.etaMinutes > 0 ? ` · ready in about ${order.etaMinutes} min` : ""}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusBadge status={order.status} />
          <Link to="/order-status" className="text-sm font-medium text-ink hover:underline">
            Track order
          </Link>
        </div>
      </div>
      <StatusTimeline status={order.status} deliveryMode={order.deliveryMode} />
    </section>
  );
}
