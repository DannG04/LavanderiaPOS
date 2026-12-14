import { useMutation, useQuery } from "@tanstack/react-query";

import { printTicketResultSchema } from "@/features/hardware/schemas";
import { call } from "@/lib/ipc";
import { useHardwareUiActions } from "@/stores/hardwareUi";

import { reportsSnapshotSchema } from "./schemas";

export const reportKeys = {
  all: ["reports"] as const,
  range: (fromDate: string, toDate: string) => ["reports", "range", { fromDate, toDate }] as const,
};

export function useReports(fromDate: string, toDate: string) {
  const validRange = Boolean(fromDate && toDate && fromDate <= toDate);
  return useQuery({
    queryKey: reportKeys.range(fromDate, toDate),
    queryFn: () => call("get_reports", reportsSnapshotSchema, { fromDate, toDate }),
    enabled: validRange,
  });
}

export function usePrintSalesReport() {
  const actions = useHardwareUiActions();
  return useMutation({
    mutationFn: ({ fromDate, toDate }: { fromDate: string; toDate: string }) =>
      call("print_sales_report", printTicketResultSchema, { fromDate, toDate }),
    onSuccess: (result) => {
      if (result.simulated) {
        actions.showPreview(result);
      } else {
        actions.showNotice({
          tone: "success",
          message: "Resumen de ventas enviado a la impresora.",
        });
      }
    },
  });
}
