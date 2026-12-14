import { z } from "zod";

export const LOCATION_MAX = 60;
export const CONTACT_NOTES_MAX = 300;
export const DISPOSED_REASON_MAX = 300;
export const MIN_UNCLAIMED_DAYS = 1;
export const MAX_UNCLAIMED_DAYS = 365;

export const storageDispositionSchema = z.enum(["stored", "donated", "liquidated", "discarded"]);
export type StorageDisposition = z.infer<typeof storageDispositionSchema>;

export const abandonmentDispositionSchema = z.enum(["donated", "liquidated", "discarded"]);
export type AbandonmentDisposition = z.infer<typeof abandonmentDispositionSchema>;

export const agingBucketSchema = z.enum(["normal", "warning", "overdue", "disposed"]);
export type AgingBucket = z.infer<typeof agingBucketSchema>;

export const DISPOSITION_LABELS: Record<StorageDisposition, string> = {
  stored: "En resguardo",
  donated: "Donada",
  liquidated: "Liquidación",
  discarded: "Descartada",
};

export const ABANDONMENT_LABELS: Record<AbandonmentDisposition, string> = {
  donated: "Donada",
  liquidated: "Liquidación",
  discarded: "Descartada",
};

export const AGING_LABELS: Record<AgingBucket, string> = {
  normal: "En tiempo",
  warning: "Por vencer",
  overdue: "Rezagada",
  disposed: "Dada de baja",
};

export const inventoryItemSchema = z.object({
  orderId: z.number().int().positive(),
  folio: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  itemSummary: z.string(),
  itemCount: z.number().int().nonnegative(),
  totalCents: z.number().int().positive(),
  balanceCents: z.number().int().nonnegative(),
  readyAt: z.string(),
  daysWaiting: z.number().int().nonnegative(),
  aging: agingBucketSchema,
  location: z.string(),
  contactNotes: z.string(),
  disposition: storageDispositionSchema,
  disposedReason: z.string(),
  disposedByName: z.string().nullable(),
  disposedAt: z.string().nullable(),
});
export type InventoryItem = z.infer<typeof inventoryItemSchema>;

export const inventoryOverviewSchema = z.object({
  thresholdDays: z.number().int().min(MIN_UNCLAIMED_DAYS).max(MAX_UNCLAIMED_DAYS),
  storedCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  disposedCount: z.number().int().nonnegative(),
  items: z.array(inventoryItemSchema),
});
export type InventoryOverview = z.infer<typeof inventoryOverviewSchema>;

export const updateStorageFormSchema = z.object({
  location: z.string().trim().max(LOCATION_MAX, `Máximo ${LOCATION_MAX} caracteres.`),
  contactNotes: z.string().trim().max(CONTACT_NOTES_MAX, `Máximo ${CONTACT_NOTES_MAX} caracteres.`),
});
export type UpdateStoragePayload = z.infer<typeof updateStorageFormSchema>;

export const disposeStorageFormSchema = z.object({
  disposition: abandonmentDispositionSchema,
  reason: z.string().trim().max(DISPOSED_REASON_MAX, `Máximo ${DISPOSED_REASON_MAX} caracteres.`),
});
export type DisposeStoragePayload = z.infer<typeof disposeStorageFormSchema>;

export const unclaimedThresholdFormSchema = z
  .string()
  .trim()
  .refine((v) => /^\d+$/.test(v), "Ingresa un número entero de días (1 a 365).")
  .transform((v) => Number.parseInt(v, 10))
  .refine(
    (n) => Number.isSafeInteger(n) && n >= MIN_UNCLAIMED_DAYS && n <= MAX_UNCLAIMED_DAYS,
    `Ingresa entre ${MIN_UNCLAIMED_DAYS} y ${MAX_UNCLAIMED_DAYS} días.`,
  );
