/**
 * Dashboard (iteration 6): restaurant snapshot + the TODAY strip — date,
 * today's special-hours status (open/closed + times) and the note, read live
 * from special_hours via todaySpecialHoursFn (fetched with the browser's
 * local date so the strip matches the owner's calendar).
 */

import { DashboardBlocks } from "./dashboard-blocks";
import { useQuery } from "@tanstack/react-query";
import { Card, StatusBadge } from "@numo/ui";
import type { AuthSessionRestaurant, AuthSessionUser } from "@numo/api";
import { todaySpecialHoursFn } from "../../server/website.js";
import { describeError } from "./orders.js";
import { PlaceholderScreen } from "./placeholder.js";

function localToday(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function TodayStrip() {
  const date = localToday();
  const query = useQuery({
    queryKey: ["today-special", date],
    queryFn: async () => {
      const result = await todaySpecialHoursFn({ data: { date } });
      if (!result.ok) throw new Error(describeError(result.error));
      return result.data;
    },
    staleTime: 60_000,
    retry: false,
  });

  return (
    <Card className="dark:border-ink dark:bg-ink">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-semibold text-ink dark:text-wash-2">Today</h2>
          <p className="mt-0.5 text-sm text-ink-soft dark:text-ink-mute">{date}</p>
        </div>
        {query.isPending ? (
          <span className="text-sm text-ink-mute">Checking special hours…</span>
        ) : query.isError || !query.data ? (
          <span className="text-sm text-ink-mute">Special hours unavailable</span>
        ) : query.data.special ? (
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={query.data.special.status === "closed" ? "cancelled" : "active"} />
            <span className="text-sm font-medium text-ink-deep dark:text-line">
              Special hours:{" "}
              {query.data.special.status === "closed"
                ? "Closed"
                : `Open ${query.data.special.openTime ?? "—"} – ${query.data.special.closeTime ?? "—"}`}
            </span>
            {query.data.special.note ? (
              <span className="text-sm italic text-ink-soft dark:text-ink-mute">“{query.data.special.note}”</span>
            ) : null}
          </div>
        ) : (
          <span className="text-sm text-ink-soft dark:text-ink-mute">
            No special-hours override today — the regular week applies.
          </span>
        )}
      </div>
    </Card>
  );
}

export function DashboardScreen({
  user,
  restaurant,
}: {
  user?: AuthSessionUser;
  restaurant: AuthSessionRestaurant | null;
}) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-ink dark:text-wash-2">
        {restaurant ? restaurant.name : "Dashboard"}
      </h1>
      <p className="mt-1 text-sm text-ink-soft dark:text-ink-mute">
        {restaurant
          ? `Welcome back${user?.name ? `, ${user.name}` : ""} — here is where your restaurant's day starts.`
          : "Welcome back."}
      </p>
      {restaurant ? (
        <Card className="mt-6 dark:border-ink dark:bg-ink">
          <div className="flex flex-wrap items-center gap-3">
            <StatusBadge status={restaurant.status} />
            <span className="text-sm text-ink-soft-2 dark:text-line-strong">
              Role: {restaurant.role} · /{restaurant.slug}
            </span>
          </div>
        </Card>
      ) : null}
      <div className="mt-6 flex flex-col gap-4">
        <DashboardBlocks />
        <TodayStrip />
        <PlaceholderScreen
          title="Today"
          description="Live orders, payouts and service status will land here."
        />
      </div>
    </section>
  );
}
