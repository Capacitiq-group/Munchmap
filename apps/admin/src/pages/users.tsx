/**
 * User management (iteration 6 §4). Lists users with email-substring
 * search, a per-user activity summary, and suspend/reinstate actions.
 *
 * SUSPENSION LIMITATION (documented honestly): the users collection has NO
 * suspended field (checked against the schema — we do NOT add one from the
 * admin app). Suspension is therefore RECORDED as admin_audit_log entries
 * (user_suspended / user_reinstated, both audited) and the "SUSPENDED
 * (audit)" badge is DERIVED from those audit rows by
 * deriveSuspensionState(). This records intent and history, but does NOT
 * enforce anything: login rejection / order gating is deferred until a real
 * suspended field exists in the schema (server-side concern).
 */
import { useCallback, useEffect, useState } from "react";
import { Button, Card, Field, Input, StatusBadge } from "@numo/ui";
import { humanizeAuditAction } from "../lib/audit";
import { currentStaffToken, useStaffAuth } from "../lib/auth";
import { userActivityFn, usersListFn, type UserRow } from "../server/data";
import { reinstateUserFn, suspendUserFn, type ActionResult } from "../server/actions";
import {
  ActionOutcome,
  EmptyState,
  SignInPrompt,
  TableSkeleton,
  useStaffErrorRedirect,
} from "../components/staff-ui";

function fmtDateTime(iso: string): string {
  return iso ? new Date(iso).toLocaleString() : "—";
}

function SuspendedBadge({ suspended }: { suspended: boolean }) {
  return suspended ? (
    <span className="inline-flex items-center rounded-full bg-red-100 px-2.5 py-0.5 text-xs font-medium text-red-800">
      SUSPENDED (audit)
    </span>
  ) : (
    <span className="inline-flex items-center rounded-full bg-green-100 px-2.5 py-0.5 text-xs font-medium text-green-800">
      active
    </span>
  );
}

function UserDetail({ row, onClose }: { row: UserRow; onClose: () => void }) {
  const onStaffError = useStaffErrorRedirect();
  const [data, setData] = useState<Awaited<ReturnType<typeof userActivityFn>> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reason, setReason] = useState("");
  const [result, setResult] = useState<ActionResult | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    try {
      setData(await userActivityFn({ data: { token, userId: row.id } }));
      setError(null);
    } catch (err) {
      if (!onStaffError(err)) setError(err instanceof Error ? err.message : String(err));
    }
  }, [row.id, onStaffError]);

  useEffect(() => {
    void load();
  }, [load]);

  async function act(kind: "suspend" | "reinstate") {
    const token = currentStaffToken();
    if (!token) return;
    if (!reason.trim()) {
      setResult({ ok: false, code: "reason_required", message: "A reason is required — it is written to the audit log." });
      return;
    }
    setBusy(true);
    try {
      const input = { token, userId: row.id, reason: reason.trim() };
      const outcome =
        kind === "suspend"
          ? await suspendUserFn({ data: input })
          : await reinstateUserFn({ data: input });
      setResult(outcome);
      if (outcome.ok) {
        setReason("");
        await load();
      }
    } catch (err) {
      setResult({ ok: false, code: "action_failed", message: err instanceof Error ? err.message : String(err) });
    } finally {
      setBusy(false);
    }
  }

  return (
    <Card className="border-[#FF4000]/40">
      <div className="flex items-center justify-between">
        <h2 className="font-semibold text-stone-800">
          {data?.user.name || row.name || "—"} <span className="text-sm font-normal text-stone-500">{row.email}</span>
        </h2>
        <Button variant="ghost" onClick={onClose}>
          Close
        </Button>
      </div>
      {error ? <p className="mt-2 text-sm text-red-600">{error}</p> : null}
      {!data ? (
        <div className="mt-3">
          <TableSkeleton rows={3} cols={3} />
        </div>
      ) : (
        <>
          <dl className="mt-3 grid grid-cols-2 gap-x-6 gap-y-2 text-sm sm:grid-cols-4">
            <dt className="text-stone-500">Account type</dt>
            <dd className="text-stone-800">{data.user.accountType}</dd>
            <dt className="text-stone-500">Verified</dt>
            <dd className="text-stone-800">{data.user.verified ? "Yes" : "No"}</dd>
            <dt className="text-stone-500">Created</dt>
            <dd className="text-stone-800">{fmtDateTime(data.user.createdAt)}</dd>
            <dt className="text-stone-500">Email prefs</dt>
            <dd className="text-stone-800">
              order updates {data.user.emailOrderUpdates ? "on" : "off"} · promotions{" "}
              {data.user.emailPromotions ? "on" : "off"}
            </dd>
            <dt className="text-stone-500">Orders</dt>
            <dd className="text-stone-800">{data.activity.ordersCount}</dd>
            <dt className="text-stone-500">Reviews</dt>
            <dd className="text-stone-800">{data.activity.reviewsCount}</dd>
            <dt className="text-stone-500">Saved addresses</dt>
            <dd className="text-stone-800">{data.activity.addressesCount}</dd>
            <dt className="text-stone-500">Support tickets</dt>
            <dd className="text-stone-800">{data.activity.ticketsCount}</dd>
          </dl>

          <h3 className="mt-4 text-sm font-semibold text-stone-700">Restaurant memberships</h3>
          {data.activity.memberships.length === 0 ? (
            <p className="mt-1 text-xs text-stone-400">No restaurant_members rows.</p>
          ) : (
            <ul className="mt-1 flex flex-col gap-1 text-sm">
              {data.activity.memberships.map((m, i) => (
                <li key={i} className="text-stone-700">
                  {m.restaurantName} — <span className="capitalize">{m.role}</span> (<StatusBadge status={m.status} />)
                </li>
              ))}
            </ul>
          )}

          <h3 className="mt-4 text-sm font-semibold text-stone-700">Suspension (audit-derived)</h3>
          <p className="mt-1 text-xs text-stone-500">
            users has no suspended field — suspension is recorded in admin_audit_log only. Enforcement (login
            rejection) is deferred until a real field exists; the badge below is informational.
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <SuspendedBadge suspended={data.suspension?.suspended ?? false} />
            {data.suspension ? (
              <span className="text-xs text-stone-500">
                last action {humanizeAuditAction(data.suspension.lastAction)} at{" "}
                {fmtDateTime(data.suspension.changedAt)}
              </span>
            ) : (
              <span className="text-xs text-stone-500">no suspension history</span>
            )}
          </div>
          {data.user.accountType === "staff" ? (
            <p className="mt-2 text-xs text-stone-500">Staff accounts cannot be suspended from this console.</p>
          ) : (
            <div className="mt-3">
              <Field label="Reason (required — written to admin_audit_log)">
                <Input
                  value={reason}
                  onChange={(e) => setReason(e.target.value)}
                  placeholder="e.g. Repeated fraudulent orders under investigation"
                  maxLength={500}
                />
              </Field>
              <div className="mt-2 flex gap-2">
                <Button variant="danger" disabled={busy || !reason.trim()} onClick={() => void act("suspend")}>
                  Suspend account (audit)
                </Button>
                <Button variant="secondary" disabled={busy || !reason.trim()} onClick={() => void act("reinstate")}>
                  Reinstate account (audit)
                </Button>
              </div>
              <div className="mt-2">
                <ActionOutcome
                  result={result}
                  okMessage="Recorded in the audit log — see the limitation note above (no login enforcement yet)."
                />
              </div>
            </div>
          )}

          <h3 className="mt-4 text-sm font-semibold text-stone-700">Audit trail for this user</h3>
          {data.auditLog.length === 0 ? (
            <p className="mt-1 text-xs text-stone-400">No audit entries target this user.</p>
          ) : (
            <ul className="mt-2 flex flex-col gap-2">
              {data.auditLog.map((entry) => (
                <li key={entry.id} className="rounded-lg border border-stone-200 bg-stone-50 px-3 py-2 text-xs">
                  <span className="font-medium text-stone-700">{humanizeAuditAction(entry.action)}</span>
                  <span className="text-stone-500"> — {fmtDateTime(entry.createdAt)} by {entry.actorEmail || "staff"}</span>
                  <p className="mt-1 text-stone-700">{entry.reason}</p>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </Card>
  );
}

export function UsersPage() {
  const { user } = useStaffAuth();
  const onStaffError = useStaffErrorRedirect();
  const [searchInput, setSearchInput] = useState("");
  const [activeSearch, setActiveSearch] = useState("");
  const [rows, setRows] = useState<UserRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [openUserId, setOpenUserId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const token = currentStaffToken();
    if (!token) return;
    setLoading(true);
    try {
      const data = await usersListFn({ data: { token, search: activeSearch || undefined } });
      setRows(data.rows);
      setError(null);
    } catch (err) {
      if (!onStaffError(err)) setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [activeSearch, onStaffError]);

  useEffect(() => {
    if (user) void load();
  }, [user, load]);

  if (!user) {
    return <SignInPrompt title="Staff sign-in required for user management" />;
  }

  return (
    <main className="mx-auto max-w-6xl px-4 py-8">
      <h1 className="text-2xl font-bold text-stone-800">Users</h1>
      <p className="mt-1 text-sm text-stone-500">
        All accounts (customers, restaurant owners, staff) with email search and activity summaries. Suspension is
        audit-only — see the limitation note on each user: users has no suspended field, so there is no login
        enforcement yet.
      </p>

      <form
        className="mt-4 flex items-end gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          setActiveSearch(searchInput.trim());
        }}
      >
        <Field label="Search by email substring">
          <Input
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="e.g. @example.com"
            className="w-72"
            maxLength={100}
          />
        </Field>
        <Button type="submit" disabled={loading && activeSearch === searchInput.trim()}>
          Search
        </Button>
        {activeSearch ? (
          <Button
            type="button"
            variant="ghost"
            onClick={() => {
              setSearchInput("");
              setActiveSearch("");
            }}
          >
            Clear
          </Button>
        ) : null}
      </form>

      {error ? <p className="mt-3 text-sm text-red-600">{error}</p> : null}

      {loading && rows.length === 0 ? (
        <div className="mt-4">
          <TableSkeleton rows={6} cols={6} />
        </div>
      ) : rows.length === 0 && !loading && !error ? (
        <div className="mt-4">
          <EmptyState
            title={activeSearch ? `No users match “${activeSearch}”.` : "No users yet."}
            hint={activeSearch ? "Search matches a substring of the email (case-insensitive)." : undefined}
          />
        </div>
      ) : (
        <Card className="mt-4 overflow-x-auto p-0">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-left text-stone-500">
                <th className="px-4 py-3 font-medium">Email</th>
                <th className="px-4 py-3 font-medium">Name</th>
                <th className="px-4 py-3 font-medium">Type</th>
                <th className="px-4 py-3 font-medium">Verified</th>
                <th className="px-4 py-3 font-medium">Created</th>
                <th className="px-4 py-3 font-medium">State</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id} className="border-b border-stone-100 last:border-0 hover:bg-stone-50">
                  <td className="px-4 py-3">
                    <button
                      type="button"
                      onClick={() => setOpenUserId(openUserId === row.id ? null : row.id)}
                      className="text-left font-medium text-[#FF4000] hover:underline"
                    >
                      {row.email || "(no email)"}
                    </button>
                  </td>
                  <td className="px-4 py-3 text-stone-600">{row.name || "—"}</td>
                  <td className="px-4 py-3">
                    <StatusBadge status={row.accountType} />
                  </td>
                  <td className="px-4 py-3 text-stone-600">{row.verified ? "Yes" : "No"}</td>
                  <td className="px-4 py-3 text-stone-500">{fmtDateTime(row.createdAt)}</td>
                  <td className="px-4 py-3">
                    <SuspendedBadge suspended={row.suspension?.suspended ?? false} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {loading ? <p className="px-4 py-2 text-xs text-amber-700">Loading…</p> : null}
        </Card>
      )}

      {openUserId ? (
        <div className="mt-4">
          <UserDetail row={rows.find((r) => r.id === openUserId)!} onClose={() => setOpenUserId(null)} />
        </div>
      ) : null}
    </main>
  );
}
