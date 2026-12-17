import type { Customer } from "./schemas";

const ACCENT_FOLD_MAP: Record<string, string> = {
  á: "a",
  à: "a",
  â: "a",
  ä: "a",
  ã: "a",
  å: "a",
  é: "e",
  è: "e",
  ê: "e",
  ë: "e",
  í: "i",
  ì: "i",
  î: "i",
  ï: "i",
  ó: "o",
  ò: "o",
  ô: "o",
  ö: "o",
  õ: "o",
  ú: "u",
  ù: "u",
  û: "u",
  ü: "u",
  ý: "y",
  ÿ: "y",
  ç: "c",
};

/**
 * Normalizes a customer name for duplicate detection:
 * trims, collapses consecutive whitespace, lowercases, and folds common Latin accents while preserving `ñ`.
 */
export function normalizeCustomerName(name: string): string {
  const collapsed = name.trim().replace(/\s+/g, " ").toLowerCase();
  let result = "";
  for (const ch of collapsed) {
    result += ACCENT_FOLD_MAP[ch] ?? ch;
  }
  return result;
}

/**
 * Normalizes a phone number to digits only, stripping Mexican `+52` / `+52 1` prefixes
 * when the input explicitly starts with `+52`.
 */
export function normalizeCustomerPhone(phone: string): string {
  const trimmed = phone.trim();
  const digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("+52")) {
    if (digits.length === 13 && digits.startsWith("521")) {
      return digits.slice(3);
    }
    if (digits.length === 12 && digits.startsWith("52")) {
      return digits.slice(2);
    }
  }
  return digits;
}

export type DuplicateReason = "both" | "name" | "phone";

export interface CustomerDuplicateMatch {
  customer: Customer;
  reason: DuplicateReason;
}

export interface CustomerDuplicateCheck {
  /** Active customer with an exact normalized name or phone match (blocks saving). */
  exactActive: CustomerDuplicateMatch | null;
  /** Archived customer with an exact normalized name or phone match (offers reactivation). */
  exactArchived: CustomerDuplicateMatch | null;
  /** Active customers with partial name or phone overlap (soft suggestion, up to 3). */
  similarActive: Customer[];
}

export function duplicateReasonLabel(reason: DuplicateReason): string {
  switch (reason) {
    case "both":
      return "este nombre y teléfono";
    case "name":
      return "este nombre";
    case "phone":
      return "este teléfono";
  }
}

export function findCustomerDuplicates(
  customers: readonly Customer[],
  draft: { name: string; phone: string },
  excludeId?: number,
): CustomerDuplicateCheck {
  const normName = normalizeCustomerName(draft.name);
  const normPhone = normalizeCustomerPhone(draft.phone);

  if (!normName && !normPhone) {
    return { exactActive: null, exactArchived: null, similarActive: [] };
  }

  let exactActive: CustomerDuplicateMatch | null = null;
  let exactArchived: CustomerDuplicateMatch | null = null;
  const similarActive: Customer[] = [];

  for (const customer of customers) {
    if (excludeId !== undefined && customer.id === excludeId) continue;

    const cName = normalizeCustomerName(customer.name);
    const cPhone = normalizeCustomerPhone(customer.phone);

    const nameExact = normName.length > 0 && cName === normName;
    const phoneExact = normPhone.length > 0 && cPhone === normPhone;

    if (nameExact || phoneExact) {
      const reason: DuplicateReason =
        nameExact && phoneExact ? "both" : nameExact ? "name" : "phone";
      const match: CustomerDuplicateMatch = { customer, reason };
      if (customer.active) {
        if (!exactActive || (reason === "both" && exactActive.reason !== "both")) {
          exactActive = match;
        }
      } else if (!exactArchived || (reason === "both" && exactArchived.reason !== "both")) {
        exactArchived = match;
      }
      continue;
    }

    if (customer.active && similarActive.length < 3) {
      const nameSimilar =
        normName.length >= 3 &&
        (cName.includes(normName) || (cName.length >= 3 && normName.includes(cName)));
      const phoneSimilar =
        normPhone.length >= 7 &&
        (cPhone.includes(normPhone) || (cPhone.length >= 7 && normPhone.includes(cPhone)));
      if (nameSimilar || phoneSimilar) {
        similarActive.push(customer);
      }
    }
  }

  return { exactActive, exactArchived, similarActive };
}
