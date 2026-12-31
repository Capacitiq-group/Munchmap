import { describe, expect, it } from "vitest";
import { allocateCreditsToShares } from "@munchmap/api";
import { creditOffsetLines } from "../src/server/credits-display";

describe("credits + card offset display (fees first, per @munchmap/api)", () => {
  it("allocates fees first, then delivery, then food (locked semantics)", () => {
    const allocation = allocateCreditsToShares({
      creditsAppliedCents: 3000,
      munchmapFeesCents: 1000,
      deliveryCents: 1200,
      foodSubtotalCents: 5000,
    });
    expect(allocation).toEqual({
      appliedToFeesCents: 1000,
      appliedToDeliveryCents: 1200,
      appliedToFoodCents: 800,
    });
  });

  it("builds labelled display lines following the same allocation", () => {
    const lines = creditOffsetLines({
      creditsAppliedCents: 3000,
      munchmapFeesCents: 1000,
      deliveryCents: 1200,
      foodSubtotalCents: 5000,
      deliveryMode: "uber_direct",
    });
    expect(lines).toEqual([
      { label: "Munch Credits applied — fees", cents: -1000 },
      { label: "Munch Credits applied — delivery", cents: -1200 },
      { label: "Munch Credits applied — food", cents: -800 },
    ]);
  });

  it("shows no delivery line for collection orders (fees then food)", () => {
    const lines = creditOffsetLines({
      creditsAppliedCents: 3000,
      munchmapFeesCents: 1000,
      deliveryCents: 0,
      foodSubtotalCents: 5000,
      deliveryMode: "collection",
    });
    expect(lines).toEqual([
      { label: "Munch Credits applied — fees", cents: -1000 },
      { label: "Munch Credits applied — food", cents: -2000 },
    ]);
  });

  it("restaurant-courier delivery is not a MunchMap share (no delivery line)", () => {
    const lines = creditOffsetLines({
      creditsAppliedCents: 2500,
      munchmapFeesCents: 0,
      deliveryCents: 2500,
      foodSubtotalCents: 4000,
      deliveryMode: "restaurant_courier",
    });
    expect(lines).toEqual([{ label: "Munch Credits applied — food", cents: -2500 }]);
  });

  it("caps allocation at the food subtotal and returns [] with no credits", () => {
    const lines = creditOffsetLines({
      creditsAppliedCents: 99999,
      munchmapFeesCents: 500,
      deliveryCents: 1000,
      foodSubtotalCents: 2000,
      deliveryMode: "uber_direct",
    });
    expect(lines).toEqual([
      { label: "Munch Credits applied — fees", cents: -500 },
      { label: "Munch Credits applied — delivery", cents: -1000 },
      { label: "Munch Credits applied — food", cents: -2000 },
    ]);
    expect(
      creditOffsetLines({
        creditsAppliedCents: 0,
        munchmapFeesCents: 500,
        deliveryCents: 1000,
        foodSubtotalCents: 2000,
      }),
    ).toEqual([]);
  });
});
