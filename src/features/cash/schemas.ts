import { z } from "zod";

import { parseNonNegativePesosToCents, parsePesosToCents } from "@/lib/money";

export const CASH_REASON_MAX = 200;
export const CASH_NOTES_MAX = 500;

export const cashMovementTypeSchema = z.enum(["opening", "in", "out", "drawer_open"]);
export type CashMovementType = z.infer<typeof cashMovementTypeSchema>;

export const manualMovementKindSchema = z.enum(["in", "out"]);
export type ManualMovementKind = z.infer<typeof manualMovementKindSchema>;

export const CASH_MOVEMENT_LABELS: Record<CashMovementType, string> = {
  opening: "Fondo inicial",
  in: "Entrada de efectivo",
  out: "Salida de efectivo",
  drawer_open: "Apertura de cajón",
};

export const MANUAL_MOVEMENT_LABELS: Record<ManualMovementKind, string> = {
  in: "Entrada",
  out: "Salida",
};

export const cashMovementSchema = z.object({
  id: z.number().int().positive(),
  movementType: cashMovementTypeSchema,
  amountCents: z.number().int().nonnegative(),
  reason: z.string(),
  createdByName: z.string(),
  authorizedByName: z.string().nullable(),
  createdAt: z.string(),
});

export type CashMovement = z.infer<typeof cashMovementSchema>;

export const openSessionSummarySchema = z.object({
  openingMovementId: z.number().int().positive(),
  openedAt: z.string(),
  openedById: z.number().int().positive(),
  openedByName: z.string(),
  openingCents: z.number().int().nonnegative(),
  cashSalesCents: z.number().int().nonnegative(),
  cardSalesCents: z.number().int().nonnegative(),
  transferSalesCents: z.number().int().nonnegative(),
  cashInCents: z.number().int().nonnegative(),
  cashOutCents: z.number().int().nonnegative(),
  expectedCents: z.number().int(),
  paymentCount: z.number().int().nonnegative(),
  drawerOpenCount: z.number().int().nonnegative(),
  movements: z.array(cashMovementSchema),
});

export type OpenSessionSummary = z.infer<typeof openSessionSummarySchema>;

export const cashClosingSchema = z.object({
  id: z.number().int().positive(),
  periodStartAt: z.string(),
  openingCents: z.number().int().nonnegative(),
  cashSalesCents: z.number().int().nonnegative(),
  cardSalesCents: z.number().int().nonnegative(),
  transferSalesCents: z.number().int().nonnegative(),
  cashInCents: z.number().int().nonnegative(),
  cashOutCents: z.number().int().nonnegative(),
  expectedCents: z.number().int(),
  countedCents: z.number().int().nonnegative(),
  differenceCents: z.number().int(),
  drawerOpenCount: z.number().int().nonnegative(),
  notes: z.string(),
  openedById: z.number().int().positive(),
  openedByName: z.string(),
  closedById: z.number().int().positive(),
  closedByName: z.string(),
  closedAt: z.string(),
});

export type CashClosing = z.infer<typeof cashClosingSchema>;

export const cashClosingDetailSchema = cashClosingSchema.extend({
  movements: z.array(cashMovementSchema),
});

export type CashClosingDetail = z.infer<typeof cashClosingDetailSchema>;

export const cashRegisterStateSchema = z.object({
  isOpen: z.boolean(),
  session: openSessionSummarySchema.nullable(),
  lastClosing: cashClosingSchema.nullable(),
});

export type CashRegisterState = z.infer<typeof cashRegisterStateSchema>;

export const openCashRegisterFormSchema = z
  .object({
    amount: z.string().trim(),
    notes: z.string().trim().max(CASH_REASON_MAX, `Máximo ${CASH_REASON_MAX} caracteres.`),
  })
  .superRefine((data, ctx) => {
    if (parseNonNegativePesosToCents(data.amount) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "Ingresa un monto inicial válido (0 o mayor, ej. 500.00).",
      });
    }
  })
  .transform((data) => ({
    openingCents: parseNonNegativePesosToCents(data.amount) as number,
    notes: data.notes,
  }));

export type OpenCashRegisterPayload = z.infer<typeof openCashRegisterFormSchema>;

export const cashMovementFormSchema = z
  .object({
    kind: manualMovementKindSchema,
    amount: z.string().trim(),
    reason: z
      .string()
      .trim()
      .min(1, "Ingresa el motivo del movimiento.")
      .max(CASH_REASON_MAX, `Máximo ${CASH_REASON_MAX} caracteres.`),
  })
  .superRefine((data, ctx) => {
    if (parsePesosToCents(data.amount) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["amount"],
        message: "Ingresa un monto válido mayor a $0.00.",
      });
    }
  })
  .transform((data) => ({
    kind: data.kind,
    amountCents: parsePesosToCents(data.amount) as number,
    reason: data.reason,
  }));

export type RecordCashMovementPayload = z.infer<typeof cashMovementFormSchema>;

export const closeCashRegisterFormSchema = z
  .object({
    counted: z.string().trim(),
    notes: z.string().trim().max(CASH_NOTES_MAX, `Máximo ${CASH_NOTES_MAX} caracteres.`),
  })
  .superRefine((data, ctx) => {
    if (parseNonNegativePesosToCents(data.counted) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["counted"],
        message: "Ingresa el efectivo contado (0 o mayor).",
      });
    }
  })
  .transform((data) => ({
    countedCents: parseNonNegativePesosToCents(data.counted) as number,
    notes: data.notes,
  }));

export type CloseCashRegisterPayload = z.infer<typeof closeCashRegisterFormSchema>;

export interface MxnDenomination {
  readonly key: string;
  readonly label: string;
  readonly cents: number;
  readonly kind: "bill" | "coin";
}

export const MXN_DENOMINATIONS: readonly MxnDenomination[] = [
  { key: "1000", label: "$1,000", cents: 100_000, kind: "bill" },
  { key: "500", label: "$500", cents: 50_000, kind: "bill" },
  { key: "200", label: "$200", cents: 20_000, kind: "bill" },
  { key: "100", label: "$100", cents: 10_000, kind: "bill" },
  { key: "50", label: "$50", cents: 5_000, kind: "bill" },
  { key: "20", label: "$20", cents: 2_000, kind: "bill" },
  { key: "10", label: "$10", cents: 1_000, kind: "coin" },
  { key: "5", label: "$5", cents: 500, kind: "coin" },
  { key: "2", label: "$2", cents: 200, kind: "coin" },
  { key: "1", label: "$1", cents: 100, kind: "coin" },
  { key: "0.50", label: "$0.50", cents: 50, kind: "coin" },
];

/** Sums MXN denomination piece counts into exact integer cents. */
export function calculateDenominationsTotalCents(counts: Readonly<Record<string, number>>): number {
  let total = 0;
  for (const denom of MXN_DENOMINATIONS) {
    const qty = counts[denom.key] ?? 0;
    if (Number.isSafeInteger(qty) && qty > 0) {
      total += qty * denom.cents;
    }
  }
  return total;
}

/** Formats a closing numeric id into its printable folio (`CORTE-0001`). */
export function formatClosingFolio(id: number): string {
  return `CORTE-${String(id).padStart(4, "0")}`;
}
