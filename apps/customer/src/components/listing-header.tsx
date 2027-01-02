/**
 * Restaurant mini-website header (iteration-12 §3.1 §1). Sticky top bar:
 * restaurant logo (Penn Blue block, name fallback in Bebas), "Menu" anchor
 * CTA and the global cart pill with the Coquelicot count badge.
 */
import { BRAND } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { CartBadge } from "./add-to-cart";

export function ListingHeader({
  restaurantName,
  logoUrl,
  cartCount,
  cartPulse,
  onOpenCart,
}: {
  restaurantName: string;
  logoUrl: string | null;
  cartCount: number;
  cartPulse: boolean;
  onOpenCart: () => void;
}) {
  return (
    <header className="sticky top-0 z-40 border-b border-brand-dark bg-brand-dark text-white" data-testid="listing-header">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-2">
        <div className="flex min-w-0 items-center gap-2">
          {logoUrl ? (
            <span className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-dark p-1">
              <img src={logoUrl} alt={`${restaurantName} logo`} className="h-full w-full object-contain" />
            </span>
          ) : (
            <span
              className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg bg-brand px-2"
              aria-label={`${restaurantName} logo`}
            >
              <span className="font-display text-lg leading-none text-white">{restaurantName}</span>
            </span>
          )}
          <span className="truncate font-display text-xl text-white">{restaurantName}</span>
        </div>
        <div className="flex items-center gap-2">
          <a
            href="#section-menu_categories"
            className="hidden rounded-full px-3 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/10 sm:inline-block"
          >
            Menu
          </a>
          <Link
            to="/discover"
            className="hidden rounded-full px-3 py-1.5 text-sm font-semibold text-white/80 hover:bg-white/10 sm:inline-block"
          >
            Discover
          </Link>
          <CartBadge count={cartCount} pulse={cartPulse} onClick={onOpenCart} />
        </div>
      </div>
    </header>
  );
}

/** Mini-website footer: hours/live status + socials + Powered by NUMO. */
export function ListingFooter({
  restaurantName,
  hoursSummary,
  area,
  phone,
}: {
  restaurantName: string;
  hoursSummary: string;
  area: string;
  phone: string | null;
}) {
  return (
    <footer className="mt-8 bg-brand-dark text-white" data-testid="listing-footer">
      <div className="mx-auto grid max-w-5xl gap-6 px-4 py-8 sm:grid-cols-3">
        <div>
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-lg bg-brand-dark p-1">
            <span className="font-display text-sm text-white">{restaurantName.slice(0, 10)}</span>
          </span>
          <p className="mt-2 text-sm text-white/80">{area}</p>
          {phone ? <p className="mt-1 text-sm text-white/80">{phone}</p> : null}
        </div>
        <div>
          <h3 className="font-display text-lg text-white">Hours</h3>
          <p className="mt-1 text-sm text-white/80">{hoursSummary}</p>
          <nav className="mt-3 flex flex-col gap-1 text-sm">
            <a href="#section-menu_categories" className="text-white/80 hover:text-brand">Menu</a>
            <a href="#section-reviews" className="text-white/80 hover:text-brand">Reviews</a>
            <a href="#section-gallery" className="text-white/80 hover:text-brand">Gallery</a>
          </nav>
        </div>
        <div className="flex flex-col items-start gap-3 sm:items-end">
          {/* Powered by NUMO — logo on Penn Blue, clickable → homepage */}
          <a
            href={BRAND.websiteUrl}
            className="inline-flex items-center gap-2 rounded-lg bg-brand px-3 py-2"
            aria-label="Powered by NUMO — numo.co.za"
            data-testid="powered-by"
          >
            <span className="text-xs font-semibold text-white">Powered by</span>
            <img src={BRAND.assets.logo} alt="NUMO" className="h-6 w-6 object-contain" />
          </a>
        </div>
      </div>
    </footer>
  );
}
