import { describe, expect, it } from "vitest";
import {
  isOpenSession,
  sessionStateFromStatus,
  tableSessionTransition,
  tableUrl,
  type TableSessionState,
} from "../table-sessions.js";

describe("table session transitions", () => {
  it("opens a fresh session from none", () => {
    expect(tableSessionTransition("none", "open")).toEqual({ ok: true, next: "open" });
  });

  it("opens a NEW session after close/expired (never a reopen)", () => {
    expect(tableSessionTransition("closed", "open")).toEqual({ ok: true, next: "open" });
    expect(tableSessionTransition("expired", "open")).toEqual({ ok: true, next: "open" });
  });

  it("refuses to open an already-open session", () => {
    expect(tableSessionTransition("open", "open")).toEqual({ ok: false, code: "already_open" });
  });

  it("closes an open session", () => {
    expect(tableSessionTransition("open", "close")).toEqual({ ok: true, next: "closed" });
  });

  it("refuses to close a session that is not open", () => {
    expect(tableSessionTransition("none", "close")).toEqual({ ok: false, code: "not_open" });
    expect(tableSessionTransition("closed", "close")).toEqual({ ok: false, code: "not_open" });
    expect(tableSessionTransition("expired", "close")).toEqual({ ok: false, code: "not_open" });
  });

  it("rejects unknown states and actions", () => {
    expect(tableSessionTransition("weird" as TableSessionState, "open")).toEqual({
      ok: false,
      code: "unknown_state",
    });
    expect(tableSessionTransition("open", "renew" as never)).toEqual({ ok: false, code: "unknown_action" });
  });

  it("maps stored statuses onto the state vocabulary", () => {
    expect(sessionStateFromStatus("open")).toBe("open");
    expect(sessionStateFromStatus("closed")).toBe("closed");
    expect(sessionStateFromStatus("expired")).toBe("expired");
    expect(sessionStateFromStatus(null)).toBe("none");
    expect(sessionStateFromStatus(undefined)).toBe("none");
    expect(sessionStateFromStatus("garbage")).toBe("none");
  });

  it("flags live sessions for the floor view", () => {
    expect(isOpenSession("open")).toBe(true);
    expect(isOpenSession("closed")).toBe(false);
    expect(isOpenSession("expired")).toBe(false);
  });
});

describe("table QR URL builder", () => {
  it("builds the /table/<id> target on a customer origin", () => {
    expect(tableUrl("https://munchmap.co.za", "abc123DEF456ghi")).toBe(
      "https://munchmap.co.za/table/abc123DEF456ghi",
    );
  });

  it("trims trailing slashes off the origin", () => {
    expect(tableUrl("https://munchmap.co.za/", "abc123DEF456ghi")).toBe(
      "https://munchmap.co.za/table/abc123DEF456ghi",
    );
  });

  it("falls back to the relative path without an origin", () => {
    expect(tableUrl("", "abc123DEF456ghi")).toBe("/table/abc123DEF456ghi");
  });

  it("rejects malformed or empty table ids", () => {
    expect(tableUrl("https://munchmap.co.za", "")).toBe("");
    expect(tableUrl("https://munchmap.co.za", "ab")).toBe("");
    expect(tableUrl("https://munchmap.co.za", "../admin")).toBe("");
    expect(tableUrl("https://munchmap.co.za", "id with spaces")).toBe("");
  });
});
