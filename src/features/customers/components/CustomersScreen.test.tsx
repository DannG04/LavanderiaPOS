import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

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
  createdAt: "2026-01-01T00:00:00.000Z",
  updatedAt: "2026-01-01T00:00:00.000Z",
};

beforeEach(() => {
  mockedInvoke.mockReset();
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
});
