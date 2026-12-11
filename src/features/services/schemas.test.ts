import { SERVICE_NAME_MAX, serviceFormSchema } from "./schemas";

describe("serviceFormSchema", () => {
  it("converts pesos string to integer cents and trims name", () => {
    const parsed = serviceFormSchema.parse({
      name: "  Lavado y secado  ",
      pricingType: "kg",
      price: "28.50",
    });
    expect(parsed).toEqual({
      name: "Lavado y secado",
      pricingType: "kg",
      priceCents: 2850,
    });
  });

  it("rejects empty name, zero price, and >2 decimals", () => {
    expect(
      serviceFormSchema.safeParse({ name: "  ", pricingType: "kg", price: "25" }).success,
    ).toBe(false);
    expect(
      serviceFormSchema.safeParse({
        name: "x".repeat(SERVICE_NAME_MAX + 1),
        pricingType: "piece",
        price: "25",
      }).success,
    ).toBe(false);

    const zeroPrice = serviceFormSchema.safeParse({
      name: "Planchado",
      pricingType: "piece",
      price: "0",
    });
    expect(zeroPrice.success).toBe(false);
    expect(zeroPrice.error?.issues[0]?.path).toEqual(["price"]);

    const threeDecimals = serviceFormSchema.safeParse({
      name: "Planchado",
      pricingType: "piece",
      price: "15.125",
    });
    expect(threeDecimals.success).toBe(false);
  });
});
