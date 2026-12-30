/**
 * Integer-cent money helpers. All MunchMap money is integer cents (ZAR).
 * Never store floats for money; conversion from user-facing rand amounts
 * happens only at the edges via toCents().
 */

export class MoneyError extends Error {}

/** Throws unless the value is a finite integer >= 0 (fees never go negative). */
export function assertNonNegativeCents(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value) || value < 0) {
    throw new MoneyError(`${label} must be a non-negative integer number of cents, got ${value}`);
  }
  return value;
}

/** Throws unless the value is a finite integer (may be negative, e.g. adjustments). */
export function assertIntegerCents(value: number, label: string): number {
  if (!Number.isFinite(value) || !Number.isInteger(value)) {
    throw new MoneyError(`${label} must be an integer number of cents, got ${value}`);
  }
  return value;
}

/**
 * Converts a rand amount (possibly fractional, e.g. 12.50) to integer cents,
 * rounding to the nearest cent. Use only at system edges (admin forms, CSV
 * imports); the engine itself only accepts integer cents.
 */
export function toCents(rands: number): number {
  if (!Number.isFinite(rands)) {
    throw new MoneyError(`rand amount must be finite, got ${rands}`);
  }
  return Math.round(rands * 100);
}

/** Formats integer cents as a ZAR display string, e.g. 28500 -> "R285.00". */
export function formatZar(cents: number): string {
  assertIntegerCents(cents, "amount");
  const negative = cents < 0;
  const abs = Math.abs(cents);
  const rands = Math.floor(abs / 100);
  const rem = abs % 100;
  const body = `R${rands}.${String(rem).padStart(2, "0")}`;
  return negative ? `-${body}` : body;
}
