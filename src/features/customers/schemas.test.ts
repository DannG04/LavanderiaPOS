import {
  CUSTOMER_NAME_MAX,
  CUSTOMER_NOTES_MAX,
  CUSTOMER_PHONE_MAX,
  customerFormSchema,
} from "./schemas";

describe("customerFormSchema", () => {
  it("trims fields and accepts optional phone and notes", () => {
    const parsed = customerFormSchema.parse({
      name: "  Laura Méndez ",
      phone: " 55 1234 5678 ",
      notes: "  Prefiere bolsa cerrada  ",
    });
    expect(parsed).toEqual({
      name: "Laura Méndez",
      phone: "55 1234 5678",
      notes: "Prefiere bolsa cerrada",
    });
  });

  it("allows blank phone and notes", () => {
    const parsed = customerFormSchema.safeParse({ name: "Luis", phone: "", notes: "" });
    expect(parsed.success).toBe(true);
  });

  it("rejects empty name and overly long fields", () => {
    expect(customerFormSchema.safeParse({ name: "   ", phone: "", notes: "" }).success).toBe(false);
    expect(
      customerFormSchema.safeParse({
        name: "a".repeat(CUSTOMER_NAME_MAX + 1),
        phone: "",
        notes: "",
      }).success,
    ).toBe(false);
    expect(
      customerFormSchema.safeParse({
        name: "Ana",
        phone: "1".repeat(CUSTOMER_PHONE_MAX + 1),
        notes: "",
      }).success,
    ).toBe(false);
    expect(
      customerFormSchema.safeParse({
        name: "Ana",
        phone: "",
        notes: "n".repeat(CUSTOMER_NOTES_MAX + 1),
      }).success,
    ).toBe(false);
  });
});
