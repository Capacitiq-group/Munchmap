import { useState } from "react";
import { useNavigate } from "@tanstack/react-router";
import { Button, Card, Input } from "@munchmap/ui";
import type { CuisineChip } from "../lib/browse";
import { RestaurantCard } from "../components/restaurant-card";
import type { PublicRestaurantDto } from "@munchmap/types";

export interface HomeLoaderData {
  cuisines: CuisineChip[];
  featured: PublicRestaurantDto[];
}

export function HomePage({ data }: { data: HomeLoaderData }) {
  const navigate = useNavigate();
  const [city, setCity] = useState("");
  const [cuisine, setCuisine] = useState("");

  function search() {
    const target = city.trim() ? city.trim() : "all";
    void navigate({
      to: "/search/$city",
      params: { city: target },
      search: cuisine ? { cuisine } : {},
    });
  }

  return (
    <main className="mx-auto max-w-5xl px-4 py-10">
      <section className="rounded-2xl bg-brand px-6 py-12 text-center text-white shadow">
        <h1 className="text-3xl font-bold sm:text-4xl">Order from local kitchens near you</h1>
        <p className="mx-auto mt-3 max-w-xl text-sm text-white/80">
          Browse restaurants by city and cuisine, build a cart, and check out — fees and totals are
          computed server-side at checkout.
        </p>
        <div className="mx-auto mt-8 flex max-w-2xl flex-col gap-3 sm:flex-row">
          <Input
            aria-label="City"
            placeholder="City (e.g. Cape Town — leave empty to browse all)"
            value={city}
            onChange={(e) => setCity(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search()}
            className="border-0 bg-white text-stone-800"
          />
          <select
            aria-label="Cuisine"
            value={cuisine}
            onChange={(e) => setCuisine(e.target.value)}
            className="w-full rounded-lg border-0 bg-white px-3 py-2 text-sm text-stone-800 outline-none sm:w-52"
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
      </section>

      <section className="mt-10">
        <h2 className="mb-4 text-xl font-semibold text-stone-800">Top rated right now</h2>
        {data.featured.length === 0 ? (
          <Card>
            <p className="text-sm text-stone-500">
              No restaurants are live yet. Check back soon — or run the PocketBase seed script.
            </p>
          </Card>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {data.featured.map((r) => (
              <RestaurantCard key={r.id} restaurant={r} />
            ))}
          </div>
        )}
      </section>
    </main>
  );
}
