import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { z } from "zod";

import { call } from "@/lib/ipc";

import { type ServicePayload, serviceSchema } from "./schemas";

export const serviceKeys = {
  all: ["services"] as const,
  list: (includeInactive: boolean) => ["services", "list", { includeInactive }] as const,
};

export function useServices(includeInactive: boolean) {
  return useQuery({
    queryKey: serviceKeys.list(includeInactive),
    queryFn: () => call("list_services", z.array(serviceSchema), { includeInactive }),
  });
}

export function useCreateService() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: ServicePayload) => call("create_service", serviceSchema, { input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: serviceKeys.all }),
  });
}

export function useUpdateService() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, input }: { id: number; input: ServicePayload }) =>
      call("update_service", serviceSchema, { id, input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: serviceKeys.all }),
  });
}

export function useSetServiceActive() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ id, active }: { id: number; active: boolean }) =>
      call("set_service_active", serviceSchema, { id, active }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: serviceKeys.all }),
  });
}
