import {
  createOrderFormSchema,
  createPaymentFormSchema,
  formatOrderItemQuantity,
  NEXT_ORDER_STATUS,
} from "./schemas";

describe("createOrderFormSchema", () => {
  it("accepts a valid order without initial payment", () => {
    const result = createOrderFormSchema.safeParse({
      customerId: 1,
      items: [{ serviceId: 2, quantityOrGrams: 2500 }],
      dueAt: "",
      notes: "  Sin suavizante  ",
      paymentMode: "none",
      paymentMethod: "cash",
      paymentAmount: "",
      totalCents: 7125,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data).toEqual({
        customerId: 1,
        items: [{ serviceId: 2, quantityOrGrams: 2500 }],
        dueAt: null,
        notes: "Sin suavizante",
        initialPayment: null,
      });
    }
  });

  it("accepts a valid deposit payment and parses pesos to cents", () => {
    const result = createOrderFormSchema.safeParse({
      customerId: 1,
      items: [{ serviceId: 2, quantityOrGrams: 2 }],
      dueAt: "2026-06-15T18:00",
      notes: "",
      paymentMode: "deposit",
      paymentMethod: "card",
      paymentAmount: "50.50",
      totalCents: 10000,
    });
    expect(result.success).toBe(true);
    if (result.success) {
      expect(result.data.initialPayment).toEqual({
        method: "card",
        amountCents: 5050,
      });
      expect(result.data.dueAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    }
  });

  it("rejects missing customer, empty items, or deposit exceeding total", () => {
    expect(
      createOrderFormSchema.safeParse({
        customerId: null,
        items: [{ serviceId: 2, quantityOrGrams: 1 }],
        dueAt: "",
        notes: "",
        paymentMode: "none",
        paymentMethod: "cash",
        paymentAmount: "",
        totalCents: 1000,
      }).success,
    ).toBe(false);

    expect(
      createOrderFormSchema.safeParse({
        customerId: 1,
        items: [],
        dueAt: "",
        notes: "",
        paymentMode: "none",
        paymentMethod: "cash",
        paymentAmount: "",
        totalCents: 0,
      }).success,
    ).toBe(false);

    const overpay = createOrderFormSchema.safeParse({
      customerId: 1,
      items: [{ serviceId: 2, quantityOrGrams: 1 }],
      dueAt: "",
      notes: "",
      paymentMode: "deposit",
      paymentMethod: "cash",
      paymentAmount: "200.00",
      totalCents: 10000,
    });
    expect(overpay.success).toBe(false);
  });
});

describe("createPaymentFormSchema", () => {
  it("validates payment against pending balance", () => {
    const schema = createPaymentFormSchema(5000);
    expect(schema.safeParse({ method: "cash", amount: "25.50" }).success).toBe(true);
    expect(schema.safeParse({ method: "transfer", amount: "50.00" }).success).toBe(true);
    expect(schema.safeParse({ method: "cash", amount: "50.01" }).success).toBe(false);
    expect(schema.safeParse({ method: "cash", amount: "0" }).success).toBe(false);
  });
});

describe("order helpers", () => {
  it("formats kg and piece quantities", () => {
    expect(formatOrderItemQuantity("kg", 2500)).toBe("2.5 kg");
    expect(formatOrderItemQuantity("piece", 1)).toBe("1 pieza");
    expect(formatOrderItemQuantity("piece", 4)).toBe("4 piezas");
  });

  it("maps status progression linearly", () => {
    expect(NEXT_ORDER_STATUS.received).toBe("in_progress");
    expect(NEXT_ORDER_STATUS.in_progress).toBe("ready");
    expect(NEXT_ORDER_STATUS.ready).toBe("delivered");
    expect(NEXT_ORDER_STATUS.delivered).toBeNull();
  });
});
