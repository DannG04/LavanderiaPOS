import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { InventoryItem, InventoryOverview } from "../schemas";
import { InventoryScreen } from "./InventoryScreen";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
}));

const mockedInvoke = vi.mocked(invoke);

function makeItem(overrides: Partial<InventoryItem> = {}): InventoryItem {
  return {
    orderId: 1,
    folio: "ORD-0001",
    customerName: "Rosa Méndez",
    customerPhone: "9511112233",
    itemSummary: "Cobertor matrimonial",
    itemCount: 1,
    totalCents: 13000,
    balanceCents: 5000,
    readyAt: "2026-05-01T12:00:00.000Z",
    daysWaiting: 42,
    aging: "overdue",
    location: "",
    contactNotes: "",
    disposition: "stored",
    disposedReason: "",
    disposedByName: null,
    disposedAt: null,
    ...overrides,
  };
}

function makeOverview(items: InventoryItem[]): InventoryOverview {
  return {
    thresholdDays: 30,
    storedCount: items.filter((i) => i.disposition === "stored").length,
    warningCount: items.filter((i) => i.aging === "warning").length,
    overdueCount: items.filter((i) => i.aging === "overdue").length,
    disposedCount: items.filter((i) => i.disposition !== "stored").length,
    items,
  };
}

function renderScreen(canDispose: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <InventoryScreen canDispose={canDispose} />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedInvoke.mockReset();
});

describe("InventoryScreen", () => {
  it("updates shelf location and follow-up notes", async () => {
    const user = userEvent.setup();
    let item = makeItem();

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_inventory") return Promise.resolve(makeOverview([item]));
      if (cmd === "update_order_storage") {
        const { input } = args as { input: { location: string; contactNotes: string } };
        item = { ...item, location: input.location, contactNotes: input.contactNotes };
        return Promise.resolve(null);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen(true);

    await user.click(await screen.findByText("ORD-0001"));
    const panel = await screen.findByRole("complementary", { name: "Detalle de resguardo" });

    await user.type(within(panel).getByLabelText("Anaquel, estante o colgador"), "A-2");
    await user.type(within(panel).getByLabelText("Notas de aviso al cliente"), "Avisado");
    await user.click(within(panel).getByRole("button", { name: "Guardar resguardo" }));

    expect(mockedInvoke).toHaveBeenCalledWith("update_order_storage", {
      orderId: 1,
      input: { location: "A-2", contactNotes: "Avisado" },
    });
    expect(await screen.findByText("A-2")).toBeInTheDocument();
  });

  it("disposes an overdue garment and restores it back to storage", async () => {
    const user = userEvent.setup();
    let item = makeItem({ location: "A-2" });

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "list_inventory") return Promise.resolve(makeOverview([item]));
      if (cmd === "dispose_unclaimed_order") {
        const { input } = args as {
          input: { disposition: "donated" | "liquidated" | "discarded"; reason: string };
        };
        item = {
          ...item,
          disposition: input.disposition,
          aging: "disposed",
          disposedReason: input.reason,
          disposedByName: "Ana",
          disposedAt: "2026-06-15T12:00:00.000Z",
        };
        return Promise.resolve(null);
      }
      if (cmd === "restore_unclaimed_order") {
        item = {
          ...item,
          disposition: "stored",
          aging: "overdue",
          disposedReason: "",
          disposedByName: null,
          disposedAt: null,
        };
        return Promise.resolve(null);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen(true);

    await user.click(await screen.findByText("ORD-0001"));
    const panel = await screen.findByRole("complementary", { name: "Detalle de resguardo" });

    await user.type(within(panel).getByLabelText("Motivo / observaciones (opcional)"), "Abandono");
    await user.click(within(panel).getByRole("button", { name: "Registrar baja por abandono" }));

    expect(mockedInvoke).toHaveBeenCalledWith("dispose_unclaimed_order", {
      orderId: 1,
      input: { disposition: "donated", reason: "Abandono" },
    });

    const restoreBtn = await screen.findByRole("button", { name: "Regresar a resguardo" });
    await user.click(restoreBtn);
    expect(mockedInvoke).toHaveBeenCalledWith("restore_unclaimed_order", { orderId: 1 });
  });

  it("hides abandonment disposal actions for cashiers", async () => {
    const user = userEvent.setup();
    const item = makeItem();

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "list_inventory") return Promise.resolve(makeOverview([item]));
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderScreen(false);

    await user.click(await screen.findByText("ORD-0001"));
    const panel = await screen.findByRole("complementary", { name: "Detalle de resguardo" });
    expect(
      within(panel).getByText("Solo un administrador puede dar de baja prendas por abandono."),
    ).toBeInTheDocument();
    expect(
      within(panel).queryByRole("button", { name: "Registrar baja por abandono" }),
    ).not.toBeInTheDocument();
  });
});
