/** Upper bound matching the Rust backend ($1,000,000.00 MXN). */
export const MAX_PRICE_CENTS = 100_000_000;

const AMOUNT_PATTERN = /^(\d+)(?:\.(\d{1,2}))?$/;

/**
 * Parses a non-negative peso string (e.g. "0", "0.00", "28.5", "1,250.00")
 * into integer cents using string splitting instead of floating-point arithmetic.
 * Returns `null` if invalid, < 0, or above `MAX_PRICE_CENTS`.
 */
export function parseNonNegativePesosToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/^\$/, "").replaceAll(",", "").trim();
  const match = AMOUNT_PATTERN.exec(cleaned);
  if (!match) return null;

  const wholePart = match[1];
  const fracPart = match[2] ?? "";
  if (!wholePart) return null;

  const whole = Number.parseInt(wholePart, 10);
  const centsPart = Number.parseInt(fracPart.padEnd(2, "0"), 10);
  if (!Number.isSafeInteger(whole)) return null;

  const total = whole * 100 + centsPart;
  if (!Number.isSafeInteger(total) || total < 0 || total > MAX_PRICE_CENTS) {
    return null;
  }
  return total;
}

/**
 * Parses a positive peso string (e.g. "28.5", "1,250.00", "$45") into integer
 * cents using string splitting instead of floating-point arithmetic.
 * Returns `null` if invalid, <= 0, or above `MAX_PRICE_CENTS`.
 */
export function parsePesosToCents(raw: string): number | null {
  const total = parseNonNegativePesosToCents(raw);
  if (total === null || total <= 0) return null;
  return total;
}

const WHOLE_FORMATTER = new Intl.NumberFormat("es-MX");

/** Formats integer cents as a localized MXN currency string (e.g. "$28.50"). */
export function formatCents(cents: number): string {
  const negative = cents < 0;
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${negative ? "-" : ""}$${WHOLE_FORMATTER.format(whole)}.${remainder}`;
}

/** Formats integer cents as a plain decimal string for form inputs ("28.50"). */
export function formatCentsInput(cents: number): string {
  const abs = Math.abs(Math.trunc(cents));
  const whole = Math.floor(abs / 100);
  const remainder = String(abs % 100).padStart(2, "0");
  return `${whole}.${remainder}`;
}
