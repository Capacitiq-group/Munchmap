import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@munchmap/ui";
import { signOut, useStaffAuth } from "../lib/auth";

const LINKS = [
  { to: "/", label: "Verification queue" },
  { to: "/refunds", label: "Refunds" },
  { to: "/disputes", label: "Disputes" },
  { to: "/reports", label: "Reports" },
  { to: "/abuse-appeals", label: "Abuse appeals" },
  { to: "/support", label: "Support" },
  { to: "/users", label: "Users" },
  { to: "/fee-report", label: "Fee report" },
  { to: "/champion-credits", label: "Champion credits" },
  { to: "/credits-dashboard", label: "Credit budget" },
  { to: "/subscriptions", label: "Subscriptions" },
  { to: "/vouchers-promotions", label: "Vouchers" },
] as const;

export function SiteHeader() {
  const { user } = useStaffAuth();
  const navigate = useNavigate();

  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="text-lg font-bold tracking-tight text-brand">
          MunchMap Staff
        </Link>
        <nav className="flex flex-wrap items-center gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100"
              activeProps={{ className: "bg-brand-soft text-brand font-medium" }}
            >
              {l.label}
            </Link>
          ))}
          {user ? (
            <>
              <span className="px-2 text-stone-500">{user.name || user.email}</span>
              <Button
                variant="ghost"
                onClick={() => {
                  signOut();
                  void navigate({ to: "/login" });
                }}
              >
                Sign out
              </Button>
            </>
          ) : (
            <Link
              to="/login"
              className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100"
              activeProps={{ className: "bg-stone-100" }}
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
