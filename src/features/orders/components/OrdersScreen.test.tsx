import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Customer } from "@/features/customers/schemas";
import type { Service } from "@/features/services/schemas";

import type { OrderDetail, OrderStatus, OrderSummary } from "../schemas";
import { OrdersScreen } from "./OrdersScreen";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function renderScreen() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <OrdersScreen />
    </QueryClientProvider>,
  );
}

const SAMPLE_CUSTOMER: Customer = {
  id: 1,
  name: "María López",
  phone: "5512345678",
  notes: "",
  active: true,
  pendingBalanceCents: 0,
  unpaidOrdersCount: 0,
  createdAt: "2026-06-15T10:00:00.000Z",
  updatedAt: "2026-06-15T10:00:00.000Z",
};

const SAMPLE_SERVICE: Service = {
  id: 10,
  name: "Lavado por kilo",
  pricingType: "kg",
  priceCents: 2800,
  active: true,
  createdAt: "2026-06-15T10:00:00.000Z",
  updatedAt: "2026-06-15T10:00:00.000Z",
};

function makeDetail(overrides: Partial<OrderDetail> = {}): OrderDetail {
  return {
    id: 1,
    folio: "ORD-0001",
    customerId: SAMPLE_CUSTOMER.id,
    customerName: SAMPLE_CUSTOMER.name,
    customerPhone: SAMPLE_CUSTOMER.phone,
    status: "received",
    totalCents: 7000,
    paidCents: 2000,
    balanceCents: 5000,
    itemCount: 1,
    dueAt: null,
    notes: "",
    createdByName: "Ana",
    createdAt: "2026-06-15T12:00:00.000Z",
    updatedAt: "2026-06-15T12:00:00.000Z",
    items: [
      {
        id: 100,
        serviceId: SAMPLE_SERVICE.id,
        serviceName: SAMPLE_SERVICE.name,
        pricingType: "kg",
        quantityOrGrams: 2500,
        unitPriceCents: 2800,
        subtotalCents: 7000,
      },
    ],
    payments: [
      {
        id: 200,
        method: "cash",
        amountCents: 2000,
        createdByName: "Ana",
        createdAt: "2026-06-15T12:00:00.000Z",
      },
    ],
    ...overrides,
  };
}

function toSummary(detail: OrderDetail): OrderSummary {
  return {
    id: detail.id,
    folio: detail.folio,
    customerId: detail.customerId,
    customerName: detail.customerName,
    customerPhone: detail.customerPhone,
    status: detail.status,
    totalCents: detail.totalCents,
    paidCents: detail.paidCents,
    balanceCents: detail.balanceCents,
    itemCount: detail.itemCount,
    dueAt: detail.dueAt,
    notes: detail.notes,
    createdByName: detail.createdByName,
    createdAt: detail.createdAt,
    updatedAt: detail.updatedAt,
  };
}

beforeEach(() => {
  mockedInvoke.mockReset();
});

describe("OrdersScreen", () => {
  it("creates an order with weight in kg and an initial deposit", async () => {
    const user = userEvent.setup();
    let stored: OrderDetail[] = [];

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") return Promise.resolve(stored.map(toSummary));
      if (cmd === "list_customers") return Promise.resolve([SAMPLE_CUSTOMER]);
      if (cmd === "list_services") return Promise.resolve([SAMPLE_SERVICE]);
      if (cmd === "get_scale_config") {
        return Promise.resolve({
          driver: "manual",
          portName: "",
          baudRate: 9600,
          protocol: "generic",
          mockGrams: 2500,
        });
      }
      if (cmd === "create_order") {
        const created = makeDetail();
        stored = [created];
        return Promise.resolve(created);
      }
      if (cmd === "get_order") {
        const { id } = args as { id: number };
        const found = stored.find((o) => o.id === id);
        return found ? Promise.resolve(found) : Promise.reject(new Error("not found"));
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    expect(await screen.findByText("Aún no hay órdenes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Crear primera orden" }));
    const panel = screen.getByRole("complementary", { name: "Nueva orden" });

    // Select customer
    await user.click(await within(panel).findByRole("button", { name: /María López/ }));

    // Add 2.5 kg of Lavado por kilo ($28.00/kg -> $70.00)
    await user.type(within(panel).getByLabelText("Peso (kg)"), "2.5");
    await user.click(within(panel).getByRole("button", { name: "Agregar" }));
    expect(within(panel).getByText("2.5 kg × $28.00 / kg")).toBeInTheDocument();

    // Add $20.00 deposit
    await user.click(within(panel).getByRole("button", { name: "Anticipo" }));
    await user.type(within(panel).getByLabelText("Monto del anticipo (MXN)"), "20");

    await user.click(within(panel).getByRole("button", { name: "Crear orden" }));

    expect(mockedInvoke).toHaveBeenCalledWith("create_order", {
      input: {
        customerId: 1,
        items: [{ serviceId: 10, quantityOrGrams: 2500 }],
        dueAt: null,
        notes: "",
        initialPayment: { method: "cash", amountCents: 2000 },
      },
    });

    expect(
      await screen.findByRole("complementary", { name: "Detalle de orden" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("ORD-0001").length).toBeGreaterThan(0);
  });

  it("shows 'No se encontró la orden' when search has no matches", async () => {
    const user = userEvent.setup();
    const existing = makeDetail();

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") {
        const { query } = (args ?? {}) as { query?: string | null };
        if (query && query.includes("9999")) return Promise.resolve([]);
        return Promise.resolve([toSummary(existing)]);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    expect(await screen.findByText("ORD-0001")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Buscar órdenes"), "ORD-9999");

    expect(await screen.findByText("No se encontró la orden")).toBeInTheDocument();
  });

  it("allows settling balance before delivery or delivering on credit and collecting later", async () => {
    const user = userEvent.setup();
    let current = makeDetail({ status: "ready" });

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") {
        const { onlyWithBalance } = (args ?? {}) as { onlyWithBalance?: boolean };
        if (onlyWithBalance && current.balanceCents === 0) return Promise.resolve([]);
        return Promise.resolve([toSummary(current)]);
      }
      if (cmd === "get_order") return Promise.resolve(current);
      if (cmd === "add_order_payment") {
        const { input } = args as {
          input: { method: "cash" | "card" | "transfer"; amountCents: number };
        };
        current = {
          ...current,
          paidCents: current.paidCents + input.amountCents,
          balanceCents: current.balanceCents - input.amountCents,
          payments: [
            ...current.payments,
            {
              id: 201,
              method: input.method,
              amountCents: input.amountCents,
              createdByName: "Ana",
              createdAt: "2026-06-15T13:00:00.000Z",
            },
          ],
        };
        return Promise.resolve(current);
      }
      if (cmd === "update_order_status") {
        const { status } = args as { status: OrderStatus };
        current = { ...current, status };
        return Promise.resolve(current);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByText("ORD-0001"));
    const detail = await screen.findByRole("complementary", { name: "Detalle de orden" });

    // Ready order with $50.00 balance offers credit delivery with confirmation
    await user.click(
      await within(detail).findByRole("button", { name: "Entregar con adeudo (fiado)" }),
    );
    const confirmBox = within(detail).getByRole("alertdialog", {
      name: "Confirmar entrega con adeudo",
    });
    await user.click(
      within(confirmBox).getByRole("button", { name: "Confirmar entrega con adeudo" }),
    );

    expect(mockedInvoke).toHaveBeenCalledWith("update_order_status", {
      id: 1,
      status: "delivered",
      allowUnpaid: true,
    });
    expect(
      await within(detail).findByText(/Entregada con adeudo pendiente \(\$50\.00\)/),
    ).toBeInTheDocument();
    expect(screen.getByText("Fiado")).toBeInTheDocument();

    // Filter by "Con adeudo" shows the delivered-on-credit order
    await user.click(screen.getByRole("button", { name: "Con adeudo" }));
    expect(await screen.findByText(/Total por cobrar: \$50\.00/)).toBeInTheDocument();

    // Customer settles the debt later via Card
    await user.click(within(detail).getByRole("button", { name: "Tarjeta" }));
    await user.click(within(detail).getByRole("button", { name: "Registrar pago" }));

    expect(mockedInvoke).toHaveBeenCalledWith("add_order_payment", {
      id: 1,
      input: { method: "card", amountCents: 5000 },
    });
    expect(await within(detail).findByText("Orden entregada y completada.")).toBeInTheDocument();
  });

  it("allows quick-creating and auto-selecting a customer inside NewOrderPanel", async () => {
    const user = userEvent.setup();
    const createdCustomer: Customer = {
      id: 42,
      name: "Ana Torres",
      phone: "9511002030",
      notes: "Col. Reforma",
      active: true,
      pendingBalanceCents: 0,
      unpaidOrdersCount: 0,
      createdAt: "2026-06-15T12:00:00.000Z",
      updatedAt: "2026-06-15T12:00:00.000Z",
    };

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "list_customers") return Promise.resolve([]);
      if (cmd === "list_services") return Promise.resolve([SAMPLE_SERVICE]);
      if (cmd === "get_scale_config") {
        return Promise.resolve({
          driver: "manual",
          portName: "",
          baudRate: 9600,
          protocol: "generic",
          mockGrams: 2500,
        });
      }
      if (cmd === "create_customer") return Promise.resolve(createdCustomer);
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Crear primera orden" }));
    const panel = screen.getByRole("complementary", { name: "Nueva orden" });

    await user.click(within(panel).getByRole("button", { name: "Nuevo cliente" }));
    await user.type(within(panel).getByLabelText("Nombre"), "Ana Torres");
    await user.type(within(panel).getByLabelText("Teléfono (opcional)"), "9511002030");
    await user.type(within(panel).getByLabelText("Notas / dirección (opcional)"), "Col. Reforma");
    await user.click(within(panel).getByRole("button", { name: "Guardar y seleccionar" }));

    expect(mockedInvoke).toHaveBeenCalledWith("create_customer", {
      input: { name: "Ana Torres", phone: "9511002030", notes: "Col. Reforma" },
    });
    expect(await within(panel).findByText("Ana Torres")).toBeInTheDocument();
    expect(within(panel).getByText("9511002030")).toBeInTheDocument();
  });

  it("reads weight from scale in NewOrderPanel when scale driver is active", async () => {
    const user = userEvent.setup();

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "list_customers") return Promise.resolve([SAMPLE_CUSTOMER]);
      if (cmd === "list_services") return Promise.resolve([SAMPLE_SERVICE]);
      if (cmd === "get_scale_config") {
        return Promise.resolve({
          driver: "mock",
          portName: "",
          baudRate: 9600,
          protocol: "generic",
          mockGrams: 3500,
        });
      }
      if (cmd === "read_scale_weight") {
        return Promise.resolve({
          grams: 3500,
          stable: true,
          raw: "MOCK 3.500 kg",
          driver: "mock",
          simulated: true,
        });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Crear primera orden" }));
    const panel = screen.getByRole("complementary", { name: "Nueva orden" });

    await user.click(await within(panel).findByRole("button", { name: "Leer báscula" }));

    expect(within(panel).getByLabelText("Peso (kg)")).toHaveValue("3.5");
    expect(
      await within(panel).findByText(/Peso leído de báscula \(simulada\): 3\.5 kg/),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Agregar" }));
    expect(within(panel).getByText("3.5 kg × $28.00 / kg")).toBeInTheDocument();
  });
});
