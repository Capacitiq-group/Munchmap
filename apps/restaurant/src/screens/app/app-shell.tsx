import { BRAND } from "@numo/ui";
/**
 * Protected /app chrome: sidebar navigation + top bar with sign-out. The
 * layout route guards the session before this renders.
 */

import { Link, useNavigate } from "@tanstack/react-router";
import { useState } from "react";
import { Button } from "@numo/ui";
import { signOutFn } from "../../server/api.js";
import { PushOptInButton } from "../../components/pwa-boot.js";
import { pushCleanupOnSignOut } from "../../lib/pwa.js";
import type { AuthSessionUser } from "@numo/api";

export interface AppShellRestaurant {
  name: string;
  status: string;
  slug: string;
  role: string;
}

const NAV_ITEMS = [
  { to: "/app/dashboard", label: "Dashboard" },
  { to: "/app/onboarding", label: "Set up restaurant" },
  { to: "/app/orders", label: "Orders" },
  { to: "/app/counter", label: "Counter" },
  { to: "/app/waiter", label: "Waiter" },
  { to: "/app/tables", label: "Tables" },
  { to: "/app/kds", label: "Kitchen" },
  { to: "/app/menu", label: "Menu" },
  { to: "/app/website", label: "Website" },
  { to: "/app/promotions", label: "Promotions" },
  { to: "/app/reviews", label: "Reviews" },
  { to: "/app/staff", label: "Staff" },
  { to: "/app/billing", label: "Billing" },
  { to: "/app/settings", label: "Settings" },
] as const;

export function AppShell({
  user,
  restaurant,
  children,
}: {
  user?: AuthSessionUser;
  restaurant: AppShellRestaurant | null;
  children: React.ReactNode;
}) {
  const navigate = useNavigate();
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      // Best-effort push cleanup (iteration-9): deactivate this device's
      // subscription before the session cookie is dropped.
      await pushCleanupOnSignOut();
      await signOutFn();
    } finally {
      setSigningOut(false);
      void navigate({ to: "/auth/login" });
    }
  }

  return (
    <div className="flex min-h-screen bg-stone-100 dark:bg-stone-950">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-stone-200 bg-white px-4 py-6 dark:border-stone-800 dark:bg-stone-900 md:flex">
        <Link to="/" className="px-2 text-lg font-bold tracking-tight text-[#FF4000] dark:text-emerald-300">
          NUMO
        </Link>
        <p className="mb-6 px-2 text-xs uppercase tracking-wide text-stone-400 dark:text-stone-500">
          Restaurant portal
        </p>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Portal navigation">
          {NAV_ITEMS.map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-lg px-3 py-2 text-sm font-medium text-stone-600 transition hover:bg-stone-100 hover:text-stone-900 dark:text-stone-300 dark:hover:bg-stone-800 dark:hover:text-stone-50"
              activeProps={{
                className:
                  "rounded-lg px-3 py-2 text-sm font-medium bg-brand text-white hover:bg-brand hover:text-white",
              }}
            >
              {item.label}
            </Link>
          ))}
        </nav>
        {restaurant ? (
          <div className="mt-4 rounded-lg border border-stone-200 px-3 py-2 text-xs text-stone-500 dark:border-stone-700 dark:text-stone-400">
            <p className="truncate font-medium text-stone-700 dark:text-stone-200">{restaurant.name}</p>
            <p className="mt-0.5">/{restaurant.slug}</p>
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-stone-200 bg-white px-6 py-3 dark:border-stone-800 dark:bg-stone-900">
          <div className="md:hidden">
            <Link to="/" className="inline-flex rounded-lg bg-brand-dark p-1">
              <img src={BRAND.assets.logo} alt="NUMO" width={32} height={32} className="h-8 w-8 object-contain" />
            </Link>
          </div>
          <nav className="flex flex-wrap gap-2 md:hidden" aria-label="Portal navigation">
            {NAV_ITEMS.map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="rounded-full border border-stone-200 px-3 py-1 text-xs font-medium text-stone-600 dark:border-stone-700 dark:text-stone-300"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {user ? (
              <>
                <span className="hidden text-sm text-stone-500 dark:text-stone-400 sm:block">{user.email}</span>
                {/* Push opt-in (iteration-9): a no-op with an honest message
                    when the deployment has no VAPID keys. */}
                <PushOptInButton />
              </>
            ) : null}
            <Button variant="secondary" onClick={() => void handleSignOut()} disabled={signingOut}>
              {signingOut ? "Signing out…" : "Sign out"}
            </Button>
          </div>
        </header>
        <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">{children}</main>
      </div>
    </div>
  );
}

export function SuspendedScreen({ onSignOut }: { onSignOut: () => Promise<void> }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-stone-100 p-4 dark:bg-stone-950">
      <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm dark:border-red-900 dark:bg-stone-900">
        <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">Account suspended</h1>
        <p className="mt-2 text-sm text-stone-600 dark:text-stone-300">
          This restaurant account is suspended. Orders and menu management are paused — please contact
          NUMO support.
        </p>
        <div className="mt-5">
          <Button onClick={() => void onSignOut()}>Sign out</Button>
        </div>
      </div>
    </div>
  );
}
