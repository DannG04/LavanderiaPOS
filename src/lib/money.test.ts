import {
  formatCents,
  formatCentsInput,
  parseNonNegativePesosToCents,
  parsePesosToCents,
} from "./money";

describe("parsePesosToCents", () => {
  it.each([
    ["1", 100],
    ["28", 2800],
    ["28.5", 2850],
    ["28.50", 2850],
    ["0.05", 5],
    ["0.5", 50],
    [" 1,250.75 ", 125075],
    ["$45.00", 4500],
    ["19.99", 1999],
  ])("parses %j to %i cents without float drift", (input, expected) => {
    expect(parsePesosToCents(input)).toBe(expected);
  });

  it.each(["", "   ", "0", "0.00", "-10", "12.345", "abc", "12..34", "1000000.01"])(
    "rejects invalid amount %j",
    (input) => {
      expect(parsePesosToCents(input)).toBeNull();
    },
  );
});

describe("parseNonNegativePesosToCents", () => {
  it.each([
    ["0", 0],
    ["0.00", 0],
    ["$0", 0],
    ["500", 50000],
    ["1,250.50", 125050],
  ])("parses %j to %i cents", (input, expected) => {
    expect(parseNonNegativePesosToCents(input)).toBe(expected);
  });

  it.each(["", "  ", "-1", "-0.01", "12.345", "abc", "1000000.01"])(
    "rejects invalid non-negative amount %j",
    (input) => {
      expect(parseNonNegativePesosToCents(input)).toBeNull();
    },
  );
});

describe("formatCents", () => {
  it("formats integer cents as MXN currency", () => {
    expect(formatCents(0)).toBe("$0.00");
    expect(formatCents(2850)).toBe("$28.50");
    expect(formatCents(125005)).toBe("$1,250.05");
    expect(formatCents(-450)).toBe("-$4.50");
  });
});

describe("formatCentsInput", () => {
  it("formats integer cents for form input", () => {
    expect(formatCentsInput(2850)).toBe("28.50");
    expect(formatCentsInput(5)).toBe("0.05");
    expect(formatCentsInput(120000)).toBe("1200.00");
  });
});
