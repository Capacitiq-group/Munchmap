/**
 * @numo/fees — pure NUMO fee engine.
 *
 * Deterministic, integer-cents, zero I/O. services/api calls this engine
 * server-side and never trusts client fee amounts. Submitted group orders
 * are immutable financial records: re-run this engine to produce adjustment
 * records, never mutate stored fee lines.
 */

export * from "./types.js";
export * from "./market-config.js";
export * from "./money.js";
export * from "./discount.js";
export * from "./coordination.js";
export * from "./low-order.js";
export * from "./fee-ledger.js";
export * from "./engine.js";
export * from "./settlement.js";
