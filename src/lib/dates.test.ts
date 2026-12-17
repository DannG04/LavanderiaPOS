import { formatLocalDateTime, isoToLocalDateTimeInput, localDateTimeInputToIso } from "./dates";

describe("localDateTimeInputToIso", () => {
  it("converts a datetime-local value to an ISO-8601 UTC string", () => {
    const iso = localDateTimeInputToIso("2026-06-15T14:30");
    expect(iso).not.toBeNull();
    expect(iso).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    const parsed = new Date(iso ?? "");
    expect(parsed.getFullYear()).toBe(2026);
    expect(parsed.getMonth()).toBe(5);
    expect(parsed.getDate()).toBe(15);
    expect(parsed.getHours()).toBe(14);
    expect(parsed.getMinutes()).toBe(30);
  });

  it("returns null for empty or invalid strings", () => {
    expect(localDateTimeInputToIso("")).toBeNull();
    expect(localDateTimeInputToIso("   ")).toBeNull();
    expect(localDateTimeInputToIso("not-a-date")).toBeNull();
  });
});

describe("formatLocalDateTime", () => {
  it("formats a valid ISO-8601 UTC string into a non-empty local label", () => {
    const formatted = formatLocalDateTime("2026-06-15T18:30:00.000Z");
    expect(formatted.length).toBeGreaterThan(0);
    expect(formatted).not.toBe("2026-06-15T18:30:00.000Z");
  });

  it("returns the input unchanged if not parseable", () => {
    expect(formatLocalDateTime("invalid")).toBe("invalid");
  });
});

describe("isoToLocalDateTimeInput", () => {
  it("round-trips a datetime-local string through UTC ISO", () => {
    const iso = localDateTimeInputToIso("2026-06-15T14:30");
    expect(isoToLocalDateTimeInput(iso)).toBe("2026-06-15T14:30");
    expect(isoToLocalDateTimeInput(null)).toBe("");
    expect(isoToLocalDateTimeInput("not-a-date")).toBe("");
  });
});
