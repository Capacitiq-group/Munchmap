import { BRAND } from "@numo/ui";
import { Link } from "@tanstack/react-router";
import { useState } from "react";

const NAV = [
  { to: "/for-restaurants", label: "For restaurants" },
  { to: "/pricing", label: "Pricing" },
  { to: "/how-it-works", label: "How it works" },
  { to: "/contact", label: "Contact" },
] as const;

export function SiteHeader() {
  const [open, setOpen] = useState(false);
  return (
    <header className="bg-brand-dark text-white">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3 sm:px-6 lg:px-8">
        <Link to="/" className="flex items-center gap-2 font-display text-2xl text-white"><img src={BRAND.assets.logo} alt="NUMO" width={40} height={40} className="h-10 w-10 object-contain" /></Link>
        <nav className="hidden items-center gap-1 text-sm md:flex">
          {NAV.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10"
              activeProps={{ className: "bg-white/15 font-medium text-white" }}
            >
              {l.label}
            </Link>
          ))}
          <Link
            to="/waitlist"
            className="ml-2 rounded-xl bg-white px-5 py-3 text-sm font-semibold text-stone-900 hover:opacity-90"
          >
            Join the waitlist
          </Link>
        </nav>
        <button
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={open}
          className="rounded-lg border border-white/40 min-h-11 px-4 py-2 text-sm md:hidden"
          onClick={() => setOpen(!open)}
        >
          Menu
        </button>
      </div>
      {open ? (
        <nav className="border-t border-white/15 bg-brand-dark px-4 py-3 md:hidden">
          {NAV.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              onClick={() => setOpen(false)}
              className="block rounded-lg px-3 py-3 text-base text-white/80 hover:bg-white/10"
            >
              {l.label}
            </Link>
          ))}
          <Link
            to="/waitlist"
            onClick={() => setOpen(false)}
            className="mt-2 block rounded-xl bg-white px-3 py-3 text-center font-semibold text-stone-900"
          >
            Join the waitlist
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
