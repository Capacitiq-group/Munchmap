/**
 * Support (iteration 6 §B4): raise a support ticket (optional order
 * reference validated + ownership-checked server-side, category, description)
 * and track "My requests" (own tickets with status + staff response).
 * Auth required — unauthenticated visitors hit the AuthGate redirect.
 */
import { useCallback, useEffect, useState } from "react";
import { Card, Field, Input, StatusBadge } from "@numo/ui";
import { useCustomerAuth, currentCustomerToken } from "../lib/auth";
import { Link } from "@tanstack/react-router";
import { AuthGate } from "../components/auth-gate";
import { EmptySupportRequests } from "../components/empty-state";
import { SkeletonLine } from "../components/skeletons";
import {
  SUPPORT_CATEGORIES,
  SUPPORT_CATEGORY_LABELS,
  SUPPORT_CONTACT_EMAIL,
  SUPPORT_STATUS_LABELS,
  buildSupportTicket,
  type SupportTicketRow,
} from "../lib/support";
import { createSupportTicketFn, mySupportTicketsFn, type MySupportTicket } from "../server/support";
import { isSessionExpiredError, sessionExpiredRedirect } from "../lib/routing";

export function SupportPage() {
  const { user } = useCustomerAuth();
  const [category, setCategory] = useState<string>("order_issue");
  const [orderReference, setOrderReference] = useState("");
  const [description, setDescription] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [tickets, setTickets] = useState<MySupportTicket[]>([]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    const token = currentCustomerToken();
    if (!token) return;
    setLoading(true);
    try {
      const res = await mySupportTicketsFn({ data: { token } });
      if (res.ok) setTickets(res.tickets);
    } catch (err) {
      if (isSessionExpiredError(err)) {
        const href = sessionExpiredRedirect(err, "/support");
        if (href) window.location.assign(href);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load();
  }, [user?.id, load]);

  if (!user) {
    return <AuthGate currentPath="/support" />;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const token = currentCustomerToken();
    if (!token) return;
    const built = buildSupportTicket({ category, description, orderReference });
    if (!built.ok) {
      setNotice({ ok: false, text: built.error });
      return;
    }
    setSubmitting(true);
    setNotice(null);
    try {
      const outcome = await createSupportTicketFn({
        data: { token, category: built.payload.category, description: built.payload.description, ...(built.payload.orderReference ? { orderReference: built.payload.orderReference } : {}) },
      });
      if (outcome.ok) {
        setNotice({ ok: true, text: "Request received — support responds on this page." });
        setDescription("");
        setOrderReference("");
        await load();
      } else {
        setNotice({ ok: false, text: outcome.message ?? outcome.code ?? "Could not submit the request." });
      }
    } catch (err) {
      if (isSessionExpiredError(err)) {
        const href = sessionExpiredRedirect(err, "/support");
        if (href) window.location.assign(href);
      }
      setNotice({ ok: false, text: err instanceof Error ? err.message : "Could not submit the request." });
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold text-ink">Support</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Something wrong with an order, payment or account? Raise it here and track the response
        below.
      </p>

      <Card className="mt-6">
        <h2 className="text-lg font-semibold text-ink">New request</h2>
        <form className="mt-3 flex flex-col gap-3" onSubmit={(e) => void submit(e)}>
          <Field label="Order reference (optional)" helper="Looks like MM-ABC123 — from “My orders”. Leave empty for general queries.">
            <Input
              value={orderReference}
              onChange={(e) => setOrderReference(e.target.value)}
              placeholder="MM-ABC123"
              maxLength={12}
            />
          </Field>
          <Field label="Category">
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark"
            >
              {SUPPORT_CATEGORIES.map((c) => (
                <option key={c} value={c}>
                  {SUPPORT_CATEGORY_LABELS[c]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="What happened?" helper="At least 20 characters — the more detail, the faster the fix.">
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={5}
              maxLength={2000}
              required
              className="w-full rounded-lg border border-line-strong px-3 py-2 text-sm outline-none focus:border-brand-dark"
              placeholder="Describe the issue…"
            />
          </Field>
          {notice ? (
            <p className={`text-sm ${notice.ok ? "text-green-700" : "text-red-600"}`}>{notice.text}</p>
          ) : null}
          <button
            type="submit"
            disabled={submitting}
            className="w-fit rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-brand-dark disabled:opacity-50"
          >
            {submitting ? "Sending…" : "Send request"}
          </button>
        </form>
        <p className="mt-3 text-xs text-ink-mute">
          Prefer email? Write to {SUPPORT_CONTACT_EMAIL} — responses land here either way.
        </p>
      </Card>

      <h2 className="mt-8 text-lg font-semibold text-ink-deep">My requests</h2>
      <div className="mt-3 flex flex-col gap-3">
        {loading ? (
          <Card>
            <SkeletonLine className="h-4 w-1/3" />
            <SkeletonLine className="mt-2 h-4 w-2/3" />
          </Card>
        ) : tickets.length === 0 ? (
          <EmptySupportRequests />
        ) : (
          tickets.map((t) => (
            <Card key={t.id} className="flex flex-col gap-2">
              <Link to="/support-requests/$id" params={{ id: t.id }} className="text-xs font-semibold text-brand hover:underline" data-testid={`ticket-link-${t.id}`}>
                View detail →
              </Link>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusBadge status={t.status} />
                  <span className="text-sm font-medium text-ink-deep">
                    {SUPPORT_CATEGORY_LABELS[t.category as keyof typeof SUPPORT_CATEGORY_LABELS] ?? t.category}
                  </span>
                  {t.orderReference ? (
                    <span className="font-mono text-xs text-ink-soft">{t.orderReference}</span>
                  ) : null}
                </div>
                <span className="text-xs text-ink-mute">
                  {t.createdAt ? new Date(t.createdAt).toLocaleString() : ""}
                </span>
              </div>
              <p className="text-sm text-ink-soft-2">{t.description}</p>
              {t.status !== "open" ? (
                <p className="rounded-lg bg-brand-soft px-3 py-2 text-sm text-brand">
                  {t.response ? t.response : `${SUPPORT_STATUS_LABELS[t.status] ?? t.status} — no written response yet.`}
                </p>
              ) : null}
            </Card>
          ))
        )}
      </div>
    </main>
  );
}
