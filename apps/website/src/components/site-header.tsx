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
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="flex items-center gap-2 font-display text-2xl text-white"><img src={BRAND.assets.logo} alt="NUMO" width={40} height={40} className="h-10 w-10 object-contain" /></Link>
        <nav className="hidden items-center gap-1 text-sm md:flex">
          {NAV.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-lg px-3 py-1.5 text-white/80 hover:bg-white/10"
              activeProps={{ className: "bg-white/15 text-[#FF4000] font-medium" }}
            >
              {l.label}
            </Link>
          ))}
          <Link
            to="/waitlist"
            className="ml-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-brand-dark hover:bg-brand/85"
          >
            Join the waitlist
          </Link>
        </nav>
        <button
          type="button"
          aria-label="Toggle navigation"
          aria-expanded={open}
          className="rounded-lg border border-white/40 px-3 py-2 text-sm md:hidden"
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
              className="block rounded-lg px-3 py-2 text-sm text-white/80 hover:bg-white/10"
            >
              {l.label}
            </Link>
          ))}
          <Link
            to="/waitlist"
            onClick={() => setOpen(false)}
            className="mt-2 block rounded-lg bg-brand px-3 py-2 text-center text-sm font-medium text-white"
          >
            Join the waitlist
          </Link>
        </nav>
      ) : null}
    </header>
  );
}
