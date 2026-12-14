import { describe, expect, it } from "vitest";

import {
  computePeriodDelta,
  formatTurnaroundHours,
  getPresetRange,
  reportsSnapshotSchema,
} from "./schemas";

describe("reports schemas and helpers", () => {
  it("computes local date ranges for presets", () => {
    const ref = new Date(2026, 5, 15, 14, 30);
    expect(getPresetRange("today", ref)).toEqual({
      fromDate: "2026-06-15",
      toDate: "2026-06-15",
    });
    expect(getPresetRange("7d", ref)).toEqual({
      fromDate: "2026-06-09",
      toDate: "2026-06-15",
    });
    expect(getPresetRange("30d", ref)).toEqual({
      fromDate: "2026-05-17",
      toDate: "2026-06-15",
    });
    expect(getPresetRange("month", ref)).toEqual({
      fromDate: "2026-06-01",
      toDate: "2026-06-15",
    });
  });

  it("computes comparative deltas vs previous period", () => {
    expect(computePeriodDelta(15000, 10000)).toEqual({
      direction: "up",
      label: "+50% vs. anterior",
    });
    expect(computePeriodDelta(8000, 10000)).toEqual({
      direction: "down",
      label: "-20% vs. anterior",
    });
    expect(computePeriodDelta(5000, 0)).toEqual({
      direction: "up",
      label: "Nuevo vs. anterior",
    });
    expect(computePeriodDelta(0, 0)).toEqual({
      direction: "flat",
      label: "0% vs. anterior",
    });
  });

  it("formats integer turnaround hours in Spanish", () => {
    expect(formatTurnaroundHours(null)).toBe("Sin datos");
    expect(formatTurnaroundHours(14)).toBe("14 h");
    expect(formatTurnaroundHours(24)).toBe("1 día");
    expect(formatTurnaroundHours(48)).toBe("2 días");
    expect(formatTurnaroundHours(30)).toBe("1 d 6 h");
  });

  it("parses full report snapshot payload", () => {
    const summary = {
      totalCollectedCents: 16000,
      cashCents: 10000,
      cardCents: 6000,
      transferCents: 0,
      paymentCount: 2,
      ordersCreated: 2,
      ordersBilledCents: 27000,
      averageTicketCents: 13500,
    };
    const parsed = reportsSnapshotSchema.parse({
      fromDate: "2026-06-09",
      toDate: "2026-06-15",
      previousFromDate: "2026-06-02",
      previousToDate: "2026-06-08",
      summary,
      previousSummary: { ...summary, totalCollectedCents: 8000 },
      dailySales: [],
      topServices: [],
      demand: {
        byWeekday: [{ weekday: 1, ordersCount: 2, billedCents: 27000 }],
        byTimeSlot: [{ slot: "morning", ordersCount: 2, billedCents: 27000 }],
        busiestWeekday: 1,
        slowestWeekday: 7,
      },
      customers: {
        topCustomers: [],
        inactiveCustomers: [],
      },
      operations: {
        inProgressBalanceCents: 0,
        readyBalanceCents: 11000,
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
    });
    expect(parsed.operations.avgTurnaroundHours).toBe(24);
  });
});
