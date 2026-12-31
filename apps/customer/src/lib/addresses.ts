/**
 * Saved delivery addresses (iteration 6 §B6) — pure helpers around the
 * customer_addresses collection (user-scoped CRUD rules; the signed-in
 * browser client reads/writes its own rows directly).
 *
 * Fields: label*, address_line1*, suburb, city*, contact_name,
 * contact_phone, notes, is_default (bool). user is the relation — the
 * client never sends it (PocketBase inserts the auth record id).
 */
import { PB_COLLECTIONS } from "@munchmap/types";
import { getPb } from "./pocketbase";

export interface CustomerAddress {
  id: string;
  label: string;
  addressLine1: string;
  suburb: string;
  city: string;
  contactName: string;
  contactPhone: string;
  notes: string;
  isDefault: boolean;
}

export function makeAddressRecord(id: string, row: Record<string, unknown>): CustomerAddress {
  return {
    id,
    label: String(row.label ?? ""),
    addressLine1: String(row.address_line1 ?? ""),
    suburb: String(row.suburb ?? ""),
    city: String(row.city ?? ""),
    contactName: String(row.contact_name ?? ""),
    contactPhone: String(row.contact_phone ?? ""),
    notes: String(row.notes ?? ""),
    isDefault: row.is_default === true,
  };
}

export type AddressBuildResult =
  | { ok: true; payload: Record<string, unknown> }
  | { ok: false; error: string };

/**
 * Builds the create/update payload. label, address_line1 and city are
 * schema-required; everything else is optional. Notes are capped at 500.
 */
export function buildAddressPayload(input: {
  label: unknown;
  addressLine1: unknown;
  suburb?: unknown;
  city: unknown;
  contactName?: unknown;
  contactPhone?: unknown;
  notes?: unknown;
  isDefault?: unknown;
}): AddressBuildResult {
  const label = (typeof input.label === "string" ? input.label : "").trim();
  const addressLine1 = (typeof input.addressLine1 === "string" ? input.addressLine1 : "").trim();
  const city = (typeof input.city === "string" ? input.city : "").trim();
  if (!label) return { ok: false, error: "Give the address a label (Home, Work…)." };
  if (!addressLine1) return { ok: false, error: "The street address is required." };
  if (!city) return { ok: false, error: "The city is required." };
  const suburb = (typeof input.suburb === "string" ? input.suburb : "").trim();
  const contactName = (typeof input.contactName === "string" ? input.contactName : "").trim();
  const contactPhone = (typeof input.contactPhone === "string" ? input.contactPhone : "").trim();
  const notes = (typeof input.notes === "string" ? input.notes : "").trim();
  return {
    ok: true,
    payload: {
      label: label.slice(0, 60),
      address_line1: addressLine1.slice(0, 200),
      ...(suburb ? { suburb: suburb.slice(0, 80) } : {}),
      city: city.slice(0, 80),
      ...(contactName ? { contact_name: contactName.slice(0, 120) } : {}),
      ...(contactPhone ? { contact_phone: contactPhone.slice(0, 40) } : {}),
      ...(notes ? { notes: notes.slice(0, 500) } : {}),
      ...(input.isDefault === true ? { is_default: true } : {}),
    },
  };
}

/** Fetch the signed-in user's addresses (list rule scopes to own rows). */
export async function fetchSavedAddresses(): Promise<CustomerAddress[]> {
  const pb = getPb();
  if (!pb.authStore.isValid) return [];
  try {
    const rows = await pb.collection(PB_COLLECTIONS.customerAddresses).getFullList({
      sort: "-is_default,created",
      requestKey: null,
    });
    return rows.map((row) => makeAddressRecord(String(row.id), row as unknown as Record<string, unknown>));
  } catch {
    return [];
  }
}

/**
 * Creates or updates an address. When the payload marks is_default, every
 * OTHER row of the user is un-defaulted first (single-default invariant).
 */
export async function saveAddress(
  payload: Record<string, unknown>,
  addressId?: string,
): Promise<{ ok: boolean; error?: string; id?: string }> {
  const pb = getPb();
  try {
    if (payload.is_default === true) {
      const existing = await pb.collection(PB_COLLECTIONS.customerAddresses).getFullList({
        filter: "is_default = true",
        requestKey: null,
      });
      for (const row of existing) {
        if (!addressId || row.id !== addressId) {
          await pb.collection(PB_COLLECTIONS.customerAddresses).update(row.id, { is_default: false });
        }
      }
    }
    if (addressId) {
      await pb.collection(PB_COLLECTIONS.customerAddresses).update(addressId, payload);
      return { ok: true, id: addressId };
    }
    const created = await pb.collection(PB_COLLECTIONS.customerAddresses).create(payload);
    return { ok: true, id: String(created.id) };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not save the address." };
  }
}

export async function deleteAddress(addressId: string): Promise<{ ok: boolean; error?: string }> {
  try {
    await getPb().collection(PB_COLLECTIONS.customerAddresses).delete(addressId);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : "Could not delete the address." };
  }
}

/** Maps a saved address to the checkout DeliveryDetails prefill. */
export function addressToDeliveryDetails(a: CustomerAddress): {
  contactName: string;
  contactPhone: string;
  addressLine1: string;
  city: string;
} {
  return {
    contactName: a.contactName,
    contactPhone: a.contactPhone,
    addressLine1: [a.addressLine1, a.suburb].filter(Boolean).join(", "),
    city: a.city,
  };
}
