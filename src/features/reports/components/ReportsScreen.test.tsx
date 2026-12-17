import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TicketPreviewModal } from "@/features/hardware/components/TicketPreviewModal";
import type { PrintTicketResult } from "@/features/hardware/schemas";
import { resetHardwareUiStore } from "@/stores/hardwareUi";
import { resetNavigationStore } from "@/stores/navigation";

import type { ReportsSnapshot } from "../schemas";
import { ReportsScreen } from "./ReportsScreen";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

const SAMPLE_REPORT: ReportsSnapshot = {
  fromDate: "2026-06-09",
  toDate: "2026-06-15",
  previousFromDate: "2026-06-02",
  previousToDate: "2026-06-08",
  summary: {
    totalCollectedCents: 25000,
    cashCents: 15000,
    cardCents: 7000,
    transferCents: 3000,
    paymentCount: 3,
    ordersCreated: 2,
    ordersBilledCents: 30000,
    averageTicketCents: 15000,
  },
  previousSummary: {
    totalCollectedCents: 12500,
    cashCents: 12500,
    cardCents: 0,
    transferCents: 0,
    paymentCount: 1,
    ordersCreated: 1,
    ordersBilledCents: 12500,
    averageTicketCents: 12500,
  },
  dailySales: [
    {
      date: "2026-06-14",
      totalCents: 10000,
      cashCents: 10000,
      cardCents: 0,
      transferCents: 0,
      paymentCount: 1,
      ordersCreated: 1,
    },
    {
      date: "2026-06-15",
      totalCents: 15000,
      cashCents: 5000,
      cardCents: 7000,
      transferCents: 3000,
      paymentCount: 2,
      ordersCreated: 1,
    },
  ],
  topServices: [
    {
      serviceId: 1,
      serviceName: "Lavado por kilo",
      pricingType: "kg",
      orderCount: 2,
      lineCount: 2,
      totalQuantityOrGrams: 5500,
      totalRevenueCents: 16500,
    },
  ],
  demand: {
    byWeekday: [
      { weekday: 1, ordersCount: 2, billedCents: 30000 },
      { weekday: 2, ordersCount: 0, billedCents: 0 },
      { weekday: 3, ordersCount: 0, billedCents: 0 },
      { weekday: 4, ordersCount: 0, billedCents: 0 },
      { weekday: 5, ordersCount: 0, billedCents: 0 },
      { weekday: 6, ordersCount: 0, billedCents: 0 },
      { weekday: 7, ordersCount: 0, billedCents: 0 },
    ],
    byTimeSlot: [
      { slot: "morning", ordersCount: 1, billedCents: 15000 },
      { slot: "midday", ordersCount: 0, billedCents: 0 },
      { slot: "afternoon", ordersCount: 1, billedCents: 15000 },
    ],
    busiestWeekday: 1,
    slowestWeekday: 2,
  },
  customers: {
    topCustomers: [
      {
        customerId: 1,
        customerName: "María López",
        customerPhone: "9512487599",
        orderCount: 2,
        totalBilledCents: 30000,
        pendingBalanceCents: 5000,
      },
    ],
    inactiveCustomers: [
      {
        customerId: 2,
        customerName: "Luis Pérez",
        customerPhone: "9519998877",
        totalOrders: 4,
        lifetimeBilledCents: 48000,
        lastOrderAt: "2026-04-20T16:00:00.000Z",
        daysSinceLastOrder: 56,
      },
    ],
  },
  operations: {
    inProgressBalanceCents: 4000,
    readyBalanceCents: 5000,
    deliveredBalanceCents: 2500,
    totalReceivablesCents: 11500,
    avgTurnaroundHours: 24,
    overdueDueCount: 1,
    dueTodayCount: 0,
    urgentOrders: [
      {
        orderId: 5,
        folio: "ORD-0005",
        customerName: "Carlos Ruiz",
        customerPhone: "9510001122",
        status: "in_progress",
        dueAt: "2026-06-15T12:00:00.000Z",
        isOverdue: true,
        balanceCents: 4000,
      },
    ],
  },
  unclaimed: {
    thresholdDays: 30,
    storedCount: 1,
    warningCount: 0,
    overdueCount: 1,
    totalValueCents: 13500,
    pendingBalanceCents: 5000,
    oldestItems: [
      {
        orderId: 9,
        folio: "ORD-0009",
        customerName: "Rosa Méndez",
        customerPhone: "9511112233",
        itemSummary: "Cobertor matrimonial",
        itemCount: 1,
        totalCents: 13500,
        balanceCents: 5000,
        readyAt: "2026-05-01T12:00:00.000Z",
        daysWaiting: 45,
        aging: "overdue",
        location: "Anaquel B-1",
        contactNotes: "",
        disposition: "stored",
        disposedReason: "",
        disposedByName: null,
        disposedAt: null,
      },
    ],
  },
};

function renderReports() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ReportsScreen />
      <TicketPreviewModal />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedInvoke.mockReset();
  resetNavigationStore();
  resetHardwareUiStore();
});

describe("ReportsScreen", () => {
  it("renders KPI deltas, switches insight tabs, and prints sales summary", async () => {
    const user = userEvent.setup();
    const reportTicket: PrintTicketResult = {
      driver: "mock",
      kind: "report",
      folio: null,
      reprint: false,
      simulated: true,
      paperWidthMm: 80,
      preview: "RESUMEN DE VENTAS\nTOTAL COBRADO $250.00",
    };

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_reports") return Promise.resolve(SAMPLE_REPORT);
      if (cmd === "print_sales_report") return Promise.resolve(reportTicket);
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderReports();

    // Sales tab + KPI comparative delta (+100% vs previous)
    expect(await screen.findByText("$250.00")).toBeInTheDocument();
    expect(screen.getAllByText("+100% vs. anterior").length).toBeGreaterThan(0);
    expect(screen.getByText("Lavado por kilo")).toBeInTheDocument();

    // Demand tab
    await user.click(screen.getByRole("tab", { name: "Días y horarios pico" }));
    expect(screen.getByText("Día de mayor demanda")).toBeInTheDocument();
    expect(screen.getByText("Lunes")).toBeInTheDocument();
    expect(screen.getByText("Martes")).toBeInTheDocument();

    // Customers tab (VIP + inactive win-back)
    await user.click(screen.getByRole("tab", { name: "Clientes VIP y rescate" }));
    expect(screen.getByText("María López")).toBeInTheDocument();
    expect(screen.getByText("Luis Pérez")).toBeInTheDocument();
    expect(screen.getByText("Hace 56 d")).toBeInTheDocument();

    // Operations tab (receivables, turnaround, urgent & unclaimed)
    await user.click(screen.getByRole("tab", { name: "Operación y cobranza" }));
    expect(screen.getByText("1 día")).toBeInTheDocument();
    expect(screen.getByText("ORD-0005")).toBeInTheDocument();
    expect(screen.getByText("ORD-0009")).toBeInTheDocument();

    // Print thermal sales report summary
    await user.click(screen.getByRole("button", { name: "Imprimir resumen" }));
    const dialog = await screen.findByRole("dialog", {
      name: /Vista previa — Resumen de ventas/,
    });
    expect(dialog).toHaveTextContent("RESUMEN DE VENTAS");
  });

  it("shows validation alert when start date is after end date", async () => {
    const user = userEvent.setup();
    mockedInvoke.mockResolvedValue(SAMPLE_REPORT);

    renderReports();
    await screen.findByText("$250.00");

    const fromInput = screen.getByLabelText("Fecha inicial");
    const toInput = screen.getByLabelText("Fecha final");
    await user.clear(fromInput);
    await user.type(fromInput, "2026-06-20");
    await user.clear(toInput);
    await user.type(toInput, "2026-06-10");

    expect(
      await screen.findByText("La fecha inicial no puede ser posterior a la fecha final."),
    ).toBeInTheDocument();
  });
});
