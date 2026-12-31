/**
 * Staff-management logic (iteration 6): last-active-owner guard and the
 * invite payload builder. Pure functions — unit-tested in
 * src/lib/__tests__/staff-logic.test.ts.
 *
 * The server functions in src/server/staff.ts re-run every check against the
 * live membership rows AFTER the session + membership guard; these helpers
 * are the shared vocabulary + the client-side pre-checks.
 */

export const RESTAURANT_ROLES = ["owner", "manager", "staff"] as const;
export type RestaurantRole = (typeof RESTAURANT_ROLES)[number];

/** Invites never create owners directly — promotion to owner is a role change. */
export const INVITE_ROLES = ["manager", "staff"] as const;
export type InviteRole = (typeof INVITE_ROLES)[number];

export interface MemberLike {
  id: string;
  role: string;
  status: string;
}

export type StaffGuardResult = { ok: true } | { ok: false; code: "last_owner" | "unknown_member" };

/** Number of members currently holding an active owner membership. */
export function countActiveOwners(members: MemberLike[]): number {
  return members.filter((m) => m.role === "owner" && m.status === "active").length;
}

/**
 * The last-owner guard: the last active owner can never be demoted to a
 * lower role nor removed (revoked) — every restaurant keeps at least one
 * active owner.
 */
export function canDemoteMember(members: MemberLike[], memberId: string, nextRole: string): StaffGuardResult {
  const member = members.find((m) => m.id === memberId);
  if (!member) return { ok: false, code: "unknown_member" };
  const isOwnerToBe = member.role === "owner" && member.status === "active" && nextRole !== "owner";
  if (!isOwnerToBe) return { ok: true };
  return countActiveOwners(members) > 1 ? { ok: true } : { ok: false, code: "last_owner" };
}

/** Removing (revoking) an active owner is blocked when they are the last one. */
export function canRemoveMember(members: MemberLike[], memberId: string): StaffGuardResult {
  const member = members.find((m) => m.id === memberId);
  if (!member) return { ok: false, code: "unknown_member" };
  const isActiveOwner = member.role === "owner" && member.status === "active";
  if (!isActiveOwner) return { ok: true };
  return countActiveOwners(members) > 1 ? { ok: true } : { ok: false, code: "last_owner" };
}

export type InviteBuildResult =
  | { ok: true; payload: { email: string; role: InviteRole } }
  | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Builds the invite payload: lower-cases the email, restricts the role to
 * manager|staff and validates the address shape. The invite EMAIL itself is
 * deferred (Resend-ready) — this payload is what the server fn consumes.
 */
export function buildInvitePayload(input: { email: string; role: string }): InviteBuildResult {
  const email = String(input.email ?? "").trim().toLowerCase();
  if (!EMAIL_RE.test(email) || email.length > 255) {
    return { ok: false, error: "Enter a valid email address." };
  }
  const role = String(input.role ?? "");
  if (!(INVITE_ROLES as readonly string[]).includes(role)) {
    return { ok: false, error: "New members start as manager or staff." };
  }
  return { ok: true, payload: { email, role: role as InviteRole } };
}
