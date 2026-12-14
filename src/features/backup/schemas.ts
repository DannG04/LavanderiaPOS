import { z } from "zod";

export const MIN_RETENTION_COUNT = 3;
export const MAX_RETENTION_COUNT = 365;
export const SECONDARY_DIR_MAX = 260;

export const backupConfigSchema = z.object({
  enabled: z.boolean(),
  retentionCount: z.number().int().min(MIN_RETENTION_COUNT).max(MAX_RETENTION_COUNT),
  secondaryDir: z.string(),
});

export type BackupConfig = z.infer<typeof backupConfigSchema>;

export const backupConfigFormSchema = z
  .object({
    enabled: z.boolean(),
    retentionCount: z.string().trim(),
    secondaryDir: z
      .string()
      .trim()
      .max(SECONDARY_DIR_MAX, `Máximo ${SECONDARY_DIR_MAX} caracteres.`),
  })
  .superRefine((data, ctx) => {
    if (!/^\d+$/.test(data.retentionCount)) {
      ctx.addIssue({
        code: "custom",
        path: ["retentionCount"],
        message: `Ingresa un número entre ${MIN_RETENTION_COUNT} y ${MAX_RETENTION_COUNT}.`,
      });
      return;
    }
    const count = Number.parseInt(data.retentionCount, 10);
    if (count < MIN_RETENTION_COUNT || count > MAX_RETENTION_COUNT) {
      ctx.addIssue({
        code: "custom",
        path: ["retentionCount"],
        message: `Ingresa entre ${MIN_RETENTION_COUNT} y ${MAX_RETENTION_COUNT} respaldos.`,
      });
    }
  })
  .transform((data): BackupConfig => ({
    enabled: data.enabled,
    retentionCount: Number.parseInt(data.retentionCount, 10),
    secondaryDir: data.secondaryDir,
  }));

export const backupFileInfoSchema = z.object({
  fileName: z.string(),
  path: z.string(),
  sizeBytes: z.number().int().nonnegative(),
  createdAt: z.string(),
});

export type BackupFileInfo = z.infer<typeof backupFileInfoSchema>;

export const backupStatusSchema = z.object({
  config: backupConfigSchema,
  primaryDir: z.string(),
  lastBackupAt: z.string().nullable(),
  lastBackupDate: z.string().nullable(),
  backups: z.array(backupFileInfoSchema),
});

export type BackupStatus = z.infer<typeof backupStatusSchema>;

export const backupRunResultSchema = z.object({
  backup: backupFileInfoSchema,
  secondaryCopied: z.boolean(),
  secondaryError: z.string().optional(),
  prunedCount: z.number().int().nonnegative(),
});

export type BackupRunResult = z.infer<typeof backupRunResultSchema>;
