import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { invoke } from "@tauri-apps/api/core";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";

import type { BackupStatus } from "@/features/backup/schemas";
import { resetHardwareUiStore } from "@/stores/hardwareUi";

import type { PrinterConfig, PrintTicketResult, ScaleConfig } from "../schemas";
import { HardwareSettingsScreen } from "./HardwareSettingsScreen";
import { TicketPreviewModal } from "./TicketPreviewModal";

vi.mock("@tauri-apps/api/core", () => ({
  invoke: vi.fn(),
  isTauri: () => false,
}));

const mockedInvoke = vi.mocked(invoke);

const BASE_CONFIG: PrinterConfig = {
  businessName: "Lavandería Central",
  businessPhone: "5512345678",
  businessAddress: "Av. Juárez 120",
  ticketFooter: "Gracias por su preferencia",
  driver: "mock",
  windowsPrinterName: "",
  networkHost: "",
  networkPort: 9100,
  paperWidthMm: 80,
  drawerOpenOnCash: true,
};

const BASE_SCALE_CONFIG: ScaleConfig = {
  driver: "manual",
  portName: "",
  baudRate: 9600,
  protocol: "generic",
  mockGrams: 2500,
};

const BASE_BACKUP_STATUS: BackupStatus = {
  config: {
    enabled: true,
    retentionCount: 30,
    secondaryDir: "",
  },
  primaryDir: "C:\\AppData\\com.lavanderia.pos\\backups",
  lastBackupAt: null,
  lastBackupDate: null,
  backups: [],
};

function renderSettings(canEdit: boolean) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
  });
  return render(
    <QueryClientProvider client={client}>
      <HardwareSettingsScreen canEdit={canEdit} />
      <TicketPreviewModal />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  mockedInvoke.mockReset();
  resetHardwareUiStore();
});

describe("HardwareSettingsScreen", () => {
  it("validates and saves network printer settings for an admin", async () => {
    const user = userEvent.setup();
    let stored = BASE_CONFIG;

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_printer_config") return Promise.resolve(stored);
      if (cmd === "get_scale_config") return Promise.resolve(BASE_SCALE_CONFIG);
      if (cmd === "get_backup_status") return Promise.resolve(BASE_BACKUP_STATUS);
      if (cmd === "list_inventory") {
        return Promise.resolve({
          thresholdDays: 30,
          storedCount: 0,
          warningCount: 0,
          overdueCount: 0,
          disposedCount: 0,
          items: [],
        });
      }
      if (cmd === "update_printer_config") {
        stored = (args as { input: PrinterConfig }).input;
        return Promise.resolve(stored);
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderSettings(true);

    expect(await screen.findByDisplayValue("Lavandería Central")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Red TCP\/IP/ }));
    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));

    expect(
      await screen.findByText("Ingresa la dirección IP o nombre de equipo de la impresora."),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText("Dirección IP o host"), "192.168.1.77");
    await user.click(screen.getByRole("button", { name: /58 mm/ }));
    await user.click(screen.getByRole("button", { name: "Guardar configuración" }));

    expect(mockedInvoke).toHaveBeenCalledWith("update_printer_config", {
      input: {
        ...BASE_CONFIG,
        driver: "network",
        networkHost: "192.168.1.77",
        networkPort: 9100,
        paperWidthMm: 58,
      },
    });
    expect(await screen.findByText("Configuración guardada correctamente.")).toBeInTheDocument();
  });

  it("opens the thermal preview modal when printing a test ticket in mock mode", async () => {
    const user = userEvent.setup();
    const previewResult: PrintTicketResult = {
      driver: "mock",
      kind: "test",
      folio: null,
      reprint: false,
      simulated: true,
      paperWidthMm: 80,
      preview: "Lavandería Central\nPRUEBA DE IMPRESORA",
    };

    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_printer_config") return Promise.resolve(BASE_CONFIG);
      if (cmd === "get_scale_config") return Promise.resolve(BASE_SCALE_CONFIG);
      if (cmd === "get_backup_status") return Promise.resolve(BASE_BACKUP_STATUS);
      if (cmd === "list_inventory") {
        return Promise.resolve({
          thresholdDays: 30,
          storedCount: 0,
          warningCount: 0,
          overdueCount: 0,
          disposedCount: 0,
          items: [],
        });
      }
      if (cmd === "print_test_ticket") return Promise.resolve(previewResult);
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderSettings(true);

    const testBtn = await screen.findByRole("button", { name: "Imprimir ticket de prueba" });
    await user.click(testBtn);

    const dialog = await screen.findByRole("dialog", { name: /Vista previa — Ticket de prueba/ });
    expect(dialog).toHaveTextContent("PRUEBA DE IMPRESORA");
    expect(screen.getByAltText("Logo Lavandería Luz Estela")).toBeInTheDocument();
  });

  it("renders read-only mode for cashiers without save or hardware test buttons", async () => {
    mockedInvoke.mockImplementation((cmd) => {
      if (cmd === "get_printer_config") return Promise.resolve(BASE_CONFIG);
      if (cmd === "get_scale_config") return Promise.resolve(BASE_SCALE_CONFIG);
      if (cmd === "get_backup_status") return Promise.resolve(BASE_BACKUP_STATUS);
      if (cmd === "list_inventory") {
        return Promise.resolve({
          thresholdDays: 30,
          storedCount: 0,
          warningCount: 0,
          overdueCount: 0,
          disposedCount: 0,
          items: [],
        });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderSettings(false);

    expect(await screen.findByText(/Configuración en modo consulta/)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Guardar configuración" })).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Imprimir ticket de prueba" }),
    ).not.toBeInTheDocument();
  });

  it("configures serial scale, tests weight reading, and triggers immediate backup", async () => {
    const user = userEvent.setup();
    let scaleStored = BASE_SCALE_CONFIG;
    let backupStatus = BASE_BACKUP_STATUS;

    mockedInvoke.mockImplementation((cmd, args) => {
      if (cmd === "get_printer_config") return Promise.resolve(BASE_CONFIG);
      if (cmd === "get_scale_config") return Promise.resolve(scaleStored);
      if (cmd === "list_serial_ports") {
        return Promise.resolve([{ name: "COM1", description: "Puerto serial placa base" }]);
      }
      if (cmd === "update_scale_config") {
        scaleStored = (args as { input: ScaleConfig }).input;
        return Promise.resolve(scaleStored);
      }
      if (cmd === "read_scale_weight") {
        return Promise.resolve({
          grams: 3250,
          stable: true,
          raw: "3.250 kg",
          driver: "serial",
          simulated: false,
        });
      }
      if (cmd === "get_backup_status") return Promise.resolve(backupStatus);
      if (cmd === "create_backup_now") {
        const file = {
          fileName: "lavanderia-backup-2026-12-14_170000.db",
          path: "C:\\AppData\\com.lavanderia.pos\\backups\\lavanderia-backup-2026-12-14_170000.db",
          sizeBytes: 65536,
          createdAt: "2026-12-14T23:00:00Z",
        };
        backupStatus = {
          ...backupStatus,
          lastBackupAt: file.createdAt,
          lastBackupDate: "2026-12-14",
          backups: [file],
        };
        return Promise.resolve({
          backup: file,
          secondaryCopied: false,
          prunedCount: 0,
        });
      }
      if (cmd === "list_inventory") {
        return Promise.resolve({
          thresholdDays: 30,
          storedCount: 0,
          warningCount: 0,
          overdueCount: 0,
          disposedCount: 0,
          items: [],
        });
      }
      return Promise.reject(new Error(`unexpected ${cmd}`));
    });

    renderSettings(true);

    // Switch scale to serial, select detected COM1, save, and test read
    await user.click(await screen.findByRole("button", { name: /Serial \(RS-232/ }));
    await user.click(await screen.findByRole("button", { name: /COM1 · Puerto serial/ }));
    await user.click(screen.getByRole("button", { name: "Guardar báscula" }));

    expect(await screen.findByText("Configuración de báscula guardada.")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Probar lectura" }));
    expect(await screen.findByText(/Lectura: 3\.25 kg \(3250 g\)/)).toBeInTheDocument();

    // Trigger manual DB backup
    await user.click(screen.getByRole("button", { name: "Respaldar ahora" }));
    expect(
      await screen.findByText(/Respaldo creado: lavanderia-backup-2026-12-14_170000\.db/),
    ).toBeInTheDocument();
  });
});
