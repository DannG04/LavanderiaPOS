import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { AppShell } from "@/components/AppShell";
import type { User } from "@/features/auth/schemas";
import type { OrderDetail } from "@/features/orders/schemas";
import { IpcError } from "@/lib/ipc";
import { resetHardwareUiStore } from "@/stores/hardwareUi";
import { resetNavigationStore } from "@/stores/navigation";

import type { PrintTicketResult } from "../schemas";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

const ADMIN_USER: User = { id: 1, name: "Ana", role: "admin" };
const CASHIER_USER: User = { id: 2, name: "Luis", role: "cashier" };

const SAMPLE_ORDER: OrderDetail = {
  id: 1,
  folio: "ORD-0001",
  customerId: 10,
  customerName: "María López",
  customerPhone: "5512345678",
  status: "received",
  totalCents: 7000,
  paidCents: 0,
  balanceCents: 7000,
  itemCount: 1,
  dueAt: null,
  notes: "Sin suavizante",
  createdByName: "Ana",
  createdAt: "2026-06-15T12:00:00.000Z",
  updatedAt: "2026-06-15T12:00:00.000Z",
  items: [
    {
      id: 100,
      serviceId: 5,
      serviceName: "Lavado por kilo",
      pricingType: "kg",
      quantityOrGrams: 2500,
      unitPriceCents: 2800,
      subtotalCents: 7000,
    },
  ],
  payments: [],
};

function renderApp(user: User) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <AppShell user={user} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedInvoke.mockReset();
  resetNavigationStore();
  resetHardwareUiStore();
});

describe("Printer tickets and cash drawer workflows", () => {
  it("prints customer and bag tickets from order detail and shows mock preview", async () => {
    const user = userEvent.setup();

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") return Promise.resolve([SAMPLE_ORDER]);
      if (cmd === "get_order") return Promise.resolve(SAMPLE_ORDER);
      if (cmd === "print_order_ticket") {
        const { kind } = args as { kind: "customer" | "bag" };
        const result: PrintTicketResult = {
          driver: "mock",
          kind,
          folio: "ORD-0001",
          reprint: false,
          simulated: true,
          paperWidthMm: 80,
          preview: kind === "bag" ? "ETIQUETA DE BOLSA\nORD-0001" : "Lavandería\nORD-0001",
        };
        return Promise.resolve(result);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderApp(ADMIN_USER);

    await user.click(await screen.findByText("ORD-0001"));
    const detail = await screen.findByRole("complementary", { name: "Detalle de orden" });

    await user.click(within(detail).getByRole("button", { name: "Etiqueta bolsa" }));
    expect(mockedInvoke).toHaveBeenCalledWith("print_order_ticket", {
      orderId: 1,
      kind: "bag",
      reprint: false,
    });

    const dialog = await screen.findByRole("dialog", { name: /Vista previa — Etiqueta de bolsa/ });
    expect(dialog).toHaveTextContent("ETIQUETA DE BOLSA");
    await user.click(within(dialog).getByRole("button", { name: "Cerrar" }));
  });

  it("reprints by folio and shows 'No se encontró la orden' when missing", async () => {
    const user = userEvent.setup();

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "reprint_order_ticket_by_folio") {
        const { folio, kind } = args as { folio: string; kind: "customer" | "bag" };
        if (folio === "ORD-9999") {
          return Promise.reject(new IpcError("not_found", "not found"));
        }
        return Promise.resolve({
          driver: "mock",
          kind,
          folio: "ORD-0001",
          reprint: true,
          simulated: true,
          paperWidthMm: 80,
          preview: "*** REIMPRESIÓN ***\nORD-0001",
        } satisfies PrintTicketResult);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderApp(ADMIN_USER);

    await user.click(screen.getByRole("button", { name: "Reimprimir folio" }));
    const dialog = screen.getByRole("dialog", { name: "Reimprimir por folio" });

    await user.type(within(dialog).getByLabelText("Folio de la orden"), "ORD-9999");
    await user.click(within(dialog).getByRole("button", { name: "Reimprimir" }));
    expect(await within(dialog).findByText("No se encontró la orden")).toBeInTheDocument();

    const input = within(dialog).getByLabelText("Folio de la orden");
    await user.clear(input);
    await user.type(input, "ORD-0001");
    await user.click(within(dialog).getByRole("button", { name: "Reimprimir" }));

    expect(mockedInvoke).toHaveBeenCalledWith("reprint_order_ticket_by_folio", {
      folio: "ORD-0001",
      kind: "customer",
    });
    const preview = await screen.findByRole("dialog", { name: /Vista previa — Ticket cliente/ });
    expect(preview).toHaveTextContent("Reimpresión");
  });

  it("opens cash drawer directly for admin and requires supervisor PIN for cashier", async () => {
    const user = userEvent.setup();

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "list_login_users") return Promise.resolve([ADMIN_USER, CASHIER_USER]);
      if (cmd === "open_cash_drawer") {
        return Promise.resolve({ opened: true, driver: "mock", simulated: true });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    // Admin opens drawer directly
    const { unmount } = renderApp(ADMIN_USER);
    await user.click(screen.getByRole("button", { name: "Abrir cajón" }));
    expect(mockedInvoke).toHaveBeenCalledWith("open_cash_drawer", { input: null });
    expect(
      await screen.findByText("Cajón de dinero abierto (impresora simulada)."),
    ).toBeInTheDocument();
    unmount();

    // Cashier is prompted for supervisor PIN
    mockedInvoke.mockClear();
    resetHardwareUiStore();
    renderApp(CASHIER_USER);

    await user.click(screen.getByRole("button", { name: "Abrir cajón" }));
    const supDialog = await screen.findByRole("dialog", { name: "Autorización de supervisor" });
    expect(await within(supDialog).findByText("Supervisor: Ana")).toBeInTheDocument();

    for (const digit of ["1", "2", "3", "4"]) {
      await user.click(within(supDialog).getByRole("button", { name: digit }));
    }
    await user.click(within(supDialog).getByRole("button", { name: "Abrir" }));

    expect(mockedInvoke).toHaveBeenCalledWith("open_cash_drawer", {
      input: { supervisorId: 1, supervisorPin: "1234" },
    });
    expect(
      await screen.findByText("Cajón de dinero abierto (impresora simulada)."),
    ).toBeInTheDocument();
  });

  it("shows cash drawer feedback when paying an order in cash", async () => {
    const user = userEvent.setup();

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_orders") return Promise.resolve([SAMPLE_ORDER]);
      if (cmd === "get_order") return Promise.resolve(SAMPLE_ORDER);
      if (cmd === "add_order_payment") {
        return Promise.resolve({
          ...SAMPLE_ORDER,
          paidCents: 7000,
          balanceCents: 0,
          payments: [
            {
              id: 1,
              method: "cash",
              amountCents: 7000,
              createdByName: "Ana",
              createdAt: "2026-06-15T12:10:00.000Z",
            },
          ],
          drawer: { opened: true, driver: "mock", simulated: true },
        });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderApp(ADMIN_USER);

    await user.click(await screen.findByText("ORD-0001"));
    const detail = await screen.findByRole("complementary", { name: "Detalle de orden" });
    await user.click(within(detail).getByRole("button", { name: "Registrar pago" }));

    expect(
      await screen.findByText("Cajón de dinero abierto (impresora simulada)."),
    ).toBeInTheDocument();
  });
});
