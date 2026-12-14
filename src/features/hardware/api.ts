import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/ipc";
import { useHardwareUiActions } from "@/stores/hardwareUi";

import {
  drawerStatusSchema,
  type OrderTicketKind,
  type PrinterConfig,
  printerConfigSchema,
  type PrintTicketResult,
  printTicketResultSchema,
  type ScaleConfig,
  scaleConfigSchema,
  scaleReadingSchema,
  serialPortInfoSchema,
} from "./schemas";

export const hardwareKeys = {
  all: ["hardware"] as const,
  printerConfig: ["hardware", "printer-config"] as const,
  systemPrinters: ["hardware", "system-printers"] as const,
  scaleConfig: ["hardware", "scale-config"] as const,
  serialPorts: ["hardware", "serial-ports"] as const,
};

export function usePrinterConfig() {
  return useQuery({
    queryKey: hardwareKeys.printerConfig,
    queryFn: () => call("get_printer_config", printerConfigSchema),
  });
}

export function useUpdatePrinterConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: PrinterConfig) =>
      call("update_printer_config", printerConfigSchema, { input }),
    onSuccess: (saved) => {
      queryClient.setQueryData(hardwareKeys.printerConfig, saved);
    },
  });
}

export function useSystemPrinters(enabled: boolean) {
  return useQuery({
    queryKey: hardwareKeys.systemPrinters,
    queryFn: () => call("list_system_printers", z.array(z.string())),
    enabled,
    staleTime: 30_000,
  });
}

function handleTicketResult(
  result: PrintTicketResult,
  actions: ReturnType<typeof useHardwareUiActions>,
) {
  if (result.simulated) {
    actions.showPreview(result);
  } else {
    actions.showNotice({
      tone: "success",
      message: result.folio
        ? `Ticket enviado a la impresora (${result.folio}).`
        : "Ticket de prueba enviado a la impresora.",
    });
  }
}

export function usePrintOrderTicket() {
  const actions = useHardwareUiActions();
  return useMutation({
    mutationFn: ({
      orderId,
      kind,
      reprint = false,
    }: {
      orderId: number;
      kind: OrderTicketKind;
      reprint?: boolean;
    }) =>
      call("print_order_ticket", printTicketResultSchema, {
        orderId,
        kind,
        reprint,
      }),
    onSuccess: (result) => handleTicketResult(result, actions),
  });
}

export function useReprintOrderTicketByFolio() {
  const actions = useHardwareUiActions();
  return useMutation({
    mutationFn: ({ folio, kind }: { folio: string; kind: OrderTicketKind }) =>
      call("reprint_order_ticket_by_folio", printTicketResultSchema, {
        folio,
        kind,
      }),
    onSuccess: (result) => handleTicketResult(result, actions),
  });
}

export function usePrintTestTicket() {
  const actions = useHardwareUiActions();
  return useMutation({
    mutationFn: () => call("print_test_ticket", printTicketResultSchema),
    onSuccess: (result) => handleTicketResult(result, actions),
  });
}

export interface OpenDrawerPayload {
  supervisorId?: number;
  supervisorPin?: string;
}

export function useOpenCashDrawer() {
  const queryClient = useQueryClient();
  const actions = useHardwareUiActions();
  return useMutation({
    mutationFn: (input?: OpenDrawerPayload) =>
      call("open_cash_drawer", drawerStatusSchema, {
        input: input ?? null,
      }),
    onSuccess: (status) => {
      actions.notifyDrawerStatus(status, "manual");
      return queryClient.invalidateQueries({ queryKey: ["cash"] });
    },
  });
}

export function useScaleConfig() {
  return useQuery({
    queryKey: hardwareKeys.scaleConfig,
    queryFn: () => call("get_scale_config", scaleConfigSchema),
  });
}

export function useUpdateScaleConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ScaleConfig) => call("update_scale_config", scaleConfigSchema, { input }),
    onSuccess: (saved) => {
      queryClient.setQueryData(hardwareKeys.scaleConfig, saved);
    },
  });
}

export function useSerialPorts(enabled: boolean) {
  return useQuery({
    queryKey: hardwareKeys.serialPorts,
    queryFn: () => call("list_serial_ports", z.array(serialPortInfoSchema)),
    enabled,
    staleTime: 30_000,
  });
}

export function useReadScaleWeight() {
  return useMutation({
    mutationFn: () => call("read_scale_weight", scaleReadingSchema),
  });
}
