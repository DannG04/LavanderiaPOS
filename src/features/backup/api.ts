import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

import { call } from "@/lib/ipc";

import {
  type BackupConfig,
  backupConfigSchema,
  backupRunResultSchema,
  backupStatusSchema,
} from "./schemas";

export const backupKeys = {
  status: ["backup", "status"] as const,
};

export function useBackupStatus() {
  return useQuery({
    queryKey: backupKeys.status,
    queryFn: () => call("get_backup_status", backupStatusSchema),
  });
}

export function useUpdateBackupConfig() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (input: BackupConfig) =>
      call("update_backup_config", backupConfigSchema, { input }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: backupKeys.status }),
  });
}

export function useCreateBackupNow() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => call("create_backup_now", backupRunResultSchema),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: backupKeys.status }),
  });
}
