import { z } from "zod";

import { MAX_WEIGHT_GRAMS, parseKgToGrams } from "@/lib/weight";

export const BUSINESS_NAME_MAX = 80;
export const BUSINESS_PHONE_MAX = 30;
export const BUSINESS_ADDRESS_MAX = 160;
export const TICKET_FOOTER_MAX = 120;
export const PRINTER_NAME_MAX = 160;
export const NETWORK_HOST_MAX = 253;

export const printerDriverSchema = z.enum(["mock", "windows_raw", "network"]);
export type PrinterDriver = z.infer<typeof printerDriverSchema>;

export const PRINTER_DRIVER_LABELS: Record<PrinterDriver, string> = {
  mock: "Simulada (vista previa)",
  windows_raw: "Windows (Spooler RAW)",
  network: "Red TCP/IP (puerto 9100)",
};

export const PRINTER_DRIVER_DESCRIPTIONS: Record<PrinterDriver, string> = {
  mock: "Muestra el ticket en pantalla sin necesidad de impresora física.",
  windows_raw: "Envía comandos ESC/POS directamente a una impresora instalada en Windows.",
  network: "Envía comandos ESC/POS por red Ethernet/Wi-Fi a una dirección IP y puerto.",
};

export const orderTicketKindSchema = z.enum(["customer", "bag"]);
export type OrderTicketKind = z.infer<typeof orderTicketKindSchema>;

export const ticketKindSchema = z.enum(["customer", "bag", "test", "report", "cash_closing"]);
export type TicketKind = z.infer<typeof ticketKindSchema>;

export const TICKET_KIND_LABELS: Record<TicketKind, string> = {
  customer: "Ticket cliente",
  bag: "Etiqueta de bolsa",
  test: "Ticket de prueba",
  report: "Resumen de ventas",
  cash_closing: "Corte de caja",
};

export const paperWidthSchema = z.union([z.literal(58), z.literal(80)]);
export type PaperWidthMm = z.infer<typeof paperWidthSchema>;

export const printerConfigSchema = z.object({
  businessName: z.string(),
  businessPhone: z.string(),
  businessAddress: z.string(),
  ticketFooter: z.string(),
  driver: printerDriverSchema,
  windowsPrinterName: z.string(),
  networkHost: z.string(),
  networkPort: z.number().int().min(1).max(65535),
  paperWidthMm: paperWidthSchema,
  drawerOpenOnCash: z.boolean(),
});

export type PrinterConfig = z.infer<typeof printerConfigSchema>;

export const printerConfigFormSchema = z
  .object({
    businessName: z
      .string()
      .trim()
      .min(1, "Ingresa el nombre del negocio.")
      .max(BUSINESS_NAME_MAX, `Máximo ${BUSINESS_NAME_MAX} caracteres.`),
    businessPhone: z
      .string()
      .trim()
      .max(BUSINESS_PHONE_MAX, `Máximo ${BUSINESS_PHONE_MAX} caracteres.`),
    businessAddress: z
      .string()
      .trim()
      .max(BUSINESS_ADDRESS_MAX, `Máximo ${BUSINESS_ADDRESS_MAX} caracteres.`),
    ticketFooter: z
      .string()
      .trim()
      .max(TICKET_FOOTER_MAX, `Máximo ${TICKET_FOOTER_MAX} caracteres.`),
    driver: printerDriverSchema,
    windowsPrinterName: z
      .string()
      .trim()
      .max(PRINTER_NAME_MAX, `Máximo ${PRINTER_NAME_MAX} caracteres.`),
    networkHost: z
      .string()
      .trim()
      .max(NETWORK_HOST_MAX, `Máximo ${NETWORK_HOST_MAX} caracteres.`)
      .refine((v) => !/\s/.test(v), "La dirección IP o host no puede contener espacios."),
    networkPort: z.string().trim(),
    paperWidthMm: paperWidthSchema,
    drawerOpenOnCash: z.boolean(),
  })
  .superRefine((data, ctx) => {
    if (data.driver === "windows_raw" && data.windowsPrinterName.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["windowsPrinterName"],
        message: "Selecciona o escribe el nombre de la impresora de Windows.",
      });
    }
    if (data.driver === "network" && data.networkHost.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["networkHost"],
        message: "Ingresa la dirección IP o nombre de equipo de la impresora.",
      });
    }
    const portText = data.networkPort || "9100";
    if (!/^\d+$/.test(portText)) {
      ctx.addIssue({
        code: "custom",
        path: ["networkPort"],
        message: "Ingresa un puerto TCP válido (1 a 65535).",
      });
      return;
    }
    const port = Number.parseInt(portText, 10);
    if (!Number.isSafeInteger(port) || port < 1 || port > 65535) {
      ctx.addIssue({
        code: "custom",
        path: ["networkPort"],
        message: "Ingresa un puerto TCP válido (1 a 65535).",
      });
    }
  })
  .transform((data): PrinterConfig => ({
    businessName: data.businessName,
    businessPhone: data.businessPhone,
    businessAddress: data.businessAddress,
    ticketFooter: data.ticketFooter,
    driver: data.driver,
    windowsPrinterName: data.windowsPrinterName,
    networkHost: data.networkHost,
    networkPort: Number.parseInt(data.networkPort || "9100", 10),
    paperWidthMm: data.paperWidthMm,
    drawerOpenOnCash: data.drawerOpenOnCash,
  }));

export const printTicketResultSchema = z.object({
  driver: printerDriverSchema,
  kind: ticketKindSchema,
  folio: z.string().nullable(),
  reprint: z.boolean(),
  simulated: z.boolean(),
  paperWidthMm: paperWidthSchema,
  preview: z.string(),
});

export type PrintTicketResult = z.infer<typeof printTicketResultSchema>;

export const drawerStatusSchema = z.object({
  opened: z.boolean(),
  driver: printerDriverSchema,
  simulated: z.boolean(),
  error: z.string().optional(),
});

export type DrawerStatus = z.infer<typeof drawerStatusSchema>;

export const reprintFolioFormSchema = z.object({
  folio: z
    .string()
    .trim()
    .min(1, "Ingresa el folio de la orden (ej. ORD-0001).")
    .max(32, "Folio demasiado largo."),
  kind: orderTicketKindSchema,
});

export type ReprintFolioPayload = z.infer<typeof reprintFolioFormSchema>;

export const SCALE_PORT_MAX = 64;
export const SCALE_BAUD_RATES = [2400, 4800, 9600, 19200, 38400, 57600, 115200] as const;

export const scaleDriverSchema = z.enum(["manual", "mock", "serial"]);
export type ScaleDriver = z.infer<typeof scaleDriverSchema>;

export const SCALE_DRIVER_LABELS: Record<ScaleDriver, string> = {
  manual: "Captura manual",
  mock: "Simulada (pruebas)",
  serial: "Serial (RS-232 / USB)",
};

export const SCALE_DRIVER_DESCRIPTIONS: Record<ScaleDriver, string> = {
  manual: "El cajero escribe el peso en kilogramos directamente en cada orden.",
  mock: "Devuelve un peso fijo de prueba para validar el flujo sin báscula física.",
  serial: "Lee el peso directamente desde una báscula conectada por puerto COM.",
};

export const scaleProtocolSchema = z.enum(["generic", "torrey", "cas", "rhino"]);
export type ScaleProtocol = z.infer<typeof scaleProtocolSchema>;

export const SCALE_PROTOCOL_LABELS: Record<ScaleProtocol, string> = {
  generic: "Genérico (flujo continuo)",
  torrey: "Torrey (solicitud P)",
  cas: "CAS (solicitud W)",
  rhino: "Rhino (solicitud P)",
};

export const scaleConfigSchema = z.object({
  driver: scaleDriverSchema,
  portName: z.string(),
  baudRate: z.number().int(),
  protocol: scaleProtocolSchema,
  mockGrams: z.number().int().min(1).max(MAX_WEIGHT_GRAMS),
});

export type ScaleConfig = z.infer<typeof scaleConfigSchema>;

export const scaleConfigFormSchema = z
  .object({
    driver: scaleDriverSchema,
    portName: z.string().trim().max(SCALE_PORT_MAX, `Máximo ${SCALE_PORT_MAX} caracteres.`),
    baudRate: z.number().int(),
    protocol: scaleProtocolSchema,
    mockKg: z.string().trim(),
  })
  .superRefine((data, ctx) => {
    if (data.driver === "serial" && data.portName.length === 0) {
      ctx.addIssue({
        code: "custom",
        path: ["portName"],
        message: "Selecciona o escribe el puerto serial (ej. COM1).",
      });
    }
    if (!(SCALE_BAUD_RATES as readonly number[]).includes(data.baudRate)) {
      ctx.addIssue({
        code: "custom",
        path: ["baudRate"],
        message: "Selecciona una velocidad de baudios válida.",
      });
    }
    if (parseKgToGrams(data.mockKg) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["mockKg"],
        message: "Ingresa un peso simulado válido en kg (ej. 2.5).",
      });
    }
  })
  .transform((data): ScaleConfig => ({
    driver: data.driver,
    portName: data.portName,
    baudRate: data.baudRate,
    protocol: data.protocol,
    mockGrams: parseKgToGrams(data.mockKg) ?? 2500,
  }));

export const serialPortInfoSchema = z.object({
  name: z.string(),
  description: z.string(),
});

export type SerialPortInfo = z.infer<typeof serialPortInfoSchema>;

export const scaleReadingSchema = z.object({
  grams: z.number().int().positive(),
  stable: z.boolean(),
  raw: z.string(),
  driver: scaleDriverSchema,
  simulated: z.boolean(),
});

export type ScaleReading = z.infer<typeof scaleReadingSchema>;
