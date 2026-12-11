import { pinSchema, setupAdminSchema } from "./schemas";

describe("pinSchema", () => {
  it.each(["1234", "12345", "123456"])("accepts %s", (pin) => {
    expect(pinSchema.safeParse(pin).success).toBe(true);
  });

  it.each(["", "123", "1234567", "12a4", " 1234"])("rejects %j", (pin) => {
    expect(pinSchema.safeParse(pin).success).toBe(false);
  });
});

describe("setupAdminSchema", () => {
  it("trims the name", () => {
    const result = setupAdminSchema.parse({ name: "  Ana ", pin: "1234", confirmPin: "1234" });
    expect(result.name).toBe("Ana");
  });

  it("reports mismatched PINs on confirmPin", () => {
    const result = setupAdminSchema.safeParse({ name: "Ana", pin: "1234", confirmPin: "4321" });
    expect(result.success).toBe(false);
    expect(result.error?.issues[0]?.path).toEqual(["confirmPin"]);
    expect(result.error?.issues[0]?.message).toBe("Los PIN no coinciden.");
  });

  it("requires a name", () => {
    const result = setupAdminSchema.safeParse({ name: "   ", pin: "1234", confirmPin: "1234" });
    expect(result.error?.issues[0]?.message).toBe("Escribe un nombre.");
  });
});
