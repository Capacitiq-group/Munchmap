/** Restaurant setup wizard placeholder (also the landing page for accounts without a restaurant). */

import { StatusBadge } from "@munchmap/ui";
import type { AuthSessionRestaurant } from "@munchmap/api";
import { PlaceholderScreen } from "./placeholder.js";

export function OnboardingScreen({ restaurant }: { restaurant: AuthSessionRestaurant | null }) {
  if (!restaurant) {
    return (
      <section>
        <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Set up restaurant</h1>
        <p className="mt-2 max-w-prose text-sm text-stone-600 dark:text-stone-300">
          Your account isn't linked to a restaurant yet. Accounts created through registration get a
          draft restaurant automatically — if you're seeing this, ask the restaurant owner to add you
          as a member, or register a new restaurant account.
        </p>
        <div className="mt-6">
          <PlaceholderScreen
            title="Setup wizard"
            description="Trader details, documents, payout account and plan selection."
          />
        </div>
      </section>
    );
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Set up {restaurant.name}</h1>
      <div className="mt-3 flex items-center gap-3">
        <StatusBadge status={restaurant.status} />
        <span className="text-sm text-stone-600 dark:text-stone-300">/{restaurant.slug}</span>
      </div>
      <div className="mt-6">
        <PlaceholderScreen
          title="Setup wizard"
          description="Trader details, documents, payout account and plan selection."
        />
      </div>
    </section>
  );
}
