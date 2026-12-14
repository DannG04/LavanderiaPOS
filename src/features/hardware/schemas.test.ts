import { describe, expect, it } from "vitest";

import {
  drawerStatusSchema,
  printerConfigFormSchema,
  printerConfigSchema,
  printTicketResultSchema,
  reprintFolioFormSchema,
} from "./schemas";

describe("hardware schemas", () => {
  it("parses valid printer config payloads from Rust", () => {
    const parsed = printerConfigSchema.parse({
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
    });
    expect(parsed.driver).toBe("mock");
    expect(parsed.paperWidthMm).toBe(80);
  });

  it("enforces driver-specific required fields in printerConfigFormSchema", () => {
    const base = {
      businessName: "Lavandería Central",
      businessPhone: "",
      businessAddress: "",
      ticketFooter: "Gracias",
      driver: "windows_raw" as const,
      windowsPrinterName: "   ",
      networkHost: "",
      networkPort: "9100",
      paperWidthMm: 80 as const,
      drawerOpenOnCash: true,
    };

    const missingWin = printerConfigFormSchema.safeParse(base);
    expect(missingWin.success).toBe(false);

    const validWin = printerConfigFormSchema.safeParse({
      ...base,
      windowsPrinterName: "  EPSON TM-T20III  ",
    });
    expect(validWin.success).toBe(true);
    if (validWin.success) {
      expect(validWin.data.windowsPrinterName).toBe("EPSON TM-T20III");
      expect(validWin.data.networkPort).toBe(9100);
    }

    const missingHost = printerConfigFormSchema.safeParse({
      ...base,
      driver: "network",
      networkHost: "",
      networkPort: "9100",
    });
    expect(missingHost.success).toBe(false);

    const badPort = printerConfigFormSchema.safeParse({
      ...base,
      driver: "network",
      networkHost: "192.168.1.50",
      networkPort: "70000",
    });
    expect(badPort.success).toBe(false);

    const validNet = printerConfigFormSchema.safeParse({
      ...base,
      driver: "network",
      networkHost: " 192.168.1.50 ",
      networkPort: "9100",
    });
    expect(validNet.success).toBe(true);
    if (validNet.success) {
      expect(validNet.data.networkHost).toBe("192.168.1.50");
      expect(validNet.data.networkPort).toBe(9100);
    }
  });

  it("validates reprint folio form input", () => {
    expect(reprintFolioFormSchema.safeParse({ folio: "   ", kind: "customer" }).success).toBe(
      false,
    );
    const parsed = reprintFolioFormSchema.safeParse({ folio: " ord-0001 ", kind: "bag" });
    expect(parsed.success).toBe(true);
    if (parsed.success) {
      expect(parsed.data).toEqual({ folio: "ord-0001", kind: "bag" });
    }
  });

  it("parses print ticket and drawer status responses", () => {
    const ticket = printTicketResultSchema.parse({
      driver: "mock",
      kind: "customer",
      folio: "ORD-0001",
      reprint: true,
      simulated: true,
      paperWidthMm: 80,
      preview: "ORD-0001",
    });
    expect(ticket.reprint).toBe(true);

    const drawer = drawerStatusSchema.parse({
      opened: false,
      driver: "network",
      simulated: false,
      error: "connection refused",
    });
    expect(drawer.opened).toBe(false);
    expect(drawer.error).toBe("connection refused");
  });
});
