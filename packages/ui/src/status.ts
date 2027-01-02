/**
 * Status colours — the ONLY home for non-brand accent hex values
 * (iteration-12 §2.1). Status colours are functional (success / pending /
 * error / info) and must never be used as brand accents: brand expression is
 * Penn Blue / Coquelicot / Off-White exclusively (see brand.ts + theme.css).
 *
 * The brand-guard CI check (scripts/brand-guard.mjs) treats this file and
 * theme.css as the only token homes for hex literals outside brand.ts.
 */

export const STATUS = {
  /** Success — green scale anchor (order completed, payment captured). */
  success: "#137A4B",
  /** Pending / loading — amber anchor (awaiting payment, in progress). */
  pending: "#F5B700",
  /** Error / danger — red anchor (failed payment, rejection). */
  error: "#C8102E",
  /** Informational — Penn Blue tint; info is brand-adjacent by design. */
  info: "#0A1045",
} as const;

export type StatusTone = keyof typeof STATUS;

/** Tailwind-ready class strings for each tone (bg / text / border). */
export const STATUS_CLASSES: Record<StatusTone, { bg: string; text: string; border: string }> = {
  success: { bg: "bg-green-500", text: "text-green-600", border: "border-green-500" },
  pending: { bg: "bg-amber-500", text: "text-amber-600", border: "border-amber-500" },
  error: { bg: "bg-red-500", text: "text-red-600", border: "border-red-500" },
  info: { bg: "bg-brand-dark", text: "text-brand-dark", border: "border-brand-dark" },
};
