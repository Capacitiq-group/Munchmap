/**
 * Founding 30 panel (iteration-15 §15): participation status, slot,
 * phase checklist, toolkit, day-30 conversion (explicit Starter activation —
 * no auto-charge, 12-month price lock).
 */
import { Card } from "@numo/ui";

export function FoundingScreen({ founding }: { founding: { slot?: number; status?: string; phase?: number; priceLockedUntil?: string } | null }) {
  const status = founding?.status ?? "not_participating";
  if (status === "not_participating") {
    return (
      <div className="px-4 py-6" data-testid="founding">
        <h1 className="font-display text-2xl text-ink">Founding 30</h1>
        <p className="mt-2 text-sm text-ink-soft">This restaurant is not part of the Founding 30 programme.</p>
      </div>
    );
  }
  return (
    <div className="px-4 py-6" data-testid="founding">
      <h1 className="font-display text-2xl text-ink">Founding 30</h1>
      <div className="mt-3 grid gap-3 sm:grid-cols-3">
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Slot</p><p className="mt-1 font-display text-2xl text-ink tabular">#{founding?.slot ?? "—"}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Status</p><p className="mt-1 font-semibold text-ink">{status}</p></Card>
        <Card className="p-4"><p className="text-xs uppercase tracking-wide text-ink-mute">Price lock</p><p className="mt-1 text-sm text-ink-soft">{founding?.priceLockedUntil ? `R399 locked until ${new Date(founding.priceLockedUntil).toLocaleDateString()}` : "—"}</p></Card>
      </div>
      <Card className="mt-4 p-4">
        <h2 className="font-semibold text-ink">Day-30 conversion</h2>
        <p className="mt-1 text-sm text-ink-soft">
          Activation is explicit: you choose to start the R399/month Starter subscription on day 30 —
          nothing is charged automatically, and the founding price stays locked for 12 months.
        </p>
        <ButtonLink />
      </Card>
    </div>
  );
}

function ButtonLink() {
  return (
    <a href="/app/billing" className="mt-3 inline-block rounded-full bg-brand px-4 py-2 text-sm font-bold text-white hover:bg-brand-dark">
      Review Starter plan
    </a>
  );
}
