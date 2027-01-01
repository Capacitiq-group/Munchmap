import { BRAND } from "@numo/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@numo/ui";
import { signOut, useStaffAuth } from "../lib/auth";
import { enablePush, pushCleanupOnSignOut, type PushEnableOutcome } from "../lib/pwa";
import { useState } from "react";

const LINKS = [
  { to: "/", label: "Verification queue" },
  { to: "/refunds", label: "Refunds" },
  { to: "/disputes", label: "Disputes" },
  { to: "/reports", label: "Reports" },
  { to: "/abuse-appeals", label: "Abuse appeals" },
  { to: "/support", label: "Support" },
  { to: "/leads", label: "Leads" },
  { to: "/templates", label: "Templates" },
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
  const [pushOutcome, setPushOutcome] = useState<PushEnableOutcome | null>(null);
  const [pushBusy, setPushBusy] = useState(false);

  // Push opt-in + logout cleanup (iteration-9): subscribe with the staff
  // token (requireStaff re-verifies the role server-side); cleanup deactivates
  // this device's subscription before the local token is cleared.
  const pushControls = user ? (
    <span className="flex items-center gap-2" data-push-optin={true}>
      {pushOutcome && pushOutcome.status !== "enabled" ? (
        <span className="text-xs text-white/70">{pushOutcome.message}</span>
      ) : null}
      {pushOutcome?.status === "enabled" ? (
        <span className="text-xs text-emerald-300">Notifications on</span>
      ) : (
        <Button
          variant="onDark"
          disabled={pushBusy}
          onClick={() => {
            setPushBusy(true);
            void enablePush()
              .then(setPushOutcome)
              .finally(() => setPushBusy(false));
          }}
        >
          {pushBusy ? "Enabling…" : "Notifications"}
        </Button>
      )}
    </span>
  ) : null;

  return (
    <header className="bg-brand-dark text-white">
      <div className="mx-auto flex max-w-7xl flex-col gap-2 px-4 py-3 sm:px-6 lg:px-8">
        <Link to="/" className="flex w-fit items-center gap-2 font-display text-2xl text-white"><img src={BRAND.assets.logo} alt="NUMO" width={40} height={40} className="h-10 w-10 object-contain" />Staff</Link>
        <nav aria-label="Staff sections" className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10"
              activeProps={{ className: "bg-white font-semibold !text-[#0A1045]" }}
            >
              {l.label}
            </Link>
          ))}
          {user ? (
            <>
              <span className="px-2 text-white/70">{user.name || user.email}</span>
              {pushControls}
              <Button
                variant="onDark"
                onClick={() => {
                  void pushCleanupOnSignOut().finally(() => {
                    signOut();
                    void navigate({ to: "/login" });
                  });
                }}
              >
                Sign out
              </Button>
            </>
          ) : (
            <Link
              to="/login"
              className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10"
              activeProps={{ className: "bg-white/15" }}
            >
              Sign in
            </Link>
          )}
        </nav>
      </div>
    </header>
  );
}
