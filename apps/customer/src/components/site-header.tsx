import { BRAND } from "@numo/ui";
import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@numo/ui";
import { signOut, useCustomerAuth } from "../lib/auth";

export function SiteHeader() {
  const { user } = useCustomerAuth();
  const navigate = useNavigate();

  return (
    <header className="bg-brand-dark text-white">
      <div className="mx-auto flex max-w-6xl flex-col gap-2 px-4 py-3 sm:px-6 lg:flex-row lg:items-center lg:justify-between lg:px-8">
        <Link to="/" className="flex w-fit items-center gap-2 font-display text-2xl text-white"><img src={BRAND.assets.logo} alt="NUMO" width={40} height={40} className="h-10 w-10 object-contain" /></Link>
        <nav aria-label="Main" className="flex min-w-0 items-center gap-1 overflow-x-auto whitespace-nowrap text-sm">
          <Link to="/discover" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
            Discover
          </Link>
          <Link to="/order-status" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
            My orders
          </Link>
          <Link to="/credits" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
            Credits
          </Link>
          <Link to="/favourites" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
            Favourites
          </Link>
          <Link to="/support" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
            Support
          </Link>
          {user ? (
            <>
              <Link to="/account" className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10" activeProps={{ className: "bg-white/15" }}>
                {user.name || user.email}
              </Link>
              <Button
                variant="onDark"
                onClick={() => {
                  signOut();
                  void navigate({ to: "/" });
                }}
              >
                Sign out
              </Button>
            </>
          ) : (
            <>
              <Link
                to="/sign-in"
                className="rounded-lg px-3 py-3 text-white/80 hover:bg-white/10"
                activeProps={{ className: "bg-white/15" }}
              >
                Sign in
              </Link>
              <Link to="/register">
                <Button>Register</Button>
              </Link>
            </>
          )}
        </nav>
      </div>
    </header>
  );
}
