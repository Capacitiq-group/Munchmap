import { describe, expect, it } from "vitest";
import {
  buildInvitePayload,
  canDemoteMember,
  canRemoveMember,
  countActiveOwners,
} from "../staff-logic.js";

const members = [
  { id: "m1", role: "owner", status: "active" },
  { id: "m2", role: "manager", status: "active" },
  { id: "m3", role: "staff", status: "active" },
  { id: "m4", role: "owner", status: "revoked" },
];

describe("last-active-owner guard", () => {
  it("counts only active owners", () => {
    expect(countActiveOwners(members)).toBe(1);
  });

  it("blocks demoting the last active owner", () => {
    expect(canDemoteMember(members, "m1", "manager")).toEqual({ ok: false, code: "last_owner" });
    expect(canDemoteMember(members, "m1", "staff")).toEqual({ ok: false, code: "last_owner" });
  });

  it("allows demoting an owner when another active owner exists", () => {
    const two = [...members, { id: "m5", role: "owner", status: "active" }];
    expect(canDemoteMember(two, "m1", "manager")).toEqual({ ok: true });
  });

  it("allows non-owner role changes and keeps owner→owner", () => {
    expect(canDemoteMember(members, "m2", "staff")).toEqual({ ok: true });
    expect(canDemoteMember(members, "m3", "manager")).toEqual({ ok: true });
    expect(canDemoteMember(members, "m1", "owner")).toEqual({ ok: true });
  });

  it("blocks removing the last active owner", () => {
    expect(canRemoveMember(members, "m1")).toEqual({ ok: false, code: "last_owner" });
  });

  it("allows removing staff and non-active members", () => {
    expect(canRemoveMember(members, "m3")).toEqual({ ok: true });
    expect(canRemoveMember(members, "m4")).toEqual({ ok: true }); // already revoked
  });

  it("reports unknown members", () => {
    expect(canDemoteMember(members, "nope", "staff")).toEqual({ ok: false, code: "unknown_member" });
    expect(canRemoveMember(members, "nope")).toEqual({ ok: false, code: "unknown_member" });
  });
});

describe("invite payload builder", () => {
  it("normalises the email and accepts manager/staff roles", () => {
    expect(buildInvitePayload({ email: " Chef@Example.CO.ZA ", role: "staff" })).toEqual({
      ok: true,
      payload: { email: "chef@example.co.za", role: "staff" },
    });
    expect(buildInvitePayload({ email: "a@b.co", role: "manager" }).ok).toBe(true);
  });

  it("refuses to invite owners directly", () => {
    const result = buildInvitePayload({ email: "a@b.co", role: "owner" });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("manager or staff");
  });

  it("rejects malformed emails", () => {
    expect(buildInvitePayload({ email: "not-an-email", role: "staff" }).ok).toBe(false);
    expect(buildInvitePayload({ email: "", role: "staff" }).ok).toBe(false);
    expect(buildInvitePayload({ email: "a b@c.co", role: "staff" }).ok).toBe(false);
  });
});
