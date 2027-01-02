/**
 * Portal mobile bottom nav (iteration-16 §3): Dashboard · Orders · KDS ·
 * More. "More" opens the role-filtered full menu as a sheet. Active tab
 * Coquelicot, others Off-White, Penn Blue bar, safe-area padded.
 */
import { useState } from "react";
import { Link, useLocation } from "@tanstack/react-router";
import { canView } from "../lib/permissions";
import type { PortalRole } from "../lib/permissions";

const ALL_SECTIONS: Array<[string, string]> = [
  ["/app/dashboard", "Dashboard"], ["/app/orders", "Orders"], ["/app/kds", "Kitchen"],
  ["/app/counter", "Counter"], ["/app/waiter", "Waiter"], ["/app/tables", "Tables"],
  ["/app/menu", "Menu"], ["/app/website", "Website"], ["/app/promotions", "Promotions"],
  ["/app/meet", "Meet to Connect"], ["/app/earnings", "Earnings"], ["/app/analytics", "Analytics"],
  ["/app/founding", "Founding 30"], ["/app/reviews", "Reviews"], ["/app/billing", "Subscription"],
  ["/app/staff", "Staff"], ["/app/settings", "Settings"],
];
const AREA: Record<string, string> = Object.fromEntries(ALL_SECTIONS.map(([to]) => {
  const map: Record<string, string> = { "/app/dashboard": "orders", "/app/orders": "orders", "/app/kds": "orders", "/app/counter": "counter", "/app/waiter": "counter", "/app/tables": "tables", "/app/menu": "menu", "/app/website": "website", "/app/promotions": "promotions", "/app/meet": "meet", "/app/earnings": "earnings", "/app/analytics": "analytics", "/app/founding": "founding", "/app/reviews": "reviews", "/app/billing": "subscription", "/app/staff": "staff", "/app/settings": "settings" };
  return [to, map[to] ?? "orders"];
}));

export function MobileNav({ role }: { role: PortalRole }) {
  const pathname = useLocation({ select: (l) => l.pathname });
  const [more, setMore] = useState(false);
  const tab = (label: string, to: string, match: (p: string) => boolean) => {
    const active = match(pathname);
    return (
      <Link key={label} to={to} aria-current={active ? "page" : undefined} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${active ? "text-brand" : "text-white"}`}>
        {label}
      </Link>
    );
  };
  return (
    <>
      {more ? (
        <div className="fixed inset-0 z-50 md:hidden" onClick={() => setMore(false)}>
          <div className="absolute inset-0 bg-brand-dark/60" />
          <div className="absolute inset-x-0 bottom-0 max-h-[70vh] overflow-y-auto rounded-t-2xl bg-white p-4" data-testid="more-sheet">
            <div className="mb-2 flex items-center justify-between">
              <span className="font-display text-lg text-ink">All sections</span>
              <button type="button" onClick={() => setMore(false)} className="text-ink-soft">✕</button>
            </div>
            <ul className="grid grid-cols-2 gap-2 text-sm">
              {ALL_SECTIONS.filter(([to]) => canView(role, AREA[to] ?? "orders"))
                .map(([to, label]) => (
                  <li key={to}>
                    <Link to={to} className="block rounded-lg border border-line px-3 py-2 text-ink">{label}</Link>
                  </li>
                ))}
            </ul>
          </div>
        </div>
      ) : null}
      <nav aria-label="Portal" data-testid="portal-bottom-nav" className="fixed inset-x-0 bottom-0 z-40 border-t border-white/10 bg-brand-dark md:hidden" style={{ paddingBottom: "env(safe-area-inset-bottom)" }}>
        <div className="mx-auto flex max-w-2xl">
          {tab("Dashboard", "/app/dashboard", (p) => p === "/app/dashboard")}
          {tab("Orders", "/app/orders", (p) => p.startsWith("/app/orders") || p === "/app/dashboard")}
          {tab("KDS", "/app/kds", (p) => p.startsWith("/app/kds"))}
          <button type="button" onClick={() => setMore(true)} className={`flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px] font-semibold ${more ? "text-brand" : "text-white"}`} data-testid="more-tab">
            More
          </button>
        </div>
      </nav>
    </>
  );
}
