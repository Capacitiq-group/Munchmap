import { Link } from "@tanstack/react-router";
import { Card, Money } from "@munchmap/ui";
import type { PublicRestaurantDto } from "@munchmap/types";

export function RestaurantCard({ restaurant }: { restaurant: PublicRestaurantDto }) {
  return (
    <Card className="flex flex-col gap-2">
      <div className="flex items-start justify-between gap-2">
        <Link
          to="/restaurant/$slug"
          params={{ slug: restaurant.slug }}
          className="text-lg font-semibold text-brand hover:underline"
        >
          {restaurant.name}
        </Link>
        <span
          className={`inline-flex shrink-0 rounded-full px-2 py-0.5 text-xs font-medium ${
            restaurant.isOpen ? "bg-green-100 text-green-800" : "bg-stone-100 text-stone-600"
          }`}
        >
          {restaurant.isOpen ? "Open" : "Busy"}
        </span>
      </div>
      <p className="text-sm text-stone-500">
        {restaurant.cuisines.length > 0 ? restaurant.cuisines.join(" · ") : "Restaurant"}
        {restaurant.city ? ` — ${restaurant.city}` : ""}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-stone-700">
        <span className="font-medium text-amber-600">
          ★ {restaurant.averageRating.toFixed(1)}
          {restaurant.reviewCount > 0 ? <span className="text-stone-400"> ({restaurant.reviewCount})</span> : null}
        </span>
        <span>
          Delivery <Money cents={restaurant.deliveryPriceCents} />
        </span>
        <span>{restaurant.estimatedPreparationMinutes} min prep</span>
      </div>
    </Card>
  );
}
