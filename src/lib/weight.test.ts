import { formatGramsAsKg, gramsToKgInput, parseKgToGrams } from "./weight";

describe("parseKgToGrams", () => {
  it.each([
    ["1", 1000],
    ["2.5", 2500],
    ["0.25", 250],
    ["0.005", 5],
    ["12.345", 12345],
    [" 3.40 ", 3400],
  ])("parses %j kg to %i integer grams without float drift", (input, expected) => {
    expect(parseKgToGrams(input)).toBe(expected);
  });

  it.each(["", "  ", "0", "0.000", "-2", "1.2345", "abc", "1,5", "1000.001"])(
    "rejects invalid weight %j",
    (input) => {
      expect(parseKgToGrams(input)).toBeNull();
    },
  );
});

describe("formatGramsAsKg", () => {
  it("formats integer grams as readable kilograms", () => {
    expect(formatGramsAsKg(1000)).toBe("1 kg");
    expect(formatGramsAsKg(2500)).toBe("2.5 kg");
    expect(formatGramsAsKg(250)).toBe("0.25 kg");
    expect(formatGramsAsKg(12345)).toBe("12.345 kg");
  });
});

describe("gramsToKgInput", () => {
  it("formats integer grams into plain decimal kg input values", () => {
    expect(gramsToKgInput(1000)).toBe("1");
    expect(gramsToKgInput(2500)).toBe("2.5");
    expect(gramsToKgInput(250)).toBe("0.25");
    expect(gramsToKgInput(12345)).toBe("12.345");
  });
});
