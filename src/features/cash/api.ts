import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { printTicketResultSchema } from "@/features/hardware/schemas";
import { call } from "@/lib/ipc";
import { useHardwareUiActions } from "@/stores/hardwareUi";

import {
  cashClosingDetailSchema,
  cashClosingSchema,
  cashRegisterStateSchema,
  type CloseCashRegisterPayload,
  type OpenCashRegisterPayload,
  type RecordCashMovementPayload,
} from "./schemas";

export const cashKeys = {
  all: ["cash"] as const,
  state: ["cash", "state"] as const,
  closings: ["cash", "closings"] as const,
  closing: (id: number) => ["cash", "closing", id] as const,
};

export function useCashRegisterState() {
  return useQuery({
    queryKey: cashKeys.state,
    queryFn: () => call("get_cash_register_state", cashRegisterStateSchema),
  });
}

export function useOpenCashRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: OpenCashRegisterPayload) =>
      call("open_cash_register", cashRegisterStateSchema, { input }),
    onSuccess: (nextState) => {
      queryClient.setQueryData(cashKeys.state, nextState);
      return queryClient.invalidateQueries({ queryKey: cashKeys.all });
    },
  });
}

export function useRecordCashMovement() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: RecordCashMovementPayload) =>
      call("record_cash_movement", cashRegisterStateSchema, { input }),
    onSuccess: (nextState) => {
      queryClient.setQueryData(cashKeys.state, nextState);
      return queryClient.invalidateQueries({ queryKey: cashKeys.all });
    },
  });
}

export function useCloseCashRegister() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CloseCashRegisterPayload) =>
      call("close_cash_register", cashClosingDetailSchema, { input }),
    onSuccess: (detail) => {
      queryClient.setQueryData(cashKeys.closing(detail.id), detail);
      return queryClient.invalidateQueries({ queryKey: cashKeys.all });
    },
  });
}

export function useCashClosings(enabled: boolean, limit = 100) {
  return useQuery({
    queryKey: [...cashKeys.closings, { limit }] as const,
    queryFn: () => call("list_cash_closings", z.array(cashClosingSchema), { limit }),
    enabled,
  });
}

export function useCashClosingDetail(id: number | null) {
  return useQuery({
    queryKey: id === null ? ["cash", "closing", "none"] : cashKeys.closing(id),
    queryFn: () => {
      if (id === null) {
        throw new Error("closing id is required");
      }
      return call("get_cash_closing", cashClosingDetailSchema, { id });
    },
    enabled: id !== null,
  });
}

export function usePrintCashClosing() {
  const hardwareActions = useHardwareUiActions();
  return useMutation({
    mutationFn: ({ id, reprint = false }: { id: number; reprint?: boolean }) =>
      call("print_cash_closing", printTicketResultSchema, { id, reprint }),
    onSuccess: (result) => {
      if (result.simulated) {
        hardwareActions.showPreview(result);
      } else {
        hardwareActions.showNotice({
          tone: "success",
          message: result.folio
            ? `Corte de caja enviado a la impresora (${result.folio}).`
            : "Corte de caja enviado a la impresora.",
        });
      }
    },
  });
}
