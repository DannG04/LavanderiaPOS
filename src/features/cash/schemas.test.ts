import {
  calculateDenominationsTotalCents,
  cashMovementFormSchema,
  closeCashRegisterFormSchema,
  formatClosingFolio,
  openCashRegisterFormSchema,
} from "./schemas";

describe("openCashRegisterFormSchema", () => {
  it("accepts zero or positive MXN amounts", () => {
    expect(openCashRegisterFormSchema.parse({ amount: "0", notes: "" })).toEqual({
      openingCents: 0,
      notes: "",
    });
    expect(
      openCashRegisterFormSchema.parse({ amount: "500.50", notes: "  Fondo inicial  " }),
    ).toEqual({
      openingCents: 50_050,
      notes: "Fondo inicial",
    });
  });

  it("rejects negative or non-numeric amounts", () => {
    expect(openCashRegisterFormSchema.safeParse({ amount: "-50", notes: "" }).success).toBe(false);
    expect(openCashRegisterFormSchema.safeParse({ amount: "", notes: "" }).success).toBe(false);
  });
});

describe("cashMovementFormSchema", () => {
  it("requires a positive amount and non-empty reason", () => {
    expect(
      cashMovementFormSchema.parse({
        kind: "out",
        amount: "85.5",
        reason: "  Compra de detergente  ",
      }),
    ).toEqual({
      kind: "out",
      amountCents: 8_550,
      reason: "Compra de detergente",
    });

    expect(
      cashMovementFormSchema.safeParse({ kind: "in", amount: "0", reason: "Cambio" }).success,
    ).toBe(false);
    expect(
      cashMovementFormSchema.safeParse({ kind: "out", amount: "100", reason: "   " }).success,
    ).toBe(false);
  });
});

describe("closeCashRegisterFormSchema", () => {
  it("parses zero and positive counted amounts", () => {
    expect(closeCashRegisterFormSchema.parse({ counted: "0.00", notes: "" })).toEqual({
      countedCents: 0,
      notes: "",
    });
    expect(closeCashRegisterFormSchema.parse({ counted: "1,540.50", notes: "Todo bien" })).toEqual({
      countedCents: 154_050,
      notes: "Todo bien",
    });
  });

  it("rejects invalid counted amounts", () => {
    expect(closeCashRegisterFormSchema.safeParse({ counted: "-1", notes: "" }).success).toBe(false);
    expect(closeCashRegisterFormSchema.safeParse({ counted: "abc", notes: "" }).success).toBe(
      false,
    );
  });
});

describe("calculateDenominationsTotalCents", () => {
  it("computes exact integer cents across MXN bills and coins", () => {
    expect(
      calculateDenominationsTotalCents({
        "500": 2,
        "100": 3,
        "20": 4,
        "5": 3,
        "0.50": 5,
      }),
    ).toBe(139_750);
  });

  it("ignores zero, negative, and unknown counts", () => {
    expect(
      calculateDenominationsTotalCents({
        "200": -1,
        "50": 0,
        "10": 2,
        unknown: 100,
      }),
    ).toBe(2_000);
  });
});

describe("formatClosingFolio", () => {
  it("formats zero-padded folio labels", () => {
    expect(formatClosingFolio(1)).toBe("CORTE-0001");
    expect(formatClosingFolio(42)).toBe("CORTE-0042");
  });
});
