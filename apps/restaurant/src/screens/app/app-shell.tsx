import { BRAND } from "@numo/ui";
import { canView } from "../../lib/permissions";
import type { PortalRole } from "../../lib/permissions";
import { MobileNav } from "../../components/mobile-nav";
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

/**
 * Sidebar destinations (iteration-15 §3.1) with their permission capability
 * from the locked register — visibility is role-filtered (server functions
 * re-enforce every protected action).
 */
const NAV_ITEMS: Array<{ to: string; label: string; capability: string }> = [
  { to: "/app/dashboard", label: "Dashboard", capability: "orders" },
  { to: "/app/onboarding", label: "Set up restaurant", capability: "settings" },
  { to: "/app/orders", label: "Orders", capability: "orders" },
  { to: "/app/kds", label: "Kitchen", capability: "orders" },
  { to: "/app/counter", label: "Counter", capability: "counter" },
  { to: "/app/waiter", label: "Waiter", capability: "counter" },
  { to: "/app/tables", label: "Tables", capability: "tables" },
  { to: "/app/menu", label: "Menu", capability: "menu" },
  { to: "/app/website", label: "Website", capability: "website" },
  { to: "/app/promotions", label: "Promotions", capability: "promotions" },
  { to: "/app/meet", label: "Meet to Connect", capability: "meet" },
  { to: "/app/earnings", label: "Earnings", capability: "earnings" },
  { to: "/app/analytics", label: "Analytics", capability: "analytics" },
  { to: "/app/founding", label: "Founding 30", capability: "founding" },
  { to: "/app/reviews", label: "Reviews", capability: "reviews" },
  { to: "/app/billing", label: "Subscription", capability: "subscription" },
  { to: "/app/staff", label: "Staff", capability: "staff" },
  { to: "/app/settings", label: "Settings", capability: "settings" },
];

export function AppShell({
  user,
  restaurant,
  role = "owner",
  busyMode = false,
  openStatus = true,
  onToggleBusy,
  onToggleOpen,
  children,
}: {
  user?: AuthSessionUser;
  restaurant: AppShellRestaurant | null;
  /** Member role from the portal session — drives nav visibility. */
  role?: PortalRole;
  busyMode?: boolean;
  openStatus?: boolean;
  onToggleBusy?: () => void;
  onToggleOpen?: () => void;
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
    <div className="flex min-h-screen bg-wash-2 pb-14 dark:bg-ink md:pb-0 dark:bg-ink">
      <aside className="hidden w-60 shrink-0 flex-col border-r border-line bg-white px-4 py-6 dark:border-ink dark:bg-ink md:flex">
        <Link to="/" className="inline-flex items-center gap-2 px-2 text-lg font-bold tracking-tight text-brand dark:text-emerald-300">
          <span className="inline-flex h-9 w-9 items-center justify-center rounded-lg bg-brand-dark p-1">
            <img src={BRAND.assets.logo} alt="NUMO" className="h-full w-full object-contain" />
          </span>
          NUMO
        </Link>
        <p className="px-2 text-xs uppercase tracking-wide text-ink-mute dark:text-ink-soft">
          Restaurant portal
        </p>
        {/* §3.3 Restaurant availability + Busy Mode — staff may toggle
            (locked register §1); advisory only, orders stay accepted. */}
        <div className="mb-4 mt-3 flex flex-col gap-2 px-2" data-testid="status-controls">
          <button
            type="button"
            onClick={onToggleOpen}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${openStatus ? "bg-green-500 text-white" : "bg-amber-500 text-white"}`}
            title="Toggle storefront open/closed"
          >
            {openStatus ? "Storefront: Open" : "Storefront: Closed"}
          </button>
          <button
            type="button"
            onClick={onToggleBusy}
            className={`rounded-lg px-3 py-2 text-sm font-semibold ${busyMode ? "bg-brand text-white" : "border border-line bg-white text-ink-soft"}`}
            title="Busy Mode is advisory: orders stay accepted, the storefront shows an extra wait"
            data-testid="busy-toggle"
          >
            {busyMode ? "Busy Mode: ON" : "Busy Mode: off"}
          </button>
        </div>
        <nav className="flex flex-1 flex-col gap-1" aria-label="Portal navigation">
          {NAV_ITEMS.filter((item) => canView(role, item.capability)).map((item) => (
            <Link
              key={item.to}
              to={item.to}
              className="rounded-lg px-3 py-2 text-sm font-medium text-ink-soft-2 transition hover:bg-wash-2 hover:text-ink dark:text-line-strong dark:hover:bg-ink dark:hover:text-wash"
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
          <div className="mt-4 rounded-lg border border-line px-3 py-2 text-xs text-ink-soft dark:border-ink-deep dark:text-ink-mute">
            <p className="truncate font-medium text-ink-deep dark:text-line">{restaurant.name}</p>
            <p className="mt-0.5">/{restaurant.slug}</p>
          </div>
        ) : null}
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-line bg-white px-6 py-3 dark:border-ink dark:bg-ink">
          <div className="md:hidden">
            <Link to="/" className="inline-flex rounded-lg bg-brand-dark p-1">
              <img src={BRAND.assets.logo} alt="NUMO" width={32} height={32} className="h-8 w-8 object-contain" />
            </Link>
          </div>
          <nav className="flex flex-wrap gap-2 md:hidden" aria-label="Portal navigation">
            {NAV_ITEMS.filter((item) => canView(role, item.capability)).map((item) => (
              <Link
                key={item.to}
                to={item.to}
                className="rounded-full border border-line px-3 py-1 text-xs font-medium text-ink-soft-2 dark:border-ink-deep dark:text-line-strong"
              >
                {item.label}
              </Link>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-3">
            {user ? (
              <>
                <span className="hidden text-sm text-ink-soft dark:text-ink-mute sm:block">{user.email}</span>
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
        <main className="mx-auto w-full max-w-4xl flex-1 px-6 py-8">{children}
      <MobileNav role={role} /></main>
      </div>
    </div>
  );
}

export function SuspendedScreen({ onSignOut }: { onSignOut: () => Promise<void> }) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-wash-2 p-4 dark:bg-ink">
      <div className="w-full max-w-md rounded-xl border border-red-200 bg-white p-6 text-center shadow-sm dark:border-red-900 dark:bg-ink">
        <h1 className="text-lg font-semibold text-ink dark:text-wash-2">Account suspended</h1>
        <p className="mt-2 text-sm text-ink-soft-2 dark:text-line-strong">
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
