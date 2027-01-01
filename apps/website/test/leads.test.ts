/** Lead payload builders + validation + abuse protection (lib/leads.ts). */
import { describe, expect, it } from "vitest";
import {
  buildLeadRecord,
  consumeLeadAttempt,
  leadTypeForForm,
  RATE_LIMIT_MAX,
  RATE_LIMIT_WINDOW_MS,
  validateLeadInput,
  withinDuplicateWindow,
  _resetLeadLimiter,
  type LeadInput,
} from "../src/lib/leads";
import { hashIp } from "../src/lib/ip-hash";

const validApplication: LeadInput = {
  type: "restaurant_application",
  name: "Thandi Mokoena",
  email: "Thandi@KasiKitchen.co.za",
  restaurant_name: "Kasi Kitchen",
  consent: true,
};

describe("form -> lead type mapping", () => {
  it("maps each marketing form to its website_leads type", () => {
    expect(leadTypeForForm("waitlist")).toBe("customer_waitlist");
    expect(leadTypeForForm("for-restaurants")).toBe("restaurant_application");
    expect(leadTypeForForm("contact")).toBe("contact");
  });
});

describe("validateLeadInput", () => {
  it("requires consent and a plausible email", () => {
    const noConsent = validateLeadInput({ ...validApplication, consent: false });
    expect(noConsent.ok).toBe(false);
    if (!noConsent.ok) expect(noConsent.errors.join(" ")).toMatch(/[Cc]onsent/);

    const badEmail = validateLeadInput({ ...validApplication, email: "not-an-email" });
    expect(badEmail.ok).toBe(false);
    if (!badEmail.ok) expect(badEmail.errors.join(" ")).toMatch(/email/i);
  });

  it("requires a restaurant name for applications and accepts a full payload", () => {
    const missing = validateLeadInput({ ...validApplication, restaurant_name: "" });
    expect(missing.ok).toBe(false);
    if (!missing.ok) expect(missing.errors.join(" ")).toMatch(/[Rr]estaurant name/);

    expect(validateLeadInput(validApplication).ok).toBe(true);
    expect(
      validateLeadInput({ type: "contact", name: "A", email: "a@b.co", consent: true }).ok,
    ).toBe(true);
  });
});

describe("buildLeadRecord", () => {
  it("normalizes the payload into a new website_leads record", () => {
    const record = buildLeadRecord({
      ...validApplication,
      phone: " 082 000 0000 ",
      cuisines: [" Braai & Grills ", "", "Pizza"],
      source: " for-restaurants-page ",
    });
    expect(record).toMatchObject({
      type: "restaurant_application",
      name: "Thandi Mokoena",
      email: "thandi@kasikitchen.co.za",
      phone: "082 000 0000",
      restaurant_name: "Kasi Kitchen",
      cuisines: ["Braai & Grills", "Pizza"],
      source: "for-restaurants-page",
      status: "new",
      consent: true,
    });
    expect(Object.keys(record)).not.toContain("message"); // empty optional fields are dropped
  });
});

describe("lead rate limiter (5/hour per ip_hash)", () => {
  const hour = RATE_LIMIT_WINDOW_MS;

  it("allows exactly RATE_LIMIT_MAX submissions then blocks with a retry hint", () => {
    _resetLeadLimiter();
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      expect(consumeLeadAttempt("ip-a", 1000 + i).allowed).toBe(true);
    }
    const blocked = consumeLeadAttempt("ip-a", 1000 + RATE_LIMIT_MAX);
    expect(blocked.allowed).toBe(false);
    if (!blocked.allowed) expect(blocked.retryAfterSeconds).toBeGreaterThan(0);
  });

  it("slides the window: old hits expire after an hour (injectable clock)", () => {
    _resetLeadLimiter();
    for (let i = 0; i < RATE_LIMIT_MAX; i += 1) {
      consumeLeadAttempt("ip-b", i * 1000);
    }
    // Just inside the window -> still blocked.
    expect(consumeLeadAttempt("ip-b", RATE_LIMIT_WINDOW_MS - 1000).allowed).toBe(false);
    // Just past the window -> allowed again.
    expect(consumeLeadAttempt("ip-b", RATE_LIMIT_WINDOW_MS + 2000).allowed).toBe(true);
    _resetLeadLimiter();
  });
});

describe("abuse metadata", () => {
  it("hashes the ip with the salt — deterministic, salt-sensitive, never raw", () => {
    expect(hashIp("1.2.3.4", "salt")).toBe(hashIp("1.2.3.4", "salt"));
    expect(hashIp("1.2.3.4", "salt")).not.toBe(hashIp("1.2.3.4", "other-salt"));
    expect(hashIp("1.2.3.4", "salt")).not.toContain("1.2.3.4");
  });

  it("treats same email+type inside 10 minutes as a duplicate, older as fresh", () => {
    const now = Date.parse("2027-01-01T12:00:00Z");
    expect(withinDuplicateWindow("2027-01-01T11:51:00Z", now)).toBe(true); // 9 min ago
    expect(withinDuplicateWindow("2027-01-01T11:49:59Z", now)).toBe(false); // 10 min + 1s
    expect(withinDuplicateWindow("not-a-date", now)).toBe(false);
  });
});
