import type { PricingType } from "@/features/services/schemas";

/**
 * Computes an order line subtotal in integer cents using exact integer math
 * (matching the Rust backend: piece = price * qty, kg = half-up round of
 * price * grams / 1000, minimum 1 cent for positive inputs).
 */
export function calculateItemSubtotalCents(
  pricingType: PricingType,
  quantityOrGrams: number,
  unitPriceCents: number,
): number {
  if (
    !Number.isSafeInteger(quantityOrGrams) ||
    !Number.isSafeInteger(unitPriceCents) ||
    quantityOrGrams <= 0 ||
    unitPriceCents <= 0
  ) {
    return 0;
  }

  const qty = BigInt(quantityOrGrams);
  const price = BigInt(unitPriceCents);

  if (pricingType === "piece") {
    return Number(price * qty);
  }

  const rounded = (price * qty + 500n) / 1000n;
  return Number(rounded > 0n ? rounded : 1n);
}

export function calculateOrderTotalCents(
  items: ReadonlyArray<{
    pricingType: PricingType;
    quantityOrGrams: number;
    unitPriceCents: number;
  }>,
): number {
  let total = 0;
  for (const item of items) {
    total += calculateItemSubtotalCents(
      item.pricingType,
      item.quantityOrGrams,
      item.unitPriceCents,
    );
  }
  return total;
}
