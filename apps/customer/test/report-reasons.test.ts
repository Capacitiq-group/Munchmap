import { describe, expect, it } from "vitest";
import {
  CONTENT_REPORT_REASONS,
  CONTENT_REPORT_REASON_LABELS,
  isContentReportReason,
} from "../src/lib/report-reasons";

describe("report-reason list validation", () => {
  it("accepts exactly the six schema reasons", () => {
    expect(CONTENT_REPORT_REASONS).toEqual([
      "misleading_image",
      "ai_misrepresentation",
      "inappropriate_content",
      "copyright",
      "wrong_info",
      "other",
    ]);
    for (const reason of CONTENT_REPORT_REASONS) {
      expect(isContentReportReason(reason)).toBe(true);
    }
  });

  it("rejects anything else", () => {
    expect(isContentReportReason("spam")).toBe(false);
    expect(isContentReportReason("MISLEADING_IMAGE")).toBe(false);
    expect(isContentReportReason("")).toBe(false);
    expect(isContentReportReason(42)).toBe(false);
    expect(isContentReportReason(null)).toBe(false);
    expect(isContentReportReason(undefined)).toBe(false);
    // The old pre-iteration-3 value must NOT pass (schema moved off it).
    expect(isContentReportReason("fake_profile")).toBe(false);
  });

  it("labels every reason for the dialog", () => {
    for (const reason of CONTENT_REPORT_REASONS) {
      expect(CONTENT_REPORT_REASON_LABELS[reason]).toBeTruthy();
    }
  });
});
