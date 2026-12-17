import {
  findCustomerDuplicates,
  normalizeCustomerName,
  normalizeCustomerPhone,
} from "./duplicates";
import type { Customer } from "./schemas";

function makeCustomer(overrides: Partial<Customer> & { id: number; name: string }): Customer {
  return {
    phone: "",
    notes: "",
    active: true,
    pendingBalanceCents: 0,
    unpaidOrdersCount: 0,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("normalizeCustomerName", () => {
  it("trims, collapses whitespace, lowercases, and folds Spanish accents while keeping ñ", () => {
    expect(normalizeCustomerName("  María   López  ")).toBe("maria lopez");
    expect(normalizeCustomerName("MARIA LOPEZ")).toBe("maria lopez");
    expect(normalizeCustomerName("José   Peña  Güemes")).toBe("jose peña guemes");
    expect(normalizeCustomerName("JOSE PEÑA GUEMES")).toBe("jose peña guemes");
    expect(normalizeCustomerName("Pena")).not.toBe(normalizeCustomerName("Peña"));
  });
});

describe("normalizeCustomerPhone", () => {
  it("strips formatting characters and normalizes Mexican +52 prefix", () => {
    expect(normalizeCustomerPhone("")).toBe("");
    expect(normalizeCustomerPhone("   ---  ")).toBe("");
    expect(normalizeCustomerPhone("951 248-75-99")).toBe("9512487599");
    expect(normalizeCustomerPhone("(951) 248 7599")).toBe("9512487599");
    expect(normalizeCustomerPhone("+52 951 248 7599")).toBe("9512487599");
    expect(normalizeCustomerPhone("+52 1 951 248 7599")).toBe("9512487599");
  });
});

describe("findCustomerDuplicates", () => {
  const customers: Customer[] = [
    makeCustomer({ id: 1, name: "María López", phone: "951 248-75-99" }),
    makeCustomer({ id: 2, name: "Carlos Ruiz", phone: "" }),
    makeCustomer({ id: 3, name: "Ana Torres", phone: "5511223344", active: false }),
    makeCustomer({ id: 4, name: "María López García", phone: "9519998877" }),
  ];

  it("detects exact active duplicate by normalized name regardless of accents, case, or spaces", () => {
    const result = findCustomerDuplicates(customers, { name: "  maria   lopez ", phone: "" });
    expect(result.exactActive).toEqual({ customer: customers[0], reason: "name" });
    expect(result.exactArchived).toBeNull();
  });

  it("detects exact active duplicate by normalized phone regardless of formatting", () => {
    const result = findCustomerDuplicates(customers, {
      name: "Ma. López",
      phone: "+52 9512487599",
    });
    expect(result.exactActive).toEqual({ customer: customers[0], reason: "phone" });
  });

  it("reports reason 'both' when name and phone match the same active customer", () => {
    const result = findCustomerDuplicates(customers, {
      name: "maria lopez",
      phone: "9512487599",
    });
    expect(result.exactActive).toEqual({ customer: customers[0], reason: "both" });
  });

  it("does not treat blank phones as duplicate", () => {
    const result = findCustomerDuplicates(customers, { name: "Laura Méndez", phone: "" });
    expect(result.exactActive).toBeNull();
    expect(result.exactArchived).toBeNull();
    expect(result.similarActive).toEqual([]);
  });

  it("ignores the customer being edited via excludeId", () => {
    const result = findCustomerDuplicates(
      customers,
      { name: "María López", phone: "951 248-75-99" },
      1,
    );
    expect(result.exactActive).toBeNull();
    expect(result.similarActive).toEqual([customers[3]]);
  });

  it("detects archived duplicates separately so the UI can offer reactivation", () => {
    const result = findCustomerDuplicates(customers, { name: "ana torres", phone: "" });
    expect(result.exactActive).toBeNull();
    expect(result.exactArchived).toEqual({ customer: customers[2], reason: "name" });
  });

  it("surfaces similar active customers for partial name matches", () => {
    const result = findCustomerDuplicates(customers, { name: "María L", phone: "" });
    expect(result.exactActive).toBeNull();
    expect(result.similarActive.map((c) => c.id)).toEqual([1, 4]);
  });
});
