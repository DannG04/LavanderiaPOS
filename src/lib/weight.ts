/** Upper bound matching the Rust backend (1,000 kg = 1,000,000 g). */
export const MAX_WEIGHT_GRAMS = 1_000_000;

const KG_PATTERN = /^(\d+)(?:\.(\d{1,3}))?$/;

/**
 * Parses a positive kilogram string (e.g. "2.5", "0.25", "12.345") into integer
 * grams using string splitting instead of floating-point arithmetic.
 * Returns `null` if invalid, <= 0, or above `MAX_WEIGHT_GRAMS`.
 */
export function parseKgToGrams(raw: string): number | null {
  const cleaned = raw.trim();
  const match = KG_PATTERN.exec(cleaned);
  if (!match) return null;

  const wholePart = match[1];
  const fracPart = match[2] ?? "";
  if (!wholePart) return null;

  const wholeKg = Number.parseInt(wholePart, 10);
  const gramsPart = Number.parseInt(fracPart.padEnd(3, "0"), 10);
  if (!Number.isSafeInteger(wholeKg)) return null;

  const totalGrams = wholeKg * 1000 + gramsPart;
  if (!Number.isSafeInteger(totalGrams) || totalGrams <= 0 || totalGrams > MAX_WEIGHT_GRAMS) {
    return null;
  }
  return totalGrams;
}

/** Formats integer grams as a compact kilogram string (e.g. "2.5 kg", "1 kg"). */
export function formatGramsAsKg(grams: number): string {
  return `${gramsToKgInput(grams)} kg`;
}

/** Formats integer grams as a plain decimal kilogram input string (e.g. 2500 -> "2.5"). */
export function gramsToKgInput(grams: number): string {
  const abs = Math.abs(Math.trunc(grams));
  const whole = Math.floor(abs / 1000);
  const remainder = abs % 1000;
  if (remainder === 0) return String(whole);
  const frac = String(remainder).padStart(3, "0").replace(/0+$/, "");
  return `${whole}.${frac}`;
}
