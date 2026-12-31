/**
 * Favourites (iteration 3 §9): saved restaurants + meals from localStorage,
 * with remove/unfavourite.
 */
import { useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Card, Money, formatZar } from "@munchmap/ui";
import {
  loadFavourites,
  removeFavourite,
  type FavouritesList,
} from "../lib/favourites";

export function FavouritesPage() {
  const [favs, setFavs] = useState<FavouritesList>({ restaurants: [], meals: [] });
  const [ready, setReady] = useState(false);

  useEffect(() => {
    setFavs(loadFavourites(window.localStorage));
    setReady(true);
  }, []);

  function unfavourite(kind: "restaurant" | "meal", id: string) {
    removeFavourite(window.localStorage, kind, id);
    setFavs(loadFavourites(window.localStorage));
  }

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold text-stone-800">Favourites</h1>
      <p className="mt-1 text-sm text-stone-500">
        Saved to this browser (localStorage) — no account sync at launch, gone when you clear
        site data.
      </p>

      <h2 className="mt-8 text-lg font-semibold text-stone-700">Restaurants</h2>
      <div className="mt-2 flex flex-col gap-2">
        {!ready || favs.restaurants.length === 0 ? (
          <Card>
            <p className="text-sm text-stone-500">No saved restaurants yet — tap the heart on Discover.</p>
          </Card>
        ) : (
          favs.restaurants.map((r) => (
            <Card key={r.id} className="flex items-center justify-between py-3">
              <div>
                <Link to="/restaurant/$slug" params={{ slug: r.slug }} className="font-medium text-brand hover:underline">
                  {r.name}
                </Link>
                {r.city ? <p className="text-xs text-stone-500">{r.city}</p> : null}
              </div>
              <button
                type="button"
                onClick={() => unfavourite("restaurant", r.id)}
                className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50"
              >
                Remove
              </button>
            </Card>
          ))
        )}
      </div>

      <h2 className="mt-8 text-lg font-semibold text-stone-700">Meals</h2>
      <div className="mt-2 flex flex-col gap-2">
        {favs.meals.length === 0 ? (
          <Card>
            <p className="text-sm text-stone-500">No saved meals yet — save dishes from a restaurant's menu.</p>
          </Card>
        ) : (
          favs.meals.map((m) => (
            <Card key={m.id} className="flex items-center justify-between py-3">
              <div>
                <Link to="/restaurant/$slug" params={{ slug: m.restaurantSlug }} className="font-medium text-stone-800 hover:text-brand">
                  {m.name}
                </Link>
                <p className="text-xs text-stone-500">{m.restaurantName}</p>
              </div>
              <div className="flex items-center gap-3">
                <span className="text-sm text-stone-700">{formatZar(m.priceCents)}</span>
                <button
                  type="button"
                  onClick={() => unfavourite("meal", m.id)}
                  className="rounded-lg border border-stone-300 px-3 py-1.5 text-sm text-stone-600 hover:bg-stone-50"
                >
                  Remove
                </button>
              </div>
            </Card>
          ))
        )}
      </div>
    </main>
  );
}
