import { useEffect, useState } from "react";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button, Card, Input, StatusBadge } from "@numo/ui";
import { RestaurantCard } from "../components/restaurant-card";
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

  // §36: debounced search — typing auto-runs discovery after a short pause;
  // Enter/submit still navigates immediately.
  useEffect(() => {
    const q = city.trim();
    if (q.length < 3) return undefined;
    const t = setTimeout(() => {
      void navigate({
        to: "/search/$city",
        params: { city: q },
        search: cuisine ? { cuisine } : {},
      });
    }, 400);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [city]);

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
    <main className="mx-auto max-w-5xl px-4 py-8">
      {/* CONDITIONAL TOP BLOCK: active order card OR order-again + discovery
          strip — never both (the server resolves exactly one). */}
      {data.activeOrder ? (
        <ActiveOrderCard order={data.activeOrder} />
      ) : (
        <section className="rounded-2xl bg-brand px-6 py-12 text-center text-white shadow">
          {data.lastCompletedOrder ? (
            <div className="mx-auto mb-8 max-w-2xl rounded-xl bg-white/10 p-4 text-left">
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
                    className="rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-brand-dark hover:brightness-95"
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

          <h1 className="text-3xl font-bold sm:text-4xl">Order from local kitchens near you</h1>
          <p className="mx-auto mt-3 max-w-xl text-sm text-white/80">
            Browse South Africa's food taxonomy, build a cart, and check out — fees and totals are
            computed server-side at checkout.
          </p>
          <div className="mx-auto mt-8 flex max-w-2xl flex-col gap-3 sm:flex-row">
            <Input
              aria-label="City"
              placeholder="City (e.g. Cape Town — leave empty to browse all)"
              value={city}
              onChange={(e) => setCity(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && search()}
              className="border-0 bg-white text-ink"
            />
            <select
              aria-label="Cuisine"
              value={cuisine}
              onChange={(e) => setCuisine(e.target.value)}
              className="w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-ink outline-none sm:w-52"
            >
              <option value="">Any cuisine</option>
              {data.cuisines.map((c) => (
                <option key={c.slug} value={c.name}>
                  {c.name}
                </option>
              ))}
            </select>
            <Button onClick={search} className="sm:w-32">
              Search
            </Button>
          </div>

          {/* Discovery strip: curated collections */}
          <div className="mx-auto mt-8 flex max-w-3xl flex-wrap justify-center gap-2">
            {data.collections.map((c) => (
              <Link
                key={c.id}
                to="/discover/$collection"
                params={{ collection: c.id }}
                className="rounded-full border border-white/25 bg-white/10 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-white/20"
              >
                {c.title}
              </Link>
            ))}
          </div>
          {!user && !data.lastCompletedOrder ? (
            <p className="mt-6 text-xs text-white/60">
              Sign in to track active orders and earn Numo Credits.
            </p>
          ) : null}
        </section>
      )}

      {/* Search + taxonomy grid */}
      <section className="mt-10">
        <h2 className="mb-4 text-xl font-semibold text-ink">What are you eating today?</h2>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
          {data.cuisines.map((c) => (
            <Link
              key={c.slug}
              to="/discover"
              search={{ cuisineSlug: c.slug }}
              className="group rounded-xl border border-line bg-white p-4 shadow-sm transition hover:border-brand hover:shadow"
            >
              <span className="block font-semibold text-ink group-hover:text-brand">{c.name}</span>
              <span className="mt-0.5 block text-xs text-ink-soft">{c.blurb}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Deals worth grabbing */}
      <section className="mt-10">
        <h2 className="mb-4 text-xl font-semibold text-ink">Deals worth grabbing</h2>
        {data.deals.length === 0 ? (
          <Card>
            <p className="text-sm text-ink-soft">No active deals right now — check back soon.</p>
          </Card>
        ) : (
          <div className="flex gap-3 overflow-x-auto pb-2">
            {data.deals.slice(0, 10).map((deal) => (
              <div
                key={`${deal.kind}-${deal.code}`}
                className="min-w-56 shrink-0 rounded-xl border border-brand/60 bg-white p-4 shadow-sm"
              >
                <span className="rounded-full bg-brand/30 px-2 py-0.5 text-[11px] font-bold uppercase tracking-wide text-brand-dark">
                  {deal.kind === "promotion" ? "Restaurant promo" : "Voucher"}
                </span>
                <p className="mt-2 font-semibold text-ink">{deal.label}</p>
                {deal.kind === "promotion" && deal.restaurantSlug ? (
                  <Link to="/restaurant/$slug" params={{ slug: deal.restaurantSlug }} className="text-sm text-brand hover:underline">
                    {deal.restaurantName}
                  </Link>
                ) : (
                  <p className="text-sm text-ink-soft">{deal.restaurantName}</p>
                )}
                <p className="mt-1 font-mono text-xs text-ink-soft">Code: {deal.code}</p>
                {deal.expiresAt ? (
                  <p className="text-[11px] text-ink-mute">Until {new Date(deal.expiresAt).toLocaleDateString()}</p>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Popular near you */}
      <section className="mt-10">
        <h2 className="mb-4 text-xl font-semibold text-ink">Popular near you</h2>
        {data.popular.length === 0 ? (
          <Card>
            <p className="text-sm text-ink-soft">
              No restaurants are live yet. Check back soon — or run the PocketBase seed script.
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.popular.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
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
    <section className="rounded-2xl border-2 border-brand bg-white px-6 py-6 shadow">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">Your active order</p>
          <h1 className="mt-0.5 text-2xl font-bold text-ink">
            {order.restaurantName}
            <span className="ml-2 font-mono text-base font-semibold text-brand">{order.orderReference}</span>
          </h1>
          <p className="mt-1 text-sm text-ink-soft">
            {isCollection ? "Collection" : "Delivery"}
            {order.etaMinutes > 0 ? ` · ready in about ${order.etaMinutes} min` : ""}
          </p>
        </div>
        <div className="flex flex-col items-end gap-2">
          <StatusBadge status={order.status} />
          <Link to="/order-status" className="text-sm font-medium text-brand hover:underline">
            Track order
          </Link>
        </div>
      </div>
      <StatusTimeline status={order.status} deliveryMode={order.deliveryMode} />
    </section>
  );
}
