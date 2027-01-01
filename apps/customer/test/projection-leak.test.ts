import { describe, expect, it } from "vitest";
import { toPublicRestaurant } from "@numo/api";

/**
 * Projection-leak test (iteration 3 §12): a raw restaurant record carrying
 * bank / verification / owner / payout / internal fields must map to a JSON
 * projection that contains NONE of those keys or values — the public
 * endpoints never leak them.
 */
describe("public projection never leaks private fields", () => {
  const rawRecord = {
    id: "rest12345678",
    name: "Braai Barn",
    slug: "braai-barn",
    description: "Neighbourhood braai kitchen.",
    status: "active",
    logo: "logo.png",
    cover_image: "cover.jpg",
    delivery_enabled: true,
    collection_enabled: true,
    delivery_mode: "uber_direct",
    delivery_price_cents: 2500,
    estimated_preparation_minutes: 25,
    dine_in_enabled: false,
    pay_at_till_enabled: true,
    cash_at_till_enabled: false,
    average_rating: 4.6,
    review_count: 87,
    // ---- private/internal fields that must NOT survive projection ----
    bank_details: { account_number: "62738495072", branch_code: "051001", bank: "FNB" },
    bank_account_number: "62738495072",
    paystack_subaccount_code: "ACCT_oxk3nd9",
    verification_status: "pending_review",
    kyc_status: "documents_required",
    organisation: "org123456789",
    owner_email: "owner@barn.co.za",
    owner_phone: "+27831234567",
    contact_email: "owner@barn.co.za",
    internal_notes: "charged back once in 2025",
    payout_schedule: "weekly",
    franchise_agreement_id: "fa123456789",
  };

  const projected = toPublicRestaurant(rawRecord, { cuisineNames: ["Braai & Grills"] });
  const json = JSON.stringify(projected);

  it("keeps only the public fields", () => {
    expect(Object.keys(projected).sort()).toEqual(
      [
        "id",
        "name",
        "slug",
        "description",
        "city",
        "cuisines",
        "logoUrl",
        "coverImageUrl",
        "averageRating",
      "busyMode",
      "busyModeSetAt",
        "reviewCount",
        "isOpen",
        "deliveryEnabled",
        "collectionEnabled",
        "deliveryMode",
        "deliveryPriceCents",
        "estimatedPreparationMinutes",
        "dineInEnabled",
        "payAtTillEnabled",
        "cashAtTillEnabled",
      ].sort(),
    );
  });

  it("contains none of the private keys or their values in JSON output", () => {
    const forbiddenKeys = [
      "bank_details",
      "bank_account_number",
      "paystack_subaccount_code",
      "verification_status",
      "kyc_status",
      "organisation",
      "owner_email",
      "owner_phone",
      "contact_email",
      "internal_notes",
      "payout_schedule",
      "franchise_agreement_id",
    ];
    for (const key of forbiddenKeys) {
      expect(projected).not.toHaveProperty(key);
      expect(json).not.toContain(key);
    }
    // Values too: account number, subaccount code, owner contact, notes.
    expect(json).not.toContain("62738495072");
    expect(json).not.toContain("ACCT_oxk3nd9");
    expect(json).not.toContain("owner@barn.co.za");
    expect(json).not.toContain("+27831234567");
    expect(json).not.toContain("charged back once");
    expect(json).not.toContain("pending_review");
    expect(json).not.toContain("documents_required");
    expect(json).not.toContain("051001");
  });

  it("still carries the public fields faithfully", () => {
    expect(projected.name).toBe("Braai Barn");
    expect(projected.slug).toBe("braai-barn");
    expect(projected.deliveryEnabled).toBe(true);
    expect(projected.collectionEnabled).toBe(true);
    expect(projected.deliveryMode).toBe("uber_direct");
    expect(projected.averageRating).toBe(4.6);
    expect(projected.cuisines).toEqual(["Braai & Grills"]);
  });
});
