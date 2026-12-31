/** Saved-address helpers (iteration 6 §B6) — payload builder + row mapping. */
import { describe, expect, it } from "vitest";
import { buildAddressPayload, makeAddressRecord, addressToDeliveryDetails } from "../src/lib/addresses";

describe("buildAddressPayload", () => {
  it("builds the schema-shaped payload with optional fields omitted", () => {
    const built = buildAddressPayload({
      label: "Home", addressLine1: "12 Long Street", city: "Cape Town", isDefault: true,
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.payload).toEqual({
        label: "Home", address_line1: "12 Long Street", city: "Cape Town", is_default: true,
      });
    }
  });

  it("keeps optional fields when provided", () => {
    const built = buildAddressPayload({
      label: "Work", addressLine1: "9 Short Rd", suburb: "Woodstock", city: "Cape Town",
      contactName: "Thandi", contactPhone: "0821234567", notes: "Ring the bell",
    });
    expect(built.ok).toBe(true);
    if (built.ok) {
      expect(built.payload.suburb).toBe("Woodstock");
      expect(built.payload.contact_name).toBe("Thandi");
      expect(built.payload.notes).toBe("Ring the bell");
    }
  });

  it("requires label, street and city", () => {
    expect(buildAddressPayload({ label: "", addressLine1: "a", city: "c" }).ok).toBe(false);
    expect(buildAddressPayload({ label: "l", addressLine1: "", city: "c" }).ok).toBe(false);
    expect(buildAddressPayload({ label: "l", addressLine1: "a", city: "" }).ok).toBe(false);
  });
});

describe("row mapping + checkout prefill", () => {
  it("maps a raw customer_addresses row to the public shape", () => {
    const row = makeAddressRecord("abc", {
      label: "Home", address_line1: "12 Long St", suburb: "Gardens", city: "Cape Town",
      contact_name: "Sipho", contact_phone: "083", notes: "Gate code 1234", is_default: true,
    });
    expect(row.isDefault).toBe(true);
    expect(addressToDeliveryDetails(row)).toEqual({
      contactName: "Sipho",
      contactPhone: "083",
      addressLine1: "12 Long St, Gardens",
      city: "Cape Town",
    });
  });
});
