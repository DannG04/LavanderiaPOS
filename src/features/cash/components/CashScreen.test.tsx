import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { TicketPreviewModal } from "@/features/hardware/components/TicketPreviewModal";
import { OrderDetailPanel } from "@/features/orders/components/OrderDetailPanel";
import type { OrderDetail } from "@/features/orders/schemas";
import { IpcError } from "@/lib/ipc";
import { resetCashUiStore } from "@/stores/cashUi";
import { resetHardwareUiStore } from "@/stores/hardwareUi";

import type { CashClosing, CashClosingDetail, CashRegisterState } from "../schemas";
import { CashScreen } from "./CashScreen";
import { OpenCashRegisterDialog } from "./OpenCashRegisterDialog";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeClosedState(lastClosing: CashClosing | null = null): CashRegisterState {
  return {
    isOpen: false,
    session: null,
    lastClosing,
  };
}

function makeOpenState(
  overrides: Partial<NonNullable<CashRegisterState["session"]>> = {},
): CashRegisterState {
  return {
    isOpen: true,
    lastClosing: null,
    session: {
      openingMovementId: 1,
      openedAt: "2026-06-15T14:00:00.000Z",
      openedById: 1,
      openedByName: "Ana Admin",
      openingCents: 50_000,
      cashSalesCents: 12_000,
      cardSalesCents: 5_000,
      transferSalesCents: 3_000,
      cashInCents: 0,
      cashOutCents: 0,
      expectedCents: 62_000,
      paymentCount: 3,
      drawerOpenCount: 1,
      movements: [
        {
          id: 1,
          movementType: "opening",
          amountCents: 50_000,
          reason: "Fondo matutino",
          createdByName: "Ana Admin",
          authorizedByName: null,
          createdAt: "2026-06-15T14:00:00.000Z",
        },
        {
          id: 2,
          movementType: "drawer_open",
          amountCents: 0,
          reason: "Apertura manual de cajón",
          createdByName: "Ana Admin",
          authorizedByName: null,
          createdAt: "2026-06-15T15:00:00.000Z",
        },
      ],
      ...overrides,
    },
  };
}

function makeClosingDetail(overrides: Partial<CashClosingDetail> = {}): CashClosingDetail {
  return {
    id: 7,
    periodStartAt: "2026-06-15T14:00:00.000Z",
    openingCents: 50_000,
    cashSalesCents: 12_000,
    cardSalesCents: 5_000,
    transferSalesCents: 3_000,
    cashInCents: 0,
    cashOutCents: 5_000,
    expectedCents: 57_000,
    countedCents: 57_000,
    differenceCents: 0,
    drawerOpenCount: 1,
    notes: "Cuadró exacto",
    openedById: 1,
    openedByName: "Ana Admin",
    closedById: 1,
    closedByName: "Ana Admin",
    closedAt: "2026-06-15T23:00:00.000Z",
    movements: [
      {
        id: 1,
        movementType: "opening",
        amountCents: 50_000,
        reason: "Fondo matutino",
        createdByName: "Ana Admin",
        authorizedByName: null,
        createdAt: "2026-06-15T14:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function renderCashScreen(canViewHistory: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <CashScreen canViewHistory={canViewHistory} />
      <OpenCashRegisterDialog />
      <TicketPreviewModal />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedInvoke.mockReset();
  resetCashUiStore();
  resetHardwareUiStore();
});

describe("CashScreen", () => {
  it("opens the register, records an outflow, closes with denomination counter, and previews ticket", async () => {
    const user = userEvent.setup();
    let currentState: CashRegisterState = makeClosedState();
    const savedClosing = makeClosingDetail({ countedCents: 58_000, differenceCents: 1_000 });

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_cash_register_state") return Promise.resolve(currentState);
      if (cmd === "open_cash_register") {
        const input = (args as { input: { openingCents: number; notes: string } }).input;
        currentState = makeOpenState({
          openingCents: input.openingCents,
          expectedCents: input.openingCents + 12_000,
        });
        return Promise.resolve(currentState);
      }
      if (cmd === "record_cash_movement") {
        const input = (
          args as { input: { kind: "in" | "out"; amountCents: number; reason: string } }
        ).input;
        currentState = makeOpenState({
          cashOutCents: input.amountCents,
          expectedCents: 50_000 + 12_000 - input.amountCents,
          movements: [
            ...(currentState.session?.movements ?? []),
            {
              id: 3,
              movementType: input.kind,
              amountCents: input.amountCents,
              reason: input.reason,
              createdByName: "Ana Admin",
              authorizedByName: null,
              createdAt: "2026-06-15T16:00:00.000Z",
            },
          ],
        });
        return Promise.resolve(currentState);
      }
      if (cmd === "close_cash_register") {
        currentState = makeClosedState(savedClosing);
        return Promise.resolve(savedClosing);
      }
      if (cmd === "get_cash_closing") {
        return Promise.resolve(savedClosing);
      }
      if (cmd === "print_cash_closing") {
        return Promise.resolve({
          driver: "mock",
          kind: "cash_closing",
          folio: "CORTE-0007",
          reprint: false,
          simulated: true,
          paperWidthMm: 80,
          preview: "CORTE DE CAJA\nCORTE-0007\nSOBRANTE +$10.00",
        });
      }
      return Promise.reject(new Error(`Unexpected command ${cmd}`));
    });

    renderCashScreen(true);

    // Starts closed
    expect(await screen.findByText("La caja está cerrada")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: /Abrir caja con fondo inicial/i }));

    const openDialog = await screen.findByRole("dialog", { name: "Abrir caja" });
    const amountInput = within(openDialog).getByLabelText("Fondo inicial (MXN)");
    await user.clear(amountInput);
    await user.type(amountInput, "500.00");
    await user.click(within(openDialog).getByRole("button", { name: "Abrir caja" }));

    // Register is now open
    expect(await screen.findByText("$620.00")).toBeInTheDocument();

    // Record a $50.00 outflow
    await user.click(screen.getByRole("button", { name: "Salida" }));
    const moveDialog = await screen.findByRole("dialog", {
      name: "Registrar movimiento de efectivo",
    });
    await user.type(within(moveDialog).getByLabelText("Monto (MXN)"), "50");
    await user.type(within(moveDialog).getByLabelText("Motivo"), "Compra de detergente");
    await user.click(within(moveDialog).getByRole("button", { name: "Registrar salida" }));

    expect(await screen.findByText("Compra de detergente")).toBeInTheDocument();
    expect(screen.getByText("$570.00")).toBeInTheDocument();

    // Close register using denomination calculator: 1x$500 + 4x$20 = $580 (+$10 sobrante)
    await user.click(screen.getByRole("button", { name: "Hacer corte de caja" }));
    const closeDialog = await screen.findByRole("dialog", { name: "Corte de caja" });
    await user.click(
      within(closeDialog).getByRole("button", { name: /Contar billetes y monedas/i }),
    );

    await user.type(within(closeDialog).getByLabelText("Cantidad de billetes de $500"), "1");
    await user.type(within(closeDialog).getByLabelText("Cantidad de billetes de $20"), "4");

    expect(within(closeDialog).getByText("Sobrante")).toBeInTheDocument();
    expect(within(closeDialog).getByText("+$10.00")).toBeInTheDocument();

    await user.click(within(closeDialog).getByRole("button", { name: "Confirmar corte de caja" }));

    // Ticket preview opens automatically
    const previewDialog = await screen.findByRole("dialog", {
      name: /Vista previa — Corte de caja/i,
    });
    expect(within(previewDialog).getByText(/SOBRANTE \+\$10\.00/)).toBeInTheDocument();
  });

  it("hides closing history tab for cashiers and shows it for admins", async () => {
    const user = userEvent.setup();
    const closing = makeClosingDetail();
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_cash_register_state") return Promise.resolve(makeOpenState());
      if (cmd === "list_cash_closings") return Promise.resolve([closing]);
      if (cmd === "get_cash_closing") return Promise.resolve(closing);
      return Promise.reject(new Error(`Unexpected command ${cmd}`));
    });

    const { unmount } = renderCashScreen(false);
    expect(await screen.findByText("Efectivo esperado en cajón")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Historial de cortes/i })).not.toBeInTheDocument();
    unmount();

    renderCashScreen(true);
    const historyTab = await screen.findByRole("button", { name: /Historial de cortes/i });
    await user.click(historyTab);
    expect(await screen.findByText("CORTE-0007")).toBeInTheDocument();
  });

  it("prompts to open the register when recording a payment while closed and retries automatically", async () => {
    const user = userEvent.setup();
    let isOpen = false;
    const baseOrder: OrderDetail = {
      id: 1,
      folio: "ORD-0001",
      customerId: 1,
      customerName: "María López",
      customerPhone: "9511112233",
      status: "received",
      totalCents: 7_000,
      paidCents: 0,
      balanceCents: 7_000,
      itemCount: 1,
      dueAt: null,
      notes: "",
      createdByName: "Ana",
      createdAt: "2026-06-15T12:00:00.000Z",
      updatedAt: "2026-06-15T12:00:00.000Z",
      items: [
        {
          id: 10,
          serviceId: 1,
          serviceName: "Lavado por kilo",
          pricingType: "kg",
          quantityOrGrams: 2_000,
          unitPriceCents: 3_500,
          subtotalCents: 7_000,
        },
      ],
      payments: [],
    };
    let currentOrder = baseOrder;

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_order") return Promise.resolve(currentOrder);
      if (cmd === "get_cash_register_state") {
        return Promise.resolve(isOpen ? makeOpenState() : makeClosedState());
      }
      if (cmd === "open_cash_register") {
        isOpen = true;
        return Promise.resolve(makeOpenState());
      }
      if (cmd === "add_order_payment") {
        if (!isOpen) {
          return Promise.reject(new IpcError("cash_register_closed", "closed"));
        }
        currentOrder = {
          ...baseOrder,
          paidCents: 7_000,
          balanceCents: 0,
          payments: [
            {
              id: 50,
              method: "cash",
              amountCents: 7_000,
              createdByName: "Ana",
              createdAt: "2026-06-15T14:05:00.000Z",
            },
          ],
        };
        return Promise.resolve(currentOrder);
      }
      return Promise.reject(new Error(`Unexpected command ${cmd}`));
    });

    const client = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });
    render(
      <QueryClientProvider client={client}>
        <OrderDetailPanel orderId={1} onClose={() => {}} />
        <OpenCashRegisterDialog />
      </QueryClientProvider>,
    );

    const payButton = await screen.findByRole("button", { name: "Registrar pago" });
    await user.click(payButton);

    // Prompts to open cash register instead of failing
    const openDialog = await screen.findByRole("dialog", { name: "Abrir caja" });
    expect(
      within(openDialog).getByText(/Abre la caja con el fondo inicial para registrar este pago/i),
    ).toBeInTheDocument();

    await user.click(within(openDialog).getByRole("button", { name: "Abrir caja" }));

    // Payment automatically completes and balance reaches $0.00
    expect(await screen.findByText("$0.00")).toBeInTheDocument();
  });
});
