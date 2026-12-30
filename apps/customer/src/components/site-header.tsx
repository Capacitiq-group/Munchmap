import { Link, useNavigate } from "@tanstack/react-router";
import { Button } from "@munchmap/ui";
import { signOut, useCustomerAuth } from "../lib/auth";

export function SiteHeader() {
  const { user } = useCustomerAuth();
  const navigate = useNavigate();

  return (
    <header className="border-b border-stone-200 bg-white">
      <div className="mx-auto flex max-w-5xl items-center justify-between gap-4 px-4 py-3">
        <Link to="/" className="text-lg font-bold tracking-tight text-brand">
          MunchMap
        </Link>
        <nav className="flex items-center gap-1 text-sm">
          <Link to="/order-status" className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100">
            My orders
          </Link>
          {user ? (
            <>
              <span className="px-2 text-stone-500">{user.name || user.email}</span>
              <Button
                variant="ghost"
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
                className="rounded-lg px-3 py-1.5 text-stone-600 hover:bg-stone-100"
                activeProps={{ className: "bg-stone-100" }}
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
