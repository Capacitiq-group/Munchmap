/**
 * Staff management (iteration 6, new route /app/staff): the restaurant's
 * membership roster — role + status per member, invite by email, role
 * changes and removal (revoke).
 *
 * SERVER GUARDS: invite / role change / remove are owner-only (the server
 * fn re-checks membership.role); the last active owner can never be demoted
 * or revoked (last_owner error). The UI mirrors both, but the server is the
 * boundary.
 *
 * INVITE EMAIL: deferred (Resend-ready). The server creates the user
 * (account_type=restaurant, verified=false) + the membership row and returns
 * emailSent=false — the screen says so honestly, no pretend-email.
 */

import { useRouter } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { Button, Card, StatusBadge } from "@munchmap/ui";
import { changeMemberRoleFn, inviteMemberFn, removeMemberFn, staffListFn } from "../../server/staff.js";
import { buildInvitePayload } from "../../lib/staff-logic.js";
import { describeError } from "./orders.js";
import { SESSION_EXPIRED_MESSAGE, isSessionExpiredCode } from "../../lib/routing.js";
import type { FnResult, InviteMemberDto, RemoveMemberDto, StaffListDto } from "../../lib/api-types.js";

const ROLE_OPTIONS = ["owner", "manager", "staff"] as const;

export function StaffScreen({ initial }: { initial: StaffListDto | null }) {
  const router = useRouter();
  const refresh = () => void router.invalidate();

  const [members, setMembers] = useState(initial?.members ?? []);
  const selfMemberId = initial?.selfMemberId ?? null;

  const [email, setEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"manager" | "staff">("staff");
  const [inviting, setInviting] = useState(false);
  const [inviteError, setInviteError] = useState<string | null>(null);
  const [inviteNotice, setInviteNotice] = useState<string | null>(null);

  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [rowError, setRowError] = useState<string | null>(null);
  const [rowNotice, setRowNotice] = useState<string | null>(null);
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);

  // Keep the roster fresh without a blocking loader round-trip.
  useEffect(() => {
    let cancelled = false;
    staffListFn().then((result) => {
      if (!cancelled && result.ok) setMembers(result.data.members);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function handleInvite(event: React.FormEvent) {
    event.preventDefault();
    setInviteError(null);
    setInviteNotice(null);
    const built = buildInvitePayload({ email, role: inviteRole });
    if (!built.ok) {
      setInviteError(built.error);
      return;
    }
    setInviting(true);
    const result: FnResult<InviteMemberDto> = await inviteMemberFn({ data: built.payload });
    setInviting(false);
    if (!result.ok) {
      setInviteError(
        isSessionExpiredCode(result.error.code) ? SESSION_EXPIRED_MESSAGE : describeError(result.error),
      );
      return;
    }
    setEmail("");
    setInviteNotice(
      result.data.emailSent
        ? `${result.data.email} invited as ${result.data.role} — claim email sent.`
        : `${result.data.email} added as ${result.data.role}. The invite email is deferred (Resend-ready) — share this portal's sign-up/reset link with them for now.`,
    );
    refresh();
  }

  async function handleRoleChange(memberId: string, role: string) {
    setRowError(null);
    setRowNotice(null);
    setBusyMemberId(memberId);
    const result = await changeMemberRoleFn({ data: { memberId, role } });
    setBusyMemberId(null);
    if (!result.ok) {
      setRowError(describeError(result.error));
      return;
    }
    setMembers((current) => current.map((m) => (m.id === memberId ? { ...m, role: result.data.role } : m)));
    setRowNotice(`Role updated to ${role}.`);
    refresh();
  }

  async function handleRemove(memberId: string) {
    setRowError(null);
    setRowNotice(null);
    setBusyMemberId(memberId);
    const result: FnResult<RemoveMemberDto> = await removeMemberFn({ data: { memberId } });
    setBusyMemberId(null);
    setConfirmRemoveId(null);
    if (!result.ok) {
      setRowError(describeError(result.error));
      return;
    }
    setMembers((current) => current.map((m) => (m.id === memberId ? { ...m, status: "revoked" } : m)));
    setRowNotice("Member revoked — they lose portal access immediately.");
    refresh();
  }

  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Staff</h1>
      <p className="mt-1 text-sm text-stone-500 dark:text-stone-400">
        {initial?.restaurantName ? `${initial.restaurantName} team` : "Team"} — owners manage everything, managers
        run service, staff work the floor.
      </p>

      {/* invite */}
      <Card className="mt-6 dark:border-stone-800 dark:bg-stone-900">
        <h2 className="text-base font-semibold text-stone-900 dark:text-stone-100">Invite a team member</h2>
        <form onSubmit={(event) => void handleInvite(event)} className="mt-3 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Email</span>
            <input
              type="email"
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              placeholder="chef@restaurant.co.za"
              className="w-64 rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            />
          </label>
          <label className="text-sm">
            <span className="mb-1 block font-medium text-stone-600 dark:text-stone-300">Starts as</span>
            <select
              value={inviteRole}
              onChange={(event) => setInviteRole(event.target.value === "manager" ? "manager" : "staff")}
              className="rounded-lg border border-stone-300 px-3 py-2 text-sm dark:border-stone-600 dark:bg-stone-800"
            >
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
            </select>
          </label>
          <Button type="submit" disabled={inviting}>
            {inviting ? "Inviting…" : "Invite"}
          </Button>
        </form>
        <p className="mt-2 text-xs text-stone-400">
          New members start as staff or manager — owner is granted by promoting an existing member. The invite email
          is deferred (Resend-ready): the account is created unverified and no email goes out in this build.
        </p>
        {inviteError ? <p className="mt-2 text-sm text-red-600">{inviteError}</p> : null}
        {inviteNotice ? (
          <p className="mt-2 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
            {inviteNotice}
          </p>
        ) : null}
      </Card>

      {rowError ? (
        <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
          {rowError}
        </p>
      ) : null}
      {rowNotice ? (
        <p className="mt-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-200">
          {rowNotice}
        </p>
      ) : null}

      {/* roster */}
      <Card className="mt-4 overflow-x-auto dark:border-stone-800 dark:bg-stone-900">
        {members.length === 0 ? (
          <p className="py-6 text-center text-sm text-stone-500 dark:text-stone-400">
            No team members yet — invite the first one above.
          </p>
        ) : (
          <table className="w-full text-left text-sm">
            <thead>
              <tr className="border-b border-stone-200 text-xs uppercase tracking-wide text-stone-500 dark:border-stone-700 dark:text-stone-400">
                <th className="py-2 pr-4 font-medium">Member</th>
                <th className="py-2 pr-4 font-medium">Role</th>
                <th className="py-2 pr-4 font-medium">Status</th>
                <th className="py-2 font-medium">Actions</th>
              </tr>
            </thead>
            <tbody>
              {members.map((member) => (
                <tr key={member.id} className="border-b border-stone-100 last:border-0 dark:border-stone-800">
                  <td className="py-2 pr-4">
                    <p className="text-stone-800 dark:text-stone-100">
                      {member.name || member.email.split("@")[0] || "—"}
                      {member.id === selfMemberId ? (
                        <span className="ml-2 rounded-full bg-stone-200 px-1.5 py-0.5 text-[10px] font-medium uppercase text-stone-600 dark:bg-stone-700 dark:text-stone-300">
                          you
                        </span>
                      ) : null}
                    </p>
                    <p className="text-xs text-stone-400">{member.email}</p>
                    {!member.verified ? (
                      <p className="text-[10px] uppercase tracking-wide text-amber-600">email not verified</p>
                    ) : null}
                  </td>
                  <td className="py-2 pr-4">
                    <select
                      value={member.role}
                      aria-label={`Role for ${member.email}`}
                      disabled={busyMemberId !== null}
                      onChange={(event) => void handleRoleChange(member.id, event.target.value)}
                      className="rounded-lg border border-stone-300 px-2 py-1 text-sm dark:border-stone-600 dark:bg-stone-800"
                    >
                      {ROLE_OPTIONS.map((role) => (
                        <option key={role} value={role}>
                          {role}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="py-2 pr-4">
                    <StatusBadge status={member.status} />
                  </td>
                  <td className="py-2">
                    {member.status === "revoked" ? (
                      <span className="text-xs text-stone-400">Revoked — access removed</span>
                    ) : confirmRemoveId === member.id ? (
                      <span className="flex items-center gap-2">
                        <button
                          type="button"
                          disabled={busyMemberId !== null}
                          className="rounded-lg border border-red-300 px-2 py-1 text-xs font-medium text-red-700 hover:bg-red-50 disabled:opacity-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-900/30"
                          onClick={() => void handleRemove(member.id)}
                        >
                          {busyMemberId === member.id ? "Removing…" : "Confirm remove"}
                        </button>
                        <button
                          type="button"
                          className="rounded-lg px-2 py-1 text-xs text-stone-500 underline decoration-dotted"
                          onClick={() => setConfirmRemoveId(null)}
                        >
                          Keep
                        </button>
                      </span>
                    ) : (
                      <button
                        type="button"
                        disabled={busyMemberId !== null}
                        className="rounded-lg border border-stone-300 px-2 py-1 text-xs font-medium text-stone-700 hover:bg-stone-100 disabled:opacity-50 dark:border-stone-600 dark:text-stone-200 dark:hover:bg-stone-800"
                        onClick={() => setConfirmRemoveId(member.id)}
                      >
                        Remove
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        <p className="mt-3 text-xs text-stone-400">
          Owner-only actions are enforced server-side. The last active owner can't be demoted or removed — promote
          another owner first. Removal revokes access; the history is kept.
        </p>
      </Card>
    </section>
  );
}

export function StaffScreenFallback() {
  return (
    <section>
      <h1 className="text-xl font-semibold text-stone-900 dark:text-stone-100">Staff</h1>
      <p className="mt-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-900/30 dark:text-red-200">
        The team list could not be loaded — refresh the page.
      </p>
    </section>
  );
}
