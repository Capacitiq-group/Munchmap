import { useCallback, useEffect, useState } from "react";
import { Button, Card, Input, StatusBadge } from "@munchmap/ui";
import { abuseAppealsFn, type AbuseAppealRow } from "../server/data";
import { resolveAbuseAppealFn, type ActionResult } from "../server/actions";
import { currentStaffToken } from "../lib/auth";

/**
 * Abuse check appeals. Raw instrument fingerprints (HMAC over payment
 * details) are NEVER displayed — only the hmac_key_version, reason code
 * and coarse selectors, matching the platform's privacy rules.
 */
export function AbuseAppealsPage() {
  const [rows, setRows] = useState<AbuseAppealRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [results, setResults] = useState<Record<string, ActionResult>>({});
  const [loading, setLoading] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await abuseAppealsFn({ data: { token } });
      setRows(data.rows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function resolve(checkId: string, outcome: "upheld" | "rejected") {
    const token = currentStaffToken();
    if (!token) return;
    const result = await resolveAbuseAppealFn({
      data: { token, checkId, outcome, note: (notes[checkId] ?? "").trim() },
    });
    setResults((prev) => ({ ...prev, [checkId]: result }));
    if (result.ok) setRows((prev) => prev.filter((r) => r.id !== checkId));
  }

  return (
    <main className="mx-auto max-w-4xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Abuse appeals</h1>
      <p className="mt-1 text-sm text-stone-500">
        Appeals from users flagged by abuse checks (welcome credit / referral abuse). Fingerprints stay sealed; only
        key versions and reason codes are shown.
      </p>
      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      <div className="mt-5 flex flex-col gap-4">
        {rows.map((row) => (
          <Card key={row.id}>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="font-medium capitalize text-stone-800">
                  {row.subjectType.replace(/_/g, " ")} flag — appeal {row.appealStatus.replace(/_/g, " ")}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-sm text-stone-500">
                  <StatusBadge status={row.decision} />
                  <span>reason: <span className="font-mono">{row.reasonCode || "—"}</span></span>
                  <span>hmac key v{row.hmacKeyVersion}</span>
                  <span>
                    {row.paymentMethodType} via {row.paymentProvider}
                  </span>
                </div>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Input
                value={notes[row.id] ?? ""}
                onChange={(e) => setNotes((prev) => ({ ...prev, [row.id]: e.target.value }))}
                placeholder="Resolution note (required in practice)"
                className="max-w-xs flex-1"
                maxLength={500}
              />
              <Button variant="danger" onClick={() => void resolve(row.id, "upheld")}>
                Uphold flag
              </Button>
              <Button onClick={() => void resolve(row.id, "rejected")}>Reject appeal</Button>
              {(() => {
                const outcome = results[row.id];
                return outcome && !outcome.ok ? <span className="text-xs text-red-600">{outcome.message}</span> : null;
              })()}
            </div>
          </Card>
        ))}
        {rows.length === 0 && !loading && !error ? (
          <Card>
            <p className="text-sm text-stone-500">No appeals waiting for review.</p>
          </Card>
        ) : null}
      </div>
    </main>
  );
}
