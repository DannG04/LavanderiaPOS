import { calculateItemSubtotalCents, calculateOrderTotalCents } from "./pricing";

describe("calculateItemSubtotalCents", () => {
  it("calculates piece-based items using exact integer multiplication", () => {
    expect(calculateItemSubtotalCents("piece", 3, 1500)).toBe(4500);
    expect(calculateItemSubtotalCents("piece", 1, 12000)).toBe(12000);
  });

  it("calculates kg-based items from integer grams with half-up rounding", () => {
    expect(calculateItemSubtotalCents("kg", 1000, 2850)).toBe(2850);
    expect(calculateItemSubtotalCents("kg", 2500, 2850)).toBe(7125);
    // 1500g * 2501 / 1000 = 3751.5 -> rounds half-up to 3752
    expect(calculateItemSubtotalCents("kg", 1500, 2501)).toBe(3752);
    // 1000g/3 -> 333g * 1000 / 1000 = 333
    expect(calculateItemSubtotalCents("kg", 333, 1000)).toBe(333);
    // Tiny positive weight with positive price still charges at least 1 cent
    expect(calculateItemSubtotalCents("kg", 1, 100)).toBe(1);
  });

  it("returns 0 when quantity or price is non-positive", () => {
    expect(calculateItemSubtotalCents("kg", 0, 2500)).toBe(0);
    expect(calculateItemSubtotalCents("piece", -1, 1000)).toBe(0);
    expect(calculateItemSubtotalCents("piece", 2, 0)).toBe(0);
  });
});

describe("calculateOrderTotalCents", () => {
  it("sums line item subtotals accurately", () => {
    expect(
      calculateOrderTotalCents([
        { pricingType: "kg", quantityOrGrams: 2500, unitPriceCents: 2850 },
        { pricingType: "piece", quantityOrGrams: 2, unitPriceCents: 1500 },
      ]),
    ).toBe(10125);
  });
});
