/** Shared chrome for /auth pages: centered brand card. */

import { Link } from "@tanstack/react-router";
import { Card } from "@munchmap/ui";
import type { ReactNode } from "react";

export function AuthShell({
  title,
  subtitle,
  children,
  footer,
}: {
  title: string;
  subtitle?: string;
  children: ReactNode;
  footer?: ReactNode;
}) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-stone-100 p-4 dark:bg-stone-950">
      <div className="w-full max-w-md">
        <div className="mb-6 text-center">
          <Link to="/" className="text-2xl font-bold tracking-tight text-brand dark:text-emerald-300">
            MunchMap
          </Link>
          <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">Restaurant portal</p>
        </div>
        <Card className="dark:border-stone-800 dark:bg-stone-900">
          <h1 className="text-lg font-semibold text-stone-900 dark:text-stone-100">{title}</h1>
          {subtitle ? (
            <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">{subtitle}</p>
          ) : null}
          <div className="mt-5">{children}</div>
        </Card>
        {footer ? <div className="mt-4 text-center text-sm text-stone-500 dark:text-stone-400">{footer}</div> : null}
      </div>
    </main>
  );
}

export function ErrorBanner({ message }: { message: string }) {
  return (
    <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-900 dark:bg-red-950 dark:text-red-300">
      {message}
    </div>
  );
}

export function SuccessBanner({ message }: { message: string }) {
  return (
    <div role="status" className="mb-4 rounded-lg border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-700 dark:border-green-900 dark:bg-green-950 dark:text-green-300">
      {message}
    </div>
  );
}

export function FormActions({ children }: { children: ReactNode }) {
  return <div className="mt-5 flex flex-col gap-3">{children}</div>;
}
