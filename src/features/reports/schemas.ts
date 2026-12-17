import { z } from "zod";

import { inventoryItemSchema } from "@/features/inventory/schemas";
import { orderStatusSchema } from "@/features/orders/schemas";
import { pricingTypeSchema } from "@/features/services/schemas";

export const salesSummarySchema = z.object({
  totalCollectedCents: z.number().int().nonnegative(),
  cashCents: z.number().int().nonnegative(),
  cardCents: z.number().int().nonnegative(),
  transferCents: z.number().int().nonnegative(),
  paymentCount: z.number().int().nonnegative(),
  ordersCreated: z.number().int().nonnegative(),
  ordersBilledCents: z.number().int().nonnegative(),
  averageTicketCents: z.number().int().nonnegative(),
});
export type SalesSummary = z.infer<typeof salesSummarySchema>;

export const dailySalesRowSchema = z.object({
  date: z.string(),
  totalCents: z.number().int().nonnegative(),
  cashCents: z.number().int().nonnegative(),
  cardCents: z.number().int().nonnegative(),
  transferCents: z.number().int().nonnegative(),
  paymentCount: z.number().int().nonnegative(),
  ordersCreated: z.number().int().nonnegative(),
});
export type DailySalesRow = z.infer<typeof dailySalesRowSchema>;

export const topServiceRowSchema = z.object({
  serviceId: z.number().int().positive(),
  serviceName: z.string(),
  pricingType: pricingTypeSchema,
  orderCount: z.number().int().nonnegative(),
  lineCount: z.number().int().nonnegative(),
  totalQuantityOrGrams: z.number().int().nonnegative(),
  totalRevenueCents: z.number().int().nonnegative(),
});
export type TopServiceRow = z.infer<typeof topServiceRowSchema>;

export const timeSlotSchema = z.enum(["morning", "midday", "afternoon"]);
export type TimeSlot = z.infer<typeof timeSlotSchema>;

export const TIME_SLOT_LABELS: Record<TimeSlot, string> = {
  morning: "Mañana (antes de 12 h)",
  midday: "Mediodía (12 a 16 h)",
  afternoon: "Tarde (16 h en adelante)",
};

export const WEEKDAY_SHORT_LABELS: Record<number, string> = {
  1: "Lun",
  2: "Mar",
  3: "Mié",
  4: "Jue",
  5: "Vie",
  6: "Sáb",
  7: "Dom",
};

export const WEEKDAY_FULL_LABELS: Record<number, string> = {
  1: "Lunes",
  2: "Martes",
  3: "Miércoles",
  4: "Jueves",
  5: "Viernes",
  6: "Sábado",
  7: "Domingo",
};

export const weekdayDemandRowSchema = z.object({
  weekday: z.number().int().min(1).max(7),
  ordersCount: z.number().int().nonnegative(),
  billedCents: z.number().int().nonnegative(),
});
export type WeekdayDemandRow = z.infer<typeof weekdayDemandRowSchema>;

export const timeSlotDemandRowSchema = z.object({
  slot: timeSlotSchema,
  ordersCount: z.number().int().nonnegative(),
  billedCents: z.number().int().nonnegative(),
});
export type TimeSlotDemandRow = z.infer<typeof timeSlotDemandRowSchema>;

export const demandBreakdownSchema = z.object({
  byWeekday: z.array(weekdayDemandRowSchema),
  byTimeSlot: z.array(timeSlotDemandRowSchema),
  busiestWeekday: z.number().int().min(1).max(7).nullable(),
  slowestWeekday: z.number().int().min(1).max(7).nullable(),
});
export type DemandBreakdown = z.infer<typeof demandBreakdownSchema>;

export const topCustomerRowSchema = z.object({
  customerId: z.number().int().positive(),
  customerName: z.string(),
  customerPhone: z.string(),
  orderCount: z.number().int().nonnegative(),
  totalBilledCents: z.number().int().nonnegative(),
  pendingBalanceCents: z.number().int().nonnegative(),
});
export type TopCustomerRow = z.infer<typeof topCustomerRowSchema>;

export const inactiveCustomerRowSchema = z.object({
  customerId: z.number().int().positive(),
  customerName: z.string(),
  customerPhone: z.string(),
  totalOrders: z.number().int().nonnegative(),
  lifetimeBilledCents: z.number().int().nonnegative(),
  lastOrderAt: z.string(),
  daysSinceLastOrder: z.number().int().nonnegative(),
});
export type InactiveCustomerRow = z.infer<typeof inactiveCustomerRowSchema>;

export const customerInsightsSchema = z.object({
  topCustomers: z.array(topCustomerRowSchema),
  inactiveCustomers: z.array(inactiveCustomerRowSchema),
});
export type CustomerInsights = z.infer<typeof customerInsightsSchema>;

export const urgentOrderRowSchema = z.object({
  orderId: z.number().int().positive(),
  folio: z.string(),
  customerName: z.string(),
  customerPhone: z.string(),
  status: orderStatusSchema,
  dueAt: z.string(),
  isOverdue: z.boolean(),
  balanceCents: z.number().int().nonnegative(),
});
export type UrgentOrderRow = z.infer<typeof urgentOrderRowSchema>;

export const operationsHealthSchema = z.object({
  inProgressBalanceCents: z.number().int().nonnegative(),
  readyBalanceCents: z.number().int().nonnegative(),
  deliveredBalanceCents: z.number().int().nonnegative().default(0),
  totalReceivablesCents: z.number().int().nonnegative(),
  avgTurnaroundHours: z.number().int().nonnegative().nullable(),
  overdueDueCount: z.number().int().nonnegative(),
  dueTodayCount: z.number().int().nonnegative(),
  urgentOrders: z.array(urgentOrderRowSchema),
});
export type OperationsHealth = z.infer<typeof operationsHealthSchema>;

export const unclaimedSummarySchema = z.object({
  thresholdDays: z.number().int().positive(),
  storedCount: z.number().int().nonnegative(),
  warningCount: z.number().int().nonnegative(),
  overdueCount: z.number().int().nonnegative(),
  totalValueCents: z.number().int().nonnegative(),
  pendingBalanceCents: z.number().int().nonnegative(),
  oldestItems: z.array(inventoryItemSchema),
});
export type UnclaimedSummary = z.infer<typeof unclaimedSummarySchema>;

export const reportsSnapshotSchema = z.object({
  fromDate: z.string(),
  toDate: z.string(),
  previousFromDate: z.string(),
  previousToDate: z.string(),
  summary: salesSummarySchema,
  previousSummary: salesSummarySchema,
  dailySales: z.array(dailySalesRowSchema),
  topServices: z.array(topServiceRowSchema),
  demand: demandBreakdownSchema,
  customers: customerInsightsSchema,
  operations: operationsHealthSchema,
  unclaimed: unclaimedSummarySchema,
});
export type ReportsSnapshot = z.infer<typeof reportsSnapshotSchema>;

export type ReportPreset = "today" | "7d" | "30d" | "month" | "custom";

export interface PeriodDelta {
  direction: "up" | "down" | "flat";
  label: string;
}

/** Computes a human-readable percentage trend vs the previous equal period. */
export function computePeriodDelta(current: number, previous: number): PeriodDelta {
  if (current === previous) {
    return { direction: "flat", label: "0% vs. anterior" };
  }
  if (previous === 0) {
    return { direction: "up", label: "Nuevo vs. anterior" };
  }
  const pct = Math.round(((current - previous) * 100) / previous);
  if (pct === 0) {
    return { direction: "flat", label: "0% vs. anterior" };
  }
  return {
    direction: pct > 0 ? "up" : "down",
    label: `${pct > 0 ? "+" : ""}${pct}% vs. anterior`,
  };
}

/** Formats integer turnaround hours into readable Spanish (`18 h`, `1 d 6 h`, `2 días`). */
export function formatTurnaroundHours(hours: number | null): string {
  if (hours === null) return "Sin datos";
  if (hours < 24) return `${hours} h`;
  const days = Math.floor(hours / 24);
  const rem = hours % 24;
  if (rem === 0) return days === 1 ? "1 día" : `${days} días`;
  return `${days} d ${rem} h`;
}

/** Formats a local JS Date as `YYYY-MM-DD`. */
export function toLocalDateString(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

export function getPresetRange(
  preset: Exclude<ReportPreset, "custom">,
  now: Date = new Date(),
): { fromDate: string; toDate: string } {
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const toDate = toLocalDateString(today);

  if (preset === "today") {
    return { fromDate: toDate, toDate };
  }
  if (preset === "7d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 6);
    return { fromDate: toLocalDateString(start), toDate };
  }
  if (preset === "30d") {
    const start = new Date(today);
    start.setDate(start.getDate() - 29);
    return { fromDate: toLocalDateString(start), toDate };
  }
  const monthStart = new Date(today.getFullYear(), today.getMonth(), 1);
  return { fromDate: toLocalDateString(monthStart), toDate };
}

function parseYmdLocal(ymd: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd);
  if (!match) return null;
  const year = Number.parseInt(match[1] ?? "0", 10);
  const month = Number.parseInt(match[2] ?? "0", 10);
  const day = Number.parseInt(match[3] ?? "0", 10);
  return new Date(year, month - 1, day);
}

const SHORT_DAY_FORMATTER = new Intl.DateTimeFormat("es-MX", {
  day: "2-digit",
  month: "short",
});

const FULL_DAY_FORMATTER = new Intl.DateTimeFormat("es-MX", {
  weekday: "short",
  day: "2-digit",
  month: "short",
  year: "numeric",
});

export function formatShortDay(ymd: string): string {
  const date = parseYmdLocal(ymd);
  return date ? SHORT_DAY_FORMATTER.format(date) : ymd;
}

export function formatFullDay(ymd: string): string {
  const date = parseYmdLocal(ymd);
  return date ? FULL_DAY_FORMATTER.format(date) : ymd;
}
