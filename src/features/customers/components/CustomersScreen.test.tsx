import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import { resetNavigationStore } from "@/stores/navigation";

import type { Customer } from "../schemas";
import { CustomersScreen } from "./CustomersScreen";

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
      <CustomersScreen />
    </QueryClientProvider>,
  );
}

const SAMPLE_CUSTOMER: Customer = {
  id: 1,
  name: "María López",
  phone: "5512345678",
  notes: "Sin suavizante",
  active: true,
  pendingBalanceCents: 0,
  unpaidOrdersCount: 0,
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  mockedInvoke.mockReset();
  resetNavigationStore();
});

describe("CustomersScreen", () => {
  it("shows empty state and creates a customer", async () => {
    const user = userEvent.setup();
    let stored: Customer[] = [];
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_customers") return Promise.resolve(stored);
      if (cmd === "create_customer") {
        const { input } = args as { input: { name: string; phone: string; notes: string } };
        const created: Customer = {
          ...SAMPLE_CUSTOMER,
          id: 10,
          name: input.name,
          phone: input.phone,
          notes: input.notes,
        };
        stored = [created];
        return Promise.resolve(created);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    expect(await screen.findByText("Aún no hay clientes")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Agregar primer cliente" }));
    const panel = screen.getByRole("complementary", { name: "Nuevo cliente" });
    await user.type(within(panel).getByLabelText("Nombre"), "Juan Pérez");
    await user.type(within(panel).getByLabelText("Teléfono"), "5599887766");
    await user.click(within(panel).getByRole("button", { name: "Guardar cliente" }));

    expect(await screen.findByText("Juan Pérez")).toBeInTheDocument();
    expect(screen.getByText("5599887766")).toBeInTheDocument();
  });

  it("validates required name before calling backend", async () => {
    const user = userEvent.setup();
    mockedInvoke.mockResolvedValue([SAMPLE_CUSTOMER]);

    renderScreen();

    await screen.findByText("María López");
    await user.click(screen.getByRole("button", { name: "Nuevo cliente" }));
    await user.click(screen.getByRole("button", { name: "Guardar cliente" }));

    expect(await screen.findByText("Escribe el nombre del cliente.")).toBeInTheDocument();
    expect(mockedInvoke).not.toHaveBeenCalledWith("create_customer", expect.anything());
  });

  it("opens edit panel and archives an existing customer", async () => {
    const user = userEvent.setup();
    let stored: Customer[] = [SAMPLE_CUSTOMER];
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_customers") return Promise.resolve(stored);
      if (cmd === "set_customer_active") {
        stored = [];
        return Promise.resolve({ ...SAMPLE_CUSTOMER, active: false });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await screen.findByText("María López");
    await user.click(screen.getByRole("button", { name: "Editar" }));
    await user.click(screen.getByRole("button", { name: "Archivar cliente" }));

    expect(mockedInvoke).toHaveBeenCalledWith("set_customer_active", { id: 1, active: false });
    expect(await screen.findByText("Aún no hay clientes")).toBeInTheDocument();
  });

  it("filters debtors and displays pending balances with Cobrar action", async () => {
    const user = userEvent.setup();
    const debtor: Customer = {
      ...SAMPLE_CUSTOMER,
      id: 2,
      name: "Carlos Ruiz",
      phone: "9510001122",
      pendingBalanceCents: 12500,
      unpaidOrdersCount: 2,
    };
    mockedInvoke.mockResolvedValue([SAMPLE_CUSTOMER, debtor]);

    renderScreen();

    expect(await screen.findByText("Carlos Ruiz")).toBeInTheDocument();
    expect(screen.getByText("$125.00")).toBeInTheDocument();
    expect(screen.getByText(/1 cliente con adeudo/)).toBeInTheDocument();

    await user.click(screen.getByLabelText("Solo con adeudo"));
    expect(screen.queryByText("María López")).not.toBeInTheDocument();
    expect(screen.getByText("Carlos Ruiz")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Cobrar" })).toBeInTheDocument();
  });

  it("blocks registering a duplicate customer by name or phone and lets user edit existing", async () => {
    const user = userEvent.setup();
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_customers") return Promise.resolve([SAMPLE_CUSTOMER]);
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await screen.findByText("María López");
    await user.click(screen.getByRole("button", { name: "Nuevo cliente" }));
    const panel = screen.getByRole("complementary", { name: "Nuevo cliente" });

    // Duplicate by normalized name (case + accent insensitive)
    await user.type(within(panel).getByLabelText("Nombre"), "maria lopez");
    expect(
      await within(panel).findByText(/Ya existe un cliente activo con este nombre/i),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Guardar cliente" })).toBeDisabled();

    // Clear name and enter a different name with the same phone formatted differently
    await user.clear(within(panel).getByLabelText("Nombre"));
    await user.type(within(panel).getByLabelText("Nombre"), "Otra Persona");
    await user.type(within(panel).getByLabelText("Teléfono"), "55 1234-5678");
    expect(
      await within(panel).findByText(/Ya existe un cliente activo con este teléfono/i),
    ).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Guardar cliente" })).toBeDisabled();
    expect(mockedInvoke).not.toHaveBeenCalledWith("create_customer", expect.anything());

    // Clicking "Editar cliente existente" switches panel to edit María López
    await user.click(within(panel).getByRole("button", { name: "Editar cliente existente" }));
    const editPanel = await screen.findByRole("complementary", { name: "Editar cliente" });
    expect(within(editPanel).getByLabelText("Nombre")).toHaveValue("María López");
  });

  it("offers reactivating an archived customer instead of creating a duplicate", async () => {
    const user = userEvent.setup();
    const archived: Customer = {
      ...SAMPLE_CUSTOMER,
      id: 9,
      name: "Ana Torres",
      phone: "9511002030",
      active: false,
    };
    let stored: Customer[] = [archived];
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_customers") {
        const { includeInactive } = (args ?? {}) as { includeInactive?: boolean };
        return Promise.resolve(includeInactive ? stored : stored.filter((c) => c.active));
      }
      if (cmd === "set_customer_active") {
        stored = [{ ...archived, active: true }];
        return Promise.resolve(stored[0]);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen();

    await screen.findByText("Aún no hay clientes");
    await user.click(screen.getByRole("button", { name: "Agregar primer cliente" }));
    const panel = screen.getByRole("complementary", { name: "Nuevo cliente" });

    await user.type(within(panel).getByLabelText("Nombre"), "ana torres");
    expect(
      await within(panel).findByText(/Existe un cliente archivado con este nombre/i),
    ).toBeInTheDocument();

    await user.click(within(panel).getByRole("button", { name: "Reactivar cliente" }));
    expect(mockedInvoke).toHaveBeenCalledWith("set_customer_active", { id: 9, active: true });
    expect(await screen.findByText("Ana Torres")).toBeInTheDocument();
  });
});
