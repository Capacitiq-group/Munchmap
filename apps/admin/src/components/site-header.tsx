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
        <span className="text-xs text-stone-400">{pushOutcome.message}</span>
      ) : null}
      {pushOutcome?.status === "enabled" ? (
        <span className="text-xs text-emerald-700">Notifications on</span>
      ) : (
        <Button
          variant="ghost"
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
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-3 px-4 py-3">
        <Link to="/" className="text-lg font-bold tracking-tight text-[#FF4000]">
          NUMO Staff
        </Link>
        <nav className="flex flex-wrap items-center gap-1 text-sm">
          {LINKS.map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100"
              activeProps={{ className: "bg-brand-soft text-[#FF4000] font-medium" }}
            >
              {l.label}
            </Link>
          ))}
          {user ? (
            <>
              <span className="px-2 text-stone-500">{user.name || user.email}</span>
              {pushControls}
              <Button
                variant="ghost"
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
