/**
 * Editorial photo card for the discover grid (iteration 3 §2): large
 * photography (cover_image with a brand-gradient fallback), lime-green
 * accent, and a heart favourite stored in localStorage.
 */
import { Link } from "@tanstack/react-router";
import { useState } from "react";
import type { PublicRestaurantDto } from "@numo/types";
import { formatZar } from "@numo/ui";
import { toggleRestaurantFavourite } from "../lib/favourites";

export function PhotoCard({
  restaurant,
  collectionPath,
}: {
  restaurant: PublicRestaurantDto;
  /** Where the card links (e.g. /restaurants/{slug} for public SSR grids). */
  collectionPath?: "customer" | "public";
}) {
  const [favourited, setFavourited] = useState<boolean>(() =>
    typeof window === "undefined"
      ? false
      : loadFavState(restaurant.id),
  );

  function heart() {
    const nowFav = toggleRestaurantFavourite(window.localStorage, {
      kind: "restaurant",
      id: restaurant.id,
      slug: restaurant.slug,
      name: restaurant.name,
      city: restaurant.city,
    });
    setFavourited(nowFav);
  }

  const href =
    collectionPath === "public"
      ? `/restaurants/${restaurant.slug}`
      : `/restaurant/${restaurant.slug}`;

  return (
    <article className="group relative overflow-hidden rounded-2xl border border-stone-200 bg-white shadow-sm">
      <div className="relative aspect-[4/3] w-full bg-gradient-to-br from-[#0A1045] via-[#1B2470] to-[#0A1045]/60">
        {restaurant.coverImageUrl ? (
          <img
            src={restaurant.coverImageUrl}
            alt={`${restaurant.name} — ${restaurant.city || "South Africa"}`}
            className="h-full w-full object-cover"
            loading="lazy"
          />
        ) : null}
        <button
          type="button"
          onClick={heart}
          aria-pressed={favourited}
          aria-label={favourited ? `Remove ${restaurant.name} from favourites` : `Save ${restaurant.name} to favourites`}
          className="absolute right-3 top-3 flex h-11 w-11 items-center justify-center rounded-full bg-black/35 text-lg leading-none text-white backdrop-blur transition hover:bg-black/50"
        >
          <span aria-hidden={true}>{favourited ? "♥" : "♡"}</span>
        </button>
        {!restaurant.isOpen ? (
          <span className="absolute left-3 top-3 rounded-full bg-black/45 px-2.5 py-1 text-xs font-medium text-white">
            Busy right now
          </span>
        ) : null}
        {restaurant.collectionEnabled && restaurant.deliveryEnabled ? (
          <span className="absolute bottom-3 left-3 rounded-full bg-ink px-2.5 py-1 text-xs font-semibold text-ink-contrast">
            Delivery + Collection
          </span>
        ) : null}
      </div>
      <div className="flex flex-col gap-2 p-5">
        <div className="flex items-baseline justify-between gap-2">
          <Link to={href} className="text-lg font-semibold text-[#0A1045] hover:underline">
            {restaurant.name}
          </Link>
          <span className="shrink-0 text-sm font-medium text-amber-600">
            ★ {restaurant.averageRating.toFixed(1)}
          </span>
        </div>
        <p className="text-sm text-stone-500">
          {restaurant.cuisines.slice(0, 3).join(" · ") || "Restaurant"}
          {restaurant.city ? ` — ${restaurant.city}` : ""}
        </p>
        <p className="text-sm text-stone-500">
          {restaurant.estimatedPreparationMinutes} min prep
          {restaurant.deliveryEnabled ? ` · delivery ${formatZar(restaurant.deliveryPriceCents)}` : ""}
          {restaurant.collectionEnabled ? " · collection" : ""}
        </p>
      </div>
    </article>
  );
}

function loadFavState(restaurantId: string): boolean {
  try {
    const raw = window.localStorage.getItem("numo-favourites");
    if (!raw) return false;
    const parsed: unknown = JSON.parse(raw);
    return (
      Array.isArray(parsed) &&
      parsed.some((e) => e && typeof e === "object" && (e as { kind?: string; id?: string }).kind === "restaurant" && (e as { id?: string }).id === restaurantId)
    );
  } catch {
    return false;
  }
}
