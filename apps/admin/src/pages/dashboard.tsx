import { useCallback, useEffect, useState } from "react";
import { Link } from "@tanstack/react-router";
import { Card, StatusBadge } from "@numo/ui";
import { verificationQueueFn, type VerificationQueueRow } from "../server/data";
import { currentStaffToken, useStaffAuth } from "../lib/auth";

const STATUS_TABS = [
  { value: "pending_review", label: "Pending review" },
  { value: "in_progress", label: "In progress" },
  { value: "not_started", label: "Not started" },
  { value: "approved", label: "Approved" },
  { value: "rejected", label: "Rejected" },
  { value: "suspended", label: "Suspended" },
  { value: "all", label: "All" },
] as const;

function Flag({ on, label }: { on: boolean; label: string }) {
  return (
    <span
      className={`inline-flex items-center rounded px-1.5 py-0.5 text-xs font-medium ${
        on ? "bg-green-100 text-green-800" : "bg-stone-100 text-stone-400 line-through"
      }`}
    >
      {label}
    </span>
  );
}

export function DashboardPage() {
  const { user } = useStaffAuth();
  const [status, setStatus] = useState<string>("pending_review");
  const [rows, setRows] = useState<VerificationQueueRow[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const load = useCallback(async (statusFilter: string) => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const result = await verificationQueueFn({
        data: { token, status: statusFilter as (typeof STATUS_TABS)[number]["value"] },
      });
      setRows(result.rows);
      setError(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (user) void load(status);
  }, [user, status, load]);

  if (!user) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <Card className="text-center">
          <h1 className="text-xl font-semibold text-stone-800">NUMO staff console</h1>
          <p className="mt-2 text-sm text-stone-500">Sign in to work the verification queue.</p>
          <Link to="/login" className="mt-4 inline-block text-sm font-medium text-[#FF4000] hover:underline">
            Go to sign-in
          </Link>
        </Card>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Verification queue</h1>
      <div className="mt-4 flex flex-wrap gap-2">
        {STATUS_TABS.map((tab) => (
          <button
            key={tab.value}
            type="button"
            onClick={() => setStatus(tab.value)}
            className={`rounded-full px-3 py-1.5 text-sm transition ${
              status === tab.value
                ? "bg-brand text-white"
                : "border border-stone-300 bg-white text-stone-700 hover:border-[#FF4000]"
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {error ? <p className="mt-4 text-sm text-red-600">{error}</p> : null}

      <Card className="mt-5 overflow-x-auto p-0">
        <table className="w-full text-sm">
          <thead>
            <tr className="border-b border-stone-200 text-left text-stone-500">
              <th className="px-4 py-3 font-medium">Restaurant</th>
              <th className="px-4 py-3 font-medium">City</th>
              <th className="px-4 py-3 font-medium">Status</th>
              <th className="px-4 py-3 font-medium">Verification</th>
              <th className="px-4 py-3 font-medium">Channels</th>
              <th className="px-4 py-3 font-medium">Cuisines</th>
              <th className="px-4 py-3 font-medium">Submitted</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => (
              <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                <td className="px-4 py-3">
                  <Link
                    to="/restaurants/$id"
                    params={{ id: row.id }}
                    className="font-medium text-[#FF4000] hover:underline"
                  >
                    {row.name}
                  </Link>
                </td>
                <td className="px-4 py-3 text-stone-600">{row.city || "—"}</td>
                <td className="px-4 py-3">
                  <StatusBadge status={row.status} />
                </td>
                <td className="px-4 py-3">
                  <StatusBadge status={row.verificationStatus} />
                </td>
                <td className="px-4 py-3">
                  <div className="flex flex-wrap gap-1">
                    <Flag on={row.deliveryEnabled} label="Delivery" />
                    <Flag on={row.collectionEnabled} label="Collection" />
                  </div>
                </td>
                <td className="px-4 py-3 text-stone-600">{row.cuisineCount}</td>
                <td className="px-4 py-3 text-stone-500">
                  {row.submittedAt ? new Date(row.submittedAt).toLocaleDateString() : "—"}
                </td>
              </tr>
            ))}
            {rows.length === 0 && !loading ? (
              <tr>
                <td colSpan={7} className="px-4 py-6 text-center text-stone-500">
                  No restaurants with this status.
                </td>
              </tr>
            ) : null}
          </tbody>
        </table>
      </Card>
      {loading ? <p className="mt-3 text-xs text-stone-400">Loading…</p> : null}
    </main>
  );
}
