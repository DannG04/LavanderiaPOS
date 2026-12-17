import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/ipc";

import { type CustomerPayload, customerSchema } from "./schemas";

export const customerKeys = {
  all: ["customers"] as const,
  list: (query: string, includeInactive: boolean) =>
    ["customers", "list", { query, includeInactive }] as const,
};

export function useCustomers(query: string, includeInactive: boolean, enabled = true) {
  const trimmed = query.trim();
  return useQuery({
    queryKey: customerKeys.list(trimmed, includeInactive),
    queryFn: () =>
      call("list_customers", z.array(customerSchema), {
        query: trimmed || null,
        includeInactive,
      }),
    enabled,
  });
}

export function useCreateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: CustomerPayload) => call("create_customer", customerSchema, { input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useUpdateCustomer() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: CustomerPayload }) =>
      call("update_customer", customerSchema, { id, input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}

export function useSetCustomerActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      call("set_customer_active", customerSchema, { id, active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: customerKeys.all }),
  });
}
