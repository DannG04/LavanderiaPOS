import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/ipc";
import { useHardwareUiActions } from "@/stores/hardwareUi";

import {
  type CreateOrderPayload,
  orderActionResultSchema,
  orderDetailSchema,
  type OrderStatus,
  orderSummarySchema,
  type PaymentPayload,
} from "./schemas";

export const orderKeys = {
  all: ["orders"] as const,
  list: (query: string, status: OrderStatus | null) =>
    ["orders", "list", { query, status }] as const,
  detail: (id: number) => ["orders", "detail", id] as const,
};

export function useOrders(query: string, status: OrderStatus | null) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: orderKeys.list(trimmed, status),
    queryFn: () =>
      call("list_orders", z.array(orderSummarySchema), {
        query: trimmed || null,
        status,
      }),
  });
}

export function useOrderDetail(id: number | null) {
  return useQuery({
    queryKey: id === null ? ["orders", "detail", "none"] : orderKeys.detail(id),
    queryFn: () => {
      if (id === null) {
        throw new Error("order id is required");
      }
      return call("get_order", orderDetailSchema, { id });
    },
    enabled: id !== null,
  });
}

export function useCreateOrder() {
  const queryClient = useQueryClient();
  const hardwareActions = useHardwareUiActions();
  return useMutation({
    mutationFn: (input: CreateOrderPayload) =>
      call("create_order", orderActionResultSchema, { input }),
    onSuccess: (created) => {
      const { drawer, ...detail } = created;
      if (drawer) {
        hardwareActions.notifyDrawerStatus(drawer, "payment");
      }
      queryClient.setQueryData(orderKeys.detail(detail.id), detail);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: orderKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
        queryClient.invalidateQueries({ queryKey: ["cash"] }),
      ]);
    },
  });
}

export function useUpdateOrderStatus() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, status }: { id: number; status: OrderStatus }) =>
      call("update_order_status", orderDetailSchema, { id, status }),
    onSuccess: (updated) => {
      queryClient.setQueryData(orderKeys.detail(updated.id), updated);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: orderKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
        queryClient.invalidateQueries({ queryKey: ["cash"] }),
      ]);
    },
  });
}

export function useAddOrderPayment() {
  const queryClient = useQueryClient();
  const hardwareActions = useHardwareUiActions();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: PaymentPayload }) =>
      call("add_order_payment", orderActionResultSchema, { id, input }),
    onSuccess: (updated) => {
      const { drawer, ...detail } = updated;
      if (drawer) {
        hardwareActions.notifyDrawerStatus(drawer, "payment");
      }
      queryClient.setQueryData(orderKeys.detail(detail.id), detail);
      return Promise.all([
        queryClient.invalidateQueries({ queryKey: orderKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["inventory"] }),
        queryClient.invalidateQueries({ queryKey: ["reports"] }),
        queryClient.invalidateQueries({ queryKey: ["cash"] }),
      ]);
    },
  });
}
