/**
 * Persistent bottom navigation (iteration-13 §34). Four fixed destinations —
 * Home, Explore, Orders, Account — fixed to the viewport bottom on mobile
 * with iPhone safe-area padding. Active destination uses Coquelicot, the
 * others Off-White. Replaced by the desktop top navigation on md+ screens.
 * Content gains matching bottom padding so nothing is ever covered.
 */
import { Link, useLocation } from "@tanstack/react-router";

const ITEMS = [
  { to: "/", label: "Home", match: (p: string) => p === "/" },
  { to: "/discover", label: "Explore", match: (p: string) => p.startsWith("/discover") || p.startsWith("/search") || p.startsWith("/food") || p.startsWith("/restaurant") },
  { to: "/order-status", label: "Orders", match: (p: string) => p.startsWith("/order-status") || p.startsWith("/collect") || p.startsWith("/group") },
  { to: "/account", label: "Account", match: (p: string) => p.startsWith("/account") || p.startsWith("/credits") || p.startsWith("/favourites") || p.startsWith("/support") || p.startsWith("/notifications") },
] as const;

export function BottomNav() {
  const pathname = useLocation({ select: (l) => l.pathname });
  return (
    <nav
      aria-label="Primary"
      data-testid="bottom-nav"
      className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-dark md:hidden"
      style={{ paddingBottom: "env(safe-area-inset-bottom)" }}
    >
      <ul className="mx-auto flex max-w-2xl">
        {ITEMS.map((item) => {
          const active = item.match(pathname);
          return (
            <li key={item.to} className="flex-1">
              <Link
                to={item.to}
                aria-current={active ? "page" : undefined}
                data-testid={`bottom-nav-${item.label.toLowerCase()}`}
                className={`flex flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${
                  active ? "text-brand" : "text-white"
                }`}
              >
                <span aria-hidden className="text-base leading-none">
                  {item.label === "Home" ? "⌂" : item.label === "Explore" ? "⌕" : item.label === "Orders" ? "☎" : "☺"}
                </span>
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
