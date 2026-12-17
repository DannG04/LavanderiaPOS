import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { orderKeys } from "@/features/orders/api";
import { call } from "@/lib/ipc";

import {
  type DisposeStoragePayload,
  inventoryOverviewSchema,
  type UpdateStoragePayload,
} from "./schemas";

export const inventoryKeys = {
  all: ["inventory"] as const,
  list: (query: string) => ["inventory", "list", { query }] as const,
};

export function useInventory(query = "") {
  const trimmed = query.trim();
  return useQuery({
    queryKey: inventoryKeys.list(trimmed),
    queryFn: () =>
      call("list_inventory", inventoryOverviewSchema, {
        query: trimmed || null,
      }),
  });
}

export function useUpdateOrderStorage() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, input }: { orderId: number; input: UpdateStoragePayload }) =>
      call("update_order_storage", z.null(), { orderId, input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
  });
}

export function useDisposeUnclaimedOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ orderId, input }: { orderId: number; input: DisposeStoragePayload }) =>
      call("dispose_unclaimed_order", z.null(), { orderId, input }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
        queryClient.invalidateQueries({ queryKey: orderKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
      ]),
  });
}

export function useRestoreUnclaimedOrder() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (orderId: number) => call("restore_unclaimed_order", z.null(), { orderId }),
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
        queryClient.invalidateQueries({ queryKey: orderKeys.all }),
        queryClient.invalidateQueries({ queryKey: ["customers"] }),
      ]),
  });
}

export function useUpdateUnclaimedThreshold() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (days: number) => call("update_unclaimed_threshold", z.number().int(), { days }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: inventoryKeys.all }),
  });
}
