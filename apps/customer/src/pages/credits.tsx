/**
 * Credits page (iteration 3 §8): balance + ledger entries with expiry, and
 * the used/expired history. credits_ledger has a user-scoped list rule, so
 * the signed-in browser client reads its own ledger directly.
 */
import { useEffect, useState } from "react";
import { Card, FeeLine, Money, formatZar } from "@numo/ui";
import { PB_COLLECTIONS } from "@numo/types";
import { getPb } from "../lib/pocketbase";
import { useCustomerAuth } from "../lib/auth";
import { EmptyCredits } from "../components/empty-state";
import { SkeletonLine } from "../components/skeletons";

interface LedgerEntry {
  id: string;
  source: string;
  amountCents: number;
  expiresAt: string;
  note: string;
  createdAt: string;
}

const SOURCE_LABELS: Record<string, string> = {
  welcome_credit: "Welcome credit",
  referral: "Referral credit",
  champion_credit: "Champion credit",
  refund_reversal: "Refund reversal",
  spend: "Spent",
  expiry: "Expired",
};

export function CreditsPage() {
  const { user } = useCustomerAuth();
  const [entries, setEntries] = useState<LedgerEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) {
      setEntries([]);
      setLoading(false);
      return;
    }
    const pb = getPb();
    setLoading(true);
    pb.collection(PB_COLLECTIONS.creditsLedger)
      .getFullList({ sort: "-created", requestKey: null })
      .then((rows) => {
        setEntries(
          rows.map((row) => ({
            id: String(row.id),
            source: String(row.source ?? ""),
            amountCents: Number(row.amount_cents ?? 0),
            expiresAt: String(row.expires_at ?? ""),
            note: String(row.note ?? ""),
            createdAt: String(row.created ?? ""),
          })),
        );
        setError(null);
      })
      .catch((err: unknown) => setError(err instanceof Error ? err.message : String(err)))
      .finally(() => setLoading(false));
  }, [user?.id]);

  if (!user) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-10">
        <Card className="text-center">
          <h1 className="text-xl font-semibold text-ink">Numo Credits</h1>
          <p className="mx-auto mt-2 max-w-sm text-sm text-ink-soft">
            Sign in to see your balance, expiries and spending history.
          </p>
          <a href="/sign-in" className="mt-4 inline-block rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white hover:bg-brand-dark">
            Sign in
          </a>
        </Card>
      </main>
    );
  }

  // The running balance is the signed sum of the ledger (no wallet table).
  const balance = entries.reduce((sum, e) => sum + e.amountCents, 0);
  const active = entries.filter((e) => e.amountCents > 0);
  const used = entries.filter((e) => e.amountCents < 0);

  return (
    <main className="mx-auto max-w-2xl px-4 py-10">
      <h1 className="text-2xl font-bold text-ink">Numo Credits</h1>
      <p className="mt-1 text-sm text-ink-soft">
        Credits are a payment tender — they combine with card and apply to fees first, then
        delivery, then food.
      </p>

      <Card className="mt-6 text-center">
        <p className="text-xs font-semibold uppercase tracking-wide text-ink-mute">Balance</p>
        <p className="mt-1 text-4xl font-bold text-brand" aria-busy={loading}>
          {loading ? "…" : formatZar(balance)}
        </p>
        {active.length > 0 ? (
          <p className="mt-2 text-xs text-ink-soft">
            Next expiry:{" "}
            {active
              .map((e) => e.expiresAt)
              .filter(Boolean)
              .sort()[0]
              ? new Date(
                  active
                    .map((e) => e.expiresAt)
                    .filter(Boolean)
                    .sort()[0]!,
                ).toLocaleDateString()
              : "—"}
          </p>
        ) : null}
      </Card>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <h2 className="mt-8 text-lg font-semibold text-ink-deep">Earned</h2>
      <div className="mt-2 flex flex-col gap-2">
        {loading ? (
          <Card aria-busy={true}><SkeletonLine className="h-10 w-full" /></Card>
        ) : active.length === 0 ? (
          <EmptyCredits />
        ) : (
          active.map((e) => (
            <Card key={e.id} className="py-3">
              <div className="flex items-center justify-between">
                <div>
                  <p className="font-medium text-ink">{SOURCE_LABELS[e.source] ?? e.source}</p>
                  <p className="text-xs text-ink-soft">
                    {e.createdAt ? new Date(e.createdAt).toLocaleDateString() : ""}
                    {e.expiresAt ? ` · expires ${new Date(e.expiresAt).toLocaleDateString()}` : " · no expiry"}
                    {e.note ? ` — ${e.note}` : ""}
                  </p>
                </div>
                <Money cents={e.amountCents} className="text-green-700" />
              </div>
            </Card>
          ))
        )}
      </div>

      <h2 className="mt-8 text-lg font-semibold text-ink-deep">Used and expired</h2>
      <div className="mt-2 flex flex-col gap-2">
        {used.length === 0 ? (
          <Card><p className="text-sm text-ink-soft">Nothing spent yet — credits apply automatically at checkout.</p></Card>
        ) : (
          used.map((e) => (
            <Card key={e.id} className="py-3">
              <FeeLine label={SOURCE_LABELS[e.source] ?? e.source} cents={e.amountCents} />
              <p className="text-xs text-ink-mute">
                {e.createdAt ? new Date(e.createdAt).toLocaleDateString() : ""}
                {e.note ? ` — ${e.note}` : ""}
              </p>
            </Card>
          ))
        )}
      </div>
    </main>
  );
}
