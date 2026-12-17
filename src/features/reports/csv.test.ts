import { describe, expect, it } from "vitest";

import { buildReportsCsv } from "./csv";
import type { ReportsSnapshot } from "./schemas";

const REPORT: ReportsSnapshot = {
  fromDate: "2026-06-09",
  toDate: "2026-06-15",
  previousFromDate: "2026-06-02",
  previousToDate: "2026-06-08",
  summary: {
    totalCollectedCents: 16000,
    cashCents: 10000,
    cardCents: 6000,
    transferCents: 0,
    paymentCount: 2,
    ordersCreated: 2,
    ordersBilledCents: 27000,
    averageTicketCents: 13500,
  },
  previousSummary: {
    totalCollectedCents: 8000,
    cashCents: 8000,
    cardCents: 0,
    transferCents: 0,
    paymentCount: 1,
    ordersCreated: 1,
    ordersBilledCents: 8000,
    averageTicketCents: 8000,
  },
  dailySales: [
    {
      date: "2026-06-15",
      totalCents: 16000,
      cashCents: 10000,
      cardCents: 6000,
      transferCents: 0,
      paymentCount: 2,
      ordersCreated: 2,
    },
  ],
  topServices: [
    {
      serviceId: 1,
      serviceName: 'Lavado "Express", kilo',
      pricingType: "kg",
      orderCount: 2,
      lineCount: 2,
      totalQuantityOrGrams: 5000,
      totalRevenueCents: 15000,
    },
  ],
  demand: {
    byWeekday: [],
    byTimeSlot: [],
    busiestWeekday: 1,
    slowestWeekday: 7,
  },
  customers: {
    topCustomers: [
      {
        customerId: 1,
        customerName: "=SUM(A1)",
        customerPhone: "9512487599",
        orderCount: 2,
        totalBilledCents: 27000,
        pendingBalanceCents: 11000,
      },
    ],
    inactiveCustomers: [],
  },
  operations: {
    inProgressBalanceCents: 0,
    readyBalanceCents: 11000,
    deliveredBalanceCents: 0,
    totalReceivablesCents: 11000,
    avgTurnaroundHours: 24,
    overdueDueCount: 0,
    dueTodayCount: 0,
    urgentOrders: [],
  },
  unclaimed: {
    thresholdDays: 30,
    storedCount: 1,
    warningCount: 0,
    overdueCount: 1,
    totalValueCents: 21000,
    pendingBalanceCents: 11000,
    oldestItems: [],
  },
};

describe("buildReportsCsv", () => {
  it("generates UTF-8 BOM CSV with escaped quotes and neutralized formula prefixes", () => {
    const csv = buildReportsCsv(REPORT);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv).toContain("Total cobrado (MXN),160.00");
    expect(csv).toContain('"Lavado ""Express"", kilo",2,5 kg,150.00');
    expect(csv).toContain("'=SUM(A1),9512487599,2,270.00,110.00");
  });
});
