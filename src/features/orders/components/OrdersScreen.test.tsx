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
    expect(within(detail).queryByRole("button", { name: "Modificar" })).not.toBeInTheDocument();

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

  it("allows removing mistaken items or clearing all items before submitting an order", async () => {
    const user = userEvent.setup();
    const pieceService: Service = {
      ...SAMPLE_SERVICE,
      id: 11,
      name: "Planchado",
      pricingType: "piece",
      priceCents: 1500,
    };

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "list_customers") return Promise.resolve([SAMPLE_CUSTOMER]);
      if (cmd === "list_services") return Promise.resolve([SAMPLE_SERVICE, pieceService]);
      if (cmd === "get_scale_config") {
        return Promise.resolve({
          driver: "manual",
          portName: "",
          baudRate: 9600,
          protocol: "generic",
          mockGrams: 2500,
        });
      }
      if (cmd === "create_order") return Promise.resolve(makeDetail());
      if (cmd === "get_order") return Promise.resolve(makeDetail());
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Crear primera orden" }));
    const panel = screen.getByRole("complementary", { name: "Nueva orden" });

    await user.click(await within(panel).findByRole("button", { name: /María López/ }));

    // Add 2.5 kg Lavado por kilo ($70.00)
    await user.type(within(panel).getByLabelText("Peso (kg)"), "2.5");
    await user.click(within(panel).getByRole("button", { name: "Agregar" }));

    // Add mistaken 3 piezas of Planchado ($45.00) -> total $115.00
    await user.selectOptions(within(panel).getByLabelText("Servicios"), String(pieceService.id));
    await user.type(within(panel).getByLabelText("Cantidad (piezas)"), "3");
    await user.click(within(panel).getByRole("button", { name: "Agregar" }));

    expect(within(panel).getByText("Partidas en la orden (2)")).toBeInTheDocument();
    expect(within(panel).getByText("$115.00")).toBeInTheDocument();

    // Remove mistaken item via visible Quitar button
    const removePlanchado = within(panel).getByRole("button", { name: "Quitar Planchado" });
    expect(removePlanchado).toHaveTextContent("Quitar");
    await user.click(removePlanchado);

    expect(within(panel).queryByText("3 piezas × $15.00 / pza")).not.toBeInTheDocument();
    expect(within(panel).getByText("Partidas en la orden (1)")).toBeInTheDocument();
    expect(within(panel).getAllByText("$70.00").length).toBeGreaterThan(0);

    // Add Planchado again and test clearing all items with "Quitar todo"
    await user.type(within(panel).getByLabelText("Cantidad (piezas)"), "1");
    await user.click(within(panel).getByRole("button", { name: "Agregar" }));
    await user.click(within(panel).getByRole("button", { name: "Quitar todo" }));

    expect(within(panel).queryByText(/Partidas en la orden/)).not.toBeInTheDocument();
    expect(within(panel).getByText("$0.00")).toBeInTheDocument();

    // Add only the correct service and submit
    await user.selectOptions(within(panel).getByLabelText("Servicios"), String(SAMPLE_SERVICE.id));
    await user.type(within(panel).getByLabelText("Peso (kg)"), "2.5");
    await user.click(within(panel).getByRole("button", { name: "Agregar" }));
    await user.click(within(panel).getByRole("button", { name: "Crear orden" }));

    expect(mockedInvoke).toHaveBeenCalledWith("create_order", {
      input: {
        customerId: 1,
        items: [{ serviceId: 10, quantityOrGrams: 2500 }],
        dueAt: null,
        notes: "",
        initialPayment: null,
      },
    });
  });

  it("blocks duplicate quick-created customers in NewOrderPanel and lets user select existing", async () => {
    const user = userEvent.setup();
    const archivedCustomer: Customer = {
      ...SAMPLE_CUSTOMER,
      id: 9,
      name: "Carlos Ruiz",
      phone: "9510001122",
      active: false,
    };

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") return Promise.resolve([]);
      if (cmd === "list_customers") {
        const { includeInactive } = (args ?? {}) as { includeInactive?: boolean };
        return Promise.resolve(
          includeInactive ? [SAMPLE_CUSTOMER, archivedCustomer] : [SAMPLE_CUSTOMER],
        );
      }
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
      if (cmd === "set_customer_active") {
        return Promise.resolve({ ...archivedCustomer, active: true });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByRole("button", { name: "Crear primera orden" }));
    const panel = screen.getByRole("complementary", { name: "Nueva orden" });

    await user.click(within(panel).getByRole("button", { name: "Nuevo cliente" }));
    await user.type(within(panel).getByLabelText("Nombre"), "MARIA LOPEZ");

    expect(
      await within(panel).findByText(/Ya existe un cliente activo con este nombre/i),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Guardar y seleccionar" })).toBeDisabled();
    expect(mockedInvoke).not.toHaveBeenCalledWith("create_customer", expect.anything());

    // One-click select existing active customer
    await user.click(within(panel).getByRole("button", { name: "Usar este cliente" }));
    expect(within(panel).getByText("María López")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Cambiar" })).toBeInTheDocument();

    // Switch back and test reactivating an archived match
    await user.click(within(panel).getByRole("button", { name: "Cambiar" }));
    await user.click(within(panel).getByRole("button", { name: "Nuevo cliente" }));
    await user.type(within(panel).getByLabelText("Nombre"), "carlos ruiz");

    expect(
      await within(panel).findByText(/Existe un cliente archivado con este nombre/i),
    ).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Reactivar y seleccionar" }));

    expect(mockedInvoke).toHaveBeenCalledWith("set_customer_active", { id: 9, active: true });
    expect(await within(panel).findByText("Carlos Ruiz")).toBeInTheDocument();
  });

  it("allows modifying an in_progress order (items and notes), blocks total below paid, and hides edit on ready orders", async () => {
    const user = userEvent.setup();
    const pieceService: Service = {
      ...SAMPLE_SERVICE,
      id: 11,
      name: "Planchado",
      pricingType: "piece",
      priceCents: 1500,
    };

    let current = makeDetail({
      status: "in_progress",
      totalCents: 7000,
      paidCents: 2000,
      balanceCents: 5000,
      notes: "Nota inicial",
    });

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_orders") return Promise.resolve([toSummary(current)]);
      if (cmd === "get_order") return Promise.resolve(current);
      if (cmd === "list_customers") return Promise.resolve([SAMPLE_CUSTOMER]);
      if (cmd === "list_services") return Promise.resolve([SAMPLE_SERVICE, pieceService]);
      if (cmd === "get_scale_config") {
        return Promise.resolve({
          driver: "manual",
          portName: "",
          baudRate: 9600,
          protocol: "generic",
          mockGrams: 2500,
        });
      }
      if (cmd === "update_order") {
        const { input } = args as {
          id: number;
          input: {
            customerId: number;
            items: Array<{ serviceId: number; quantityOrGrams: number }>;
            dueAt: string | null;
            notes: string;
          };
        };
        current = {
          ...current,
          totalCents: 10000,
          balanceCents: 8000,
          itemCount: input.items.length,
          notes: input.notes,
          items: [
            ...current.items,
            {
              id: 101,
              serviceId: pieceService.id,
              serviceName: pieceService.name,
              pricingType: "piece",
              quantityOrGrams: 2,
              unitPriceCents: 1500,
              subtotalCents: 3000,
            },
          ],
        };
        return Promise.resolve(current);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await user.click(await screen.findByText("ORD-0001"));
    const detail = await screen.findByRole("complementary", { name: "Detalle de orden" });

    // Open edit mode for the in_progress order
    await user.click(await within(detail).findByRole("button", { name: "Modificar" }));

    // Removing the existing $70 item and adding a $15 item (< $20 paid) shows warning and disables save
    await user.click(within(detail).getByRole("button", { name: "Quitar Lavado por kilo" }));
    await user.selectOptions(within(detail).getByLabelText("Servicios"), String(pieceService.id));
    await user.type(within(detail).getByLabelText("Cantidad (piezas)"), "1");
    await user.click(within(detail).getByRole("button", { name: "Agregar" }));

    expect(
      within(detail).getByText(/El nuevo total \(\$15\.00\) no puede ser menor a lo ya pagado/i),
    ).toBeInTheDocument();
    expect(within(detail).getByRole("button", { name: "Guardar cambios" })).toBeDisabled();

    // Replace with valid items: 2.5 kg Lavado ($70) + 2 piezas Planchado ($30) = $100
    await user.click(within(detail).getByRole("button", { name: "Quitar Planchado" }));
    await user.selectOptions(within(detail).getByLabelText("Servicios"), String(SAMPLE_SERVICE.id));
    await user.type(within(detail).getByLabelText("Peso (kg)"), "2.5");
    await user.click(within(detail).getByRole("button", { name: "Agregar" }));

    await user.selectOptions(within(detail).getByLabelText("Servicios"), String(pieceService.id));
    await user.type(within(detail).getByLabelText("Cantidad (piezas)"), "2");
    await user.click(within(detail).getByRole("button", { name: "Agregar" }));

    const notesBox = within(detail).getByLabelText("Notas (opcional)");
    await user.clear(notesBox);
    await user.type(notesBox, "Se agregaron 2 piezas de planchado");

    await user.click(within(detail).getByRole("button", { name: "Guardar cambios" }));

    expect(mockedInvoke).toHaveBeenCalledWith("update_order", {
      id: 1,
      input: {
        customerId: 1,
        items: [
          { serviceId: 10, quantityOrGrams: 2500 },
          { serviceId: 11, quantityOrGrams: 2 },
        ],
        dueAt: null,
        notes: "Se agregaron 2 piezas de planchado",
      },
    });

    expect(
      await within(detail).findByText("Se agregaron 2 piezas de planchado"),
    ).toBeInTheDocument();
    expect(within(detail).getByText("$100.00")).toBeInTheDocument();
  });
});
