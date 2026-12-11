import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { Service } from "../schemas";
import { ServicesScreen } from "./ServicesScreen";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function renderScreen(canEdit: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <ServicesScreen canEdit={canEdit} />
    </QueryClientProvider>,
  );
}

const SAMPLE_SERVICES: Service[] = [
  {
    id: 1,
    name: "Lavado y secado",
    pricingType: "kg",
    priceCents: 2850,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
  {
    id: 2,
    name: "Planchado camisa",
    pricingType: "piece",
    priceCents: 1800,
    active: true,
    createdAt: "2026-01-01T00:00:00.000Z",
    updatedAt: "2026-01-01T00:00:00.000Z",
  },
];

beforeEach(() => {
  mockedInvoke.mockReset();
});

describe("ServicesScreen", () => {
  it("renders formatted prices and filters by pricing type", async () => {
    const user = userEvent.setup();
    mockedInvoke.mockResolvedValue(SAMPLE_SERVICES);

    renderScreen(true);

    expect(await screen.findByText("Lavado y secado")).toBeInTheDocument();
    expect(screen.getByText("$28.50")).toBeInTheDocument();
    expect(screen.getByText("$18.00")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Por pieza" }));
    expect(screen.queryByText("Lavado y secado")).not.toBeInTheDocument();
    expect(screen.getByText("Planchado camisa")).toBeInTheDocument();
  });

  it("hides edit controls for non-admin users", async () => {
    mockedInvoke.mockResolvedValue(SAMPLE_SERVICES);

    renderScreen(false);

    expect(await screen.findByText("Lavado y secado")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nuevo servicio" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Editar" })).not.toBeInTheDocument();
    expect(screen.getByText(/Solo el administrador puede editar/)).toBeInTheDocument();
  });

  it("creates a service converting peso input to integer cents", async () => {
    const user = userEvent.setup();
    let stored: Service[] = [];
    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_services") return Promise.resolve(stored);
      if (cmd === "create_service") {
        const { input } = args as {
          input: { name: string; pricingType: "kg" | "piece"; priceCents: number };
        };
        const created: Service = {
          id: 5,
          name: input.name,
          pricingType: input.pricingType,
          priceCents: input.priceCents,
          active: true,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
        };
        stored = [created];
        return Promise.resolve(created);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen(true);

    expect(await screen.findByText("Aún no hay servicios")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Agregar primer servicio" }));

    const panel = screen.getByRole("complementary", { name: "Nuevo servicio" });
    await user.type(within(panel).getByLabelText("Nombre del servicio"), "Edredón matrimonial");
    await user.click(within(panel).getByRole("radio", { name: "Por pieza" }));
    await user.type(within(panel).getByLabelText(/Precio/), "125.50");
    await user.click(within(panel).getByRole("button", { name: "Guardar servicio" }));

    expect(mockedInvoke).toHaveBeenCalledWith("create_service", {
      input: { name: "Edredón matrimonial", pricingType: "piece", priceCents: 12550 },
    });
    expect(await screen.findByText("Edredón matrimonial")).toBeInTheDocument();
    expect(screen.getByText("$125.50")).toBeInTheDocument();
  });
});
