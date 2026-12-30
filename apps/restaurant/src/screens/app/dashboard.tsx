/** Dashboard placeholder with a live restaurant status snapshot. */

import { Card, StatusBadge } from "@munchmap/ui";
import type { AuthSessionRestaurant, AuthSessionUser } from "@munchmap/api";
import { PlaceholderScreen } from "./placeholder.js";

export function DashboardScreen({
  user,
  restaurant,
}: {
  user?: AuthSessionUser;
  restaurant: AuthSessionRestaurant | null;
}) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">
        {restaurant ? restaurant.name : "Dashboard"}
      </h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        {restaurant
          ? `Welcome back${user?.name ? `, ${user.name}` : ""} — here is where your restaurant's day starts.`
          : "Welcome back."}
      </p>
      {restaurant ? (
        <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={restaurant.status} />
            <span className="text-sm text-stone-600 dark:text-stone-300">
              Role: {restaurant.role} · /{restaurant.slug}
            </span>
          </div>
        </Card>
      ) : null}
      <div className="mt-6">
        <PlaceholderScreen
          title="Today"
          description="Live orders, payouts and service status will land here."
        />
      </div>
    </section>
  );
}
