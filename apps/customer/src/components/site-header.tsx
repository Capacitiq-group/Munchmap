/**
 * Persistent NUMO header (iteration-13 §33). Left: official logo (opens the
 * homepage). Centre: the selected area — editable, persists in localStorage,
 * and re-runs discovery when changed. Right: notifications bell and the cart
 * pill with the total item count across all restaurant carts. On small
 * screens every control stays reachable (they compress, none disappear).
 * Auth actions live in the desktop nav row; on mobile the Account tab of the
 * bottom navigation covers them.
 */
import { useEffect, useState } from "react";
import { BRAND, Button } from "@numo/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { signOut, useCustomerAuth } from "../lib/auth";
import { totalCartItemCount } from "../lib/cart";
import { openCartDrawer, loadArea, saveArea } from "../lib/cart-drawer-store";

const KNOWN_AREAS = ["Cape Town", "Sea Point", "Observatory", "Johannesburg", "Maboneng", "Durban", "Pretoria"];

export function SiteHeader() {
  const { user } = useCustomerAuth();
  const navigate = useNavigate();
  const [cartCount, setCartCount] = useState(0);
  const [area, setArea] = useState("");

  // Badge reflects the total quantity across ALL restaurant carts (§35).
  useEffect(() => {
    const refresh = () => setCartCount(totalCartItemCount(window.localStorage));
    refresh();
    window.addEventListener("storage", refresh);
    const t = setInterval(refresh, 1200); // same-tab cart writes
    return () => {
      window.removeEventListener("storage", refresh);
      clearInterval(t);
    };
  }, []);

  // Selected area persists (§33) and updates discovery when changed.
  useEffect(() => {
    setArea(loadArea());
  }, []);

  function commitArea(next: string) {
    setArea(next);
    saveArea(next);
    void navigate({ to: "/search/$city", params: { city: next.trim() || "all" } });
  }

  return (
    <header className="sticky top-0 z-40 bg-brand-dark text-white" data-testid="site-header">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3 py-2">
        {/* Left — official NUMO logo, opens the homepage */}
        <Link to="/" aria-label="NUMO home" className="flex shrink-0 items-center">
          <span className="inline-flex h-10 w-10 items-center justify-center rounded-lg bg-brand-dark p-1">
            <img src={BRAND.assets.logo} alt="NUMO" className="h-full w-full object-contain" />
          </span>
        </Link>

        {/* Centre — selected area / address selector (persists on scroll) */}
        <label className="flex min-w-0 flex-1 items-center gap-2">
          <span aria-hidden className="text-white/60">📍</span>
          <input
            list="numo-areas"
            value={area}
            onChange={(e) => setArea(e.target.value)}
            onBlur={(e) => commitArea(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitArea((e.target as HTMLInputElement).value);
            }}
            placeholder="Your area"
            aria-label="Delivery area — updates discovery results"
            data-testid="area-selector"
            className="w-full min-w-0 rounded-full border border-white/20 bg-white/10 px-3 py-1.5 text-sm text-white placeholder-white/50 focus:border-brand focus:outline-none"
          />
          <datalist id="numo-areas">
            {KNOWN_AREAS.map((a) => (
              <option key={a} value={a} />
            ))}
          </datalist>
        </label>

        {/* Right — notifications bell + cart (total item count) */}
        <div className="flex shrink-0 items-center gap-1">
          <Link
            to="/notifications"
            aria-label="Notifications"
            data-testid="notifications-bell"
            className="rounded-full px-2 py-1.5 text-lg text-white/85 hover:bg-white/10"
          >
            🔔
          </Link>
          <button
            type="button"
            onClick={openCartDrawer}
            aria-label={`Cart — ${cartCount} item${cartCount === 1 ? "" : "s"}`}
            data-testid="header-cart"
            className="relative rounded-full px-2 py-1.5 text-lg text-white/85 hover:bg-white/10"
          >
            <span aria-hidden>🛒</span>
            {cartCount > 0 ? (
              <span
                data-testid="cart-count"
                className="absolute -right-0.5 -top-0.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-brand px-1 text-[11px] font-bold text-white"
              >
                {cartCount}
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {/* Desktop navigation row (replaces the bottom nav on md+ screens) */}
      <nav aria-label="Secondary" className="hidden border-t border-white/10 md:block">
        <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-3 py-1.5 text-sm">
          <div className="flex items-center gap-1">
            <Link to="/discover" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
              Discover
            </Link>
            <Link to="/order-status" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
              My orders
            </Link>
            <Link to="/credits" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
              Credits
            </Link>
            <Link to="/favourites" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
              Favourites
            </Link>
            <Link to="/support" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
              Support
            </Link>
          </div>
          {user ? (
            <div className="flex items-center gap-2">
              <Link to="/account" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10">
                {user.name || user.email}
              </Link>
              <Button variant="onDark" onClick={() => { signOut(); void navigate({ to: "/" }); }}>
                Sign out
              </Button>
            </div>
          ) : (
            <div className="flex items-center gap-2">
              <Link to="/sign-in" className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15 text-white" }}>
                Sign in
              </Link>
              <Link to="/register">
                <Button>Register</Button>
              </Link>
            </div>
          )}
        </div>
      </nav>
    </header>
  );
}
