/**
 * content_reports reasons — the six schema values (iteration 3). The report
 * dialog renders exactly these; the server function re-validates against the
 * same list, and the schema select rejects anything else anyway.
 */
export const CONTENT_REPORT_REASONS = [
  "misleading_image",
  "ai_misrepresentation",
  "inappropriate_content",
  "copyright",
  "wrong_info",
  "other",
] as const;

export type ContentReportReason = (typeof CONTENT_REPORT_REASONS)[number];

/** Human labels shown in the report dialog. */
export const CONTENT_REPORT_REASON_LABELS: Record<ContentReportReason, string> = {
  misleading_image: "Misleading image",
  ai_misrepresentation: "AI misrepresentation",
  inappropriate_content: "Inappropriate content",
  copyright: "Copyright",
  wrong_info: "Wrong information",
  other: "Other",
};

export function isContentReportReason(value: unknown): value is ContentReportReason {
  return (
    typeof value === "string" && (CONTENT_REPORT_REASONS as readonly string[]).includes(value)
  );
}
