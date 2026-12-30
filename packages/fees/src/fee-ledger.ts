/**
 * Fee ledger line shapes. These map 1:1 onto the fee_ledger collection in
 * PocketBase. The engine emits explicit zero-amount audit lines for
 * RESTAURANT_COMMISSION and INDIVIDUAL_SERVICE_FEE so every ledger is
 * self-documenting proof that no commission and no individual service fee
 * was charged (both are locked to zero).
 */

import type { Channel, DeliveryMode, FeeBeneficiary, FeeIdentifier } from "./types.js";

export interface FeeLine {
  identifier: FeeIdentifier;
  amountCents: number;
  /** false for zero-amount audit lines (never charged). */
  charged: boolean;
  belongsTo: FeeBeneficiary;
  /** Human-readable basis, e.g. "post-discount food subtotal R55.00 < R70.00". */
  basis: string;
  /** Present for per-participant fees (coordination fee). */
  participantId?: string;
  /** Platform fees are non-refundable per the refund/dispute policy. */
  refundable: boolean;
  /** Immutable at submission; later changes create adjustment records. */
  source: "order_submission" | "adjustment";
}

/** Serialises a fee line for the fee_ledger PocketBase collection.
 *  `belongs_to` is stored lowercase to match the schema select values
 *  ("munchmap" | "restaurant"); the in-engine type stays uppercase. */
export function toFeeLedgerRecord(line: FeeLine, orderRef: string): Record<string, unknown> {
  return {
    order: orderRef,
    fee_identifier: line.identifier,
    amount_cents: line.amountCents,
    charged: line.charged,
    belongs_to: line.belongsTo.toLowerCase(),
    basis: line.basis,
    participant: line.participantId ?? "",
    refundable: line.refundable,
    source: line.source,
  };
}

export interface FeeLedgerContext {
  channel: Channel;
  deliveryMode: DeliveryMode;
  discountCodeId?: string;
}
