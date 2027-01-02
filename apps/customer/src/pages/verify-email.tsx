/**
 * Email verification (iteration-14 §D41): consumes the emailed token
 * (?token=…), shows the verified state and a resend path (sign in →
 * resend triggers a fresh verification email).
 */
import { useEffect, useState } from "react";
import { Button, Card } from "@numo/ui";
import { Link, useSearch } from "@tanstack/react-router";
import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { verifyEmail, getPocketbaseEnv } from "@numo/api";
import { getSuperuserClient } from "@numo/types";

const verifySchema = z.object({ token: z.string().min(1).max(400) });
const verifyEmailFn = createServerFn({ method: "POST" })
  .validator((i: unknown) => verifySchema.parse(i))
  .handler(async ({ data }): Promise<{ ok: boolean; message?: string }> => {
    const env = getPocketbaseEnv();
    try {
      await verifyEmail(await getSuperuserClient(env), data.token);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: err instanceof Error ? err.message : "Verification failed." };
    }
  });

export function VerifyEmailPage() {
  const search = useSearch({ strict: false }) as { token?: string };
  const token = typeof search.token === "string" ? search.token : "";
  const [state, setState] = useState<"working" | "done" | "failed">("working");
  const [message, setMessage] = useState<string | undefined>(undefined);

  useEffect(() => {
    if (!token) {
      setState("failed");
      return;
    }
    verifyEmailFn({ data: { token } }).then((res) => {
      setState(res.ok ? "done" : "failed");
      setMessage(res.message);
    });
  }, [token]);

  return (
    <main className="mx-auto max-w-md px-4 py-12" data-testid="verify-email">
      <Card>
        <h1 className="font-display text-2xl text-ink">Email verification</h1>
        {state === "working" ? <p className="mt-3 text-sm text-ink-soft">Verifying your email…</p> : null}
        {state === "done" ? (
          <>
            <p className="mt-3 text-sm font-semibold text-green-600">Your email is verified.</p>
            <p className="mt-3 text-sm"><Link to="/sign-in" className="font-medium text-brand hover:underline">Sign in</Link></p>
          </>
        ) : null}
        {state === "failed" ? (
          <>
            <p className="mt-3 text-sm text-ink-soft">
              {message ?? "This verification link is invalid or has expired."} Request a fresh one by signing in — we
              will email a new link.
            </p>
            <p className="mt-3 text-sm"><Link to="/sign-in" className="font-medium text-brand hover:underline">Go to sign in</Link></p>
          </>
        ) : null}
      </Card>
    </main>
  );
}
