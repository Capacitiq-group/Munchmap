/**
 * Settings: theme picker (light/dark/system, persisted to localStorage) and
 * the security activity panel from securityOverview.
 */

import { useQuery } from "@tanstack/react-query";
import { Button, Card, StatusBadge } from "@numo/ui";
import { securityOverviewFn } from "../../server/api.js";
import { authErrorMessage } from "../../lib/messages.js";
import { useTheme, type ThemeChoice } from "../../lib/use-theme.js";
import type { SecurityOverviewDto } from "../../lib/api-types.js";
import { PlaceholderScreen } from "./placeholder.js";

const THEME_OPTIONS: Array<{ value: ThemeChoice; label: string }> = [
  { value: "light", label: "Light" },
  { value: "dark", label: "Dark" },
  { value: "system", label: "System" },
];

const EVENT_LABELS: Record<string, string> = {
  sign_in: "Signed in",
  sign_out: "Signed out",
  mfa_challenge: "Two-factor challenge",
  mfa_enabled: "Authenticator enabled",
  mfa_replaced: "Authenticator replaced",
  mfa_failed: "Failed two-factor code",
  password_reset: "Password reset",
  failed_sign_in: "Failed sign-in",
};

function formatUtc(value: string): string {
  return `${value.slice(0, 10)} ${value.slice(11, 16)} UTC`;
}

function ThemePicker() {
  const { theme, setTheme } = useTheme();
  return (
    <Card className="dark:border-stone-800 dark:bg-stone-900">
      <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Appearance</h2>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Choose how the portal looks on this device.
      </p>
      <div className="mt-4 inline-flex rounded-lg border border-stone-300 p-1 dark:border-stone-700" role="group" aria-label="Theme">
        {THEME_OPTIONS.map((option) => (
          <button
            key={option.value}
            type="button"
            onClick={() => setTheme(option.value)}
            aria-pressed={theme === option.value}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${
              theme === option.value
                ? "bg-ink text-ink-contrast"
                : "text-stone-600 hover:bg-stone-100 dark:text-stone-300 dark:hover:bg-stone-800"
            }`}
          >
            {option.label}
          </button>
        ))}
      </div>
    </Card>
  );
}

function SecurityPanel({ initial }: { initial: SecurityOverviewDto | null }) {
  const query = useQuery({
    queryKey: ["security-overview"],
    queryFn: async (): Promise<SecurityOverviewDto> => {
      const res = await securityOverviewFn();
      if (!res.ok) throw new Error(authErrorMessage(res.error.code));
      return res.data;
    },
    initialData: initial ?? undefined,
    initialDataUpdatedAt: initial ? Date.now() - 10_000 : undefined,
    staleTime: 60_000,
    retry: false,
  });

  if (query.isPending) {
    return (
      <Card className="dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Security</h2>
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">Loading security overview…</p>
      </Card>
    );
  }

  if (query.isError || !query.data) {
    return (
      <Card className="dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Security</h2>
        <p className="mt-2 text-sm text-red-600 dark:text-red-300">
          {query.error instanceof Error ? query.error.message : "Could not load the security overview."}
        </p>
        <div className="mt-3">
          <Button variant="secondary" onClick={() => void query.refetch()}>Try again</Button>
        </div>
      </Card>
    );
  }

  const overview = query.data;

  return (
    <Card className="dark:border-stone-800 dark:bg-stone-900">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="text-sm font-semibold text-stone-900 dark:text-stone-100">Security</h2>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
            {overview.user.name || overview.user.email} · {overview.user.email}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <StatusBadge status={overview.mfaEnabled ? "active" : "pending"} />
          <span className="text-sm text-stone-600 dark:text-stone-300">
            {overview.mfaEnabled ? "Authenticator active" : "No authenticator enrolled"}
          </span>
        </div>
      </div>

      {overview.membership ? (
        <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">
          Restaurant: <span className="font-medium">{overview.membership.restaurant.name}</span> (
          {overview.membership.restaurant.role})
        </p>
      ) : (
        <p className="mt-3 text-sm text-stone-600 dark:text-stone-300">No restaurant linked to this account yet.</p>
      )}

      <h3 className="mt-6 text-xs font-semibold uppercase tracking-wide text-stone-500 dark:text-stone-400">
        Recent activity
      </h3>
      {overview.activity.length === 0 ? (
        <p className="mt-2 text-sm text-stone-500 dark:text-stone-400">No security activity recorded yet.</p>
      ) : (
        <ul className="mt-2 divide-y divide-stone-100 dark:divide-stone-800">
          {overview.activity.map((entry) => (
            <li key={entry.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2 text-sm">
              <span className="font-medium text-stone-800 dark:text-stone-200">
                {EVENT_LABELS[entry.event] ?? entry.event}
              </span>
              {entry.unfamiliar ? <StatusBadge status="suspended" /> : null}
              <span className="text-stone-500 dark:text-stone-400">
                {entry.deviceSummary || "Unknown device"} · {entry.approximateLocation || "Location not known"} ·{" "}
                {entry.createdAt ? formatUtc(entry.createdAt) : "—"}
              </span>
            </li>
          ))}
        </ul>
      )}
      {overview.mfaConfirmedAt ? (
        <p className="mt-4 text-xs text-stone-500 dark:text-stone-400">
          Authenticator confirmed {formatUtc(overview.mfaConfirmedAt)}.
        </p>
      ) : null}
    </Card>
  );
}

export function SettingsScreen({ initialSecurity }: { initialSecurity: SecurityOverviewDto | null }) {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Settings</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        Appearance and account security.
      </p>
      <div className="mt-6 flex flex-col gap-6">
        <ThemePicker />
        <SecurityPanel initial={initialSecurity} />
        <PlaceholderScreen
          title="More settings"
          description="Profile details, password change and member management."
        />
      </div>
    </section>
  );
}
