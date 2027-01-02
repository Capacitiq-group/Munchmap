/**
 * Staff management server functions (iteration 6): the /app/staff screen's
 * backend — member list, invite by email, role change, remove (revoke).
 *
 * Auth model: restaurant_members has createRule/updateRule/deleteRule = null
 * and its list/view rules only show YOUR OWN row, so everything here runs on
 * the superuser client strictly AFTER requireMembership() (session cookie →
 * membership). Owner-only actions (invite, role change, remove) re-check
 * membership.role server-side — the UI hiding the buttons is UX only.
 *
 * Self-protection: the LAST ACTIVE OWNER can never be demoted or revoked —
 * the shared guard lives in lib/staff-logic.ts (unit-tested) and is re-run
 * here against the live rows.
 *
 * INVITE EMAIL (iteration-7 §6): the invited user is created with
 * account_type=restaurant + verified=false and a random password they don't
 * know. The claim link is a single-use reset token valid 24h (HMAC-signed,
 * bound to the account's updated timestamp). emailSent=false when Resend is
 * not configured — the UI shows a note.
 * always false, honestly).
 */

import { createServerFn } from "@tanstack/react-start";
import { PB_COLLECTIONS } from "@numo/types";
import { requireCapability, GuardError, fnError, fnOk, requireMembership, str, toFnError } from "./fn-kit.js";
import {
  buildInvitePayload,
  canDemoteMember,
  canRemoveMember,
  RESTAURANT_ROLES,
  type MemberLike,
} from "../lib/staff-logic.js";
import type {
  ChangeMemberRoleDto,
  FnResult,
  InviteMemberDto,
  RemoveMemberDto,
  StaffListDto,
  StaffMemberDto,
} from "../lib/api-types.js";

const INVITE_PASSWORD_LENGTH = 24;
const INVITE_PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

function randomPassword(length = INVITE_PASSWORD_LENGTH): string {
  let out = "";
  for (let i = 0; i < length; i += 1) {
    out += INVITE_PASSWORD_ALPHABET[Math.floor(Math.random() * INVITE_PASSWORD_ALPHABET.length)];
  }
  return out;
}

async function loadMembers(guard: Awaited<ReturnType<typeof requireMembership>>): Promise<StaffMemberDto[]> {
  const rows = await guard.suPb
    .collection(PB_COLLECTIONS.restaurantMembers)
    .getFullList({
      filter: `restaurant = "${guard.restaurantId}"`,
      expand: "user",
      sort: "created",
      requestKey: null,
    });
  return rows.map((row) => {
    const r = row as unknown as Record<string, unknown>;
    const expand = (r.expand ?? null) as Record<string, unknown> | null;
    const user = (expand?.user ?? null) as Record<string, unknown> | null;
    return {
      id: row.id,
      userId: str(r, "user"),
      email: user ? str(user, "email") : "",
      name: user ? str(user, "name") : "",
      role: str(r, "role"),
      status: str(r, "status"),
      verified: user ? user.verified === true : false,
    };
  });
}

export const staffListFn = createServerFn({ method: "GET" }).handler(
  async (): Promise<FnResult<StaffListDto>> => {
    try {
      const guard = await requireCapability("staff");
      const members = await loadMembers(guard);
      // The signed-in member's own row (for "you" marking in the UI).
      const self = await guard.suPb
        .collection(PB_COLLECTIONS.restaurantMembers)
        .getFirstListItem(`restaurant = "${guard.restaurantId}" && user = "${guard.userId}"`, {
          requestKey: null,
        })
        .catch(() => null);
      return fnOk({
        members,
        selfMemberId: self?.id ?? null,
        restaurantName: guard.membership.name,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  },
);

function ownerGuard(guard: Awaited<ReturnType<typeof requireMembership>>): FnResult<never> | null {
  if (guard.membership.role !== "owner") {
    return fnError("forbidden", { role: "Only owners can manage the team." });
  }
  return null;
}

export const inviteMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { email: string; role: string })
  .handler(async ({ data }): Promise<FnResult<InviteMemberDto>> => {
    try {
      const guard = await requireCapability("staff");
      const denied = ownerGuard(guard);
      if (denied) return denied;

      const built = buildInvitePayload(data);
      if (!built.ok) {
        return fnError("invalid_input", { email: built.error });
      }
      const { email, role } = built.payload;

      const existingUsers = await guard.suPb
        .collection(PB_COLLECTIONS.users)
        .getList(1, 1, { filter: `email = "${email.replace(/["\\]/g, "")}"`, requestKey: null });

      let userId: string;
      const existingUser = existingUsers.items[0];
      if (existingUser) {
        // Existing NUMO account — link a membership instead of creating a
        // duplicate user. They keep their own password/verification state.
        userId = existingUser.id;
      } else {
        // Random password the invitee never sees — claiming the account will
        // go through password reset once the invite email ships (deferred).
        const tempPassword = randomPassword();
        const created = await guard.suPb.collection(PB_COLLECTIONS.users).create({
          email,
          password: tempPassword,
          passwordConfirm: tempPassword,
          name: (email.split("@")[0] ?? "").slice(0, 120),
          account_type: "restaurant",
          emailVisibility: false,
          verified: false,
        });
        userId = created.id;
      }

      const alreadyMember = await guard.suPb
        .collection(PB_COLLECTIONS.restaurantMembers)
        .getFirstListItem(`restaurant = "${guard.restaurantId}" && user = "${userId}"`, { requestKey: null })
        .catch(() => null);
      if (alreadyMember) {
        return fnError("invalid_input", {
          email: "That person is already on this restaurant's team.",
        });
      }

      const membership = await guard.suPb.collection(PB_COLLECTIONS.restaurantMembers).create({
        restaurant: guard.restaurantId,
        user: userId,
        role,
        status: "active",
      });

      // Invite email for NEW users only (existing accounts already have a
      // password). Uses the portal's reset-password route with a 24h token.
      let emailSent = false;
      if (!existingUser) {
        const { sendEmail, getResendConfig, createEmailToken, RESET_TTL_MS, getSessionSecret } = await import("@numo/api");
        const userRow = await guard.suPb.collection(PB_COLLECTIONS.users).getOne(userId, { requestKey: null });
        const claimToken = createEmailToken(getSessionSecret(), "reset_password", userId, RESET_TTL_MS, String(userRow.updated));
        const origin = process.env.PUBLIC_APP_URL ?? "http://localhost:3001";
        const claimLink = `${origin}/auth/reset-password?token=${encodeURIComponent(claimToken)}`;
        const result = await sendEmail(getResendConfig(), {
          to: email,
          subject: "You have been added to a NUMO restaurant team",
          html: `<p>You have been added as ${role} of a restaurant on NUMO.</p><p><a href="${claimLink}">Set your password and claim your account</a></p><p>This link works for 24 hours and can be used once.</p>`,
          text: `Claim your NUMO account: ${claimLink} (valid 24 hours)`,
        });
        emailSent = result.ok;
        if (!result.ok) {
          console.error(`[staff-invite] email skipped or failed (${result.reason}) — claim link: ${claimLink}`);
        }
      }
      return fnOk({
        invited: true,
        emailSent,
        memberId: membership.id,
        email,
        role,
      });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const changeMemberRoleFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { memberId: string; role: string })
  .handler(async ({ data }): Promise<FnResult<ChangeMemberRoleDto>> => {
    try {
      const guard = await requireCapability("staff");
      const denied = ownerGuard(guard);
      if (denied) return denied;

      const role = str(data as unknown as Record<string, unknown>, "role");
      if (!(RESTAURANT_ROLES as readonly string[]).includes(role)) {
        return fnError("invalid_input", { role: "Role must be owner, manager or staff." });
      }

      const members: MemberLike[] = (await loadMembers(guard)).map((m) => ({
        id: m.id,
        role: m.role,
        status: m.status,
      }));
      const guardCheck = canDemoteMember(members, data.memberId, role);
      if (!guardCheck.ok) {
        if (guardCheck.code === "unknown_member") {
          return fnError("not_found", { member: "That member doesn't exist on your team." });
        }
        return fnError("last_owner", {
          role: "You can't demote the last active owner — promote another owner first.",
        });
      }

      try {
        await guard.suPb
          .collection(PB_COLLECTIONS.restaurantMembers)
          .update(data.memberId, { role });
      } catch (error) {
        if ((error as { status?: number }).status === 404) {
          return fnError("not_found", { member: "That member doesn't exist on your team." });
        }
        return await toFnError(error);
      }
      return fnOk({ updated: true, memberId: data.memberId, role });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });

export const removeMemberFn = createServerFn({ method: "POST" })
  .validator((input: unknown) => input as { memberId: string })
  .handler(async ({ data }): Promise<FnResult<RemoveMemberDto>> => {
    try {
      const guard = await requireCapability("staff");
      const denied = ownerGuard(guard);
      if (denied) return denied;

      const members: MemberLike[] = (await loadMembers(guard)).map((m) => ({
        id: m.id,
        role: m.role,
        status: m.status,
      }));
      const guardCheck = canRemoveMember(members, data.memberId);
      if (!guardCheck.ok) {
        if (guardCheck.code === "unknown_member") {
          return fnError("not_found", { member: "That member doesn't exist on your team." });
        }
        return fnError("last_owner", {
          member: "You can't remove the last active owner — promote another owner first.",
        });
      }

      // Removal = revoke (status), never a row delete — history stays intact
      // and the audit trail keeps meaning.
      try {
        await guard.suPb
          .collection(PB_COLLECTIONS.restaurantMembers)
          .update(data.memberId, { status: "revoked" });
      } catch (error) {
        if ((error as { status?: number }).status === 404) {
          return fnError("not_found", { member: "That member doesn't exist on your team." });
        }
        return await toFnError(error);
      }
      return fnOk({ updated: true, memberId: data.memberId, status: "revoked" });
    } catch (error) {
      if (error instanceof GuardError) return fnError(error.code, error.details);
      return await toFnError(error);
    }
  });
