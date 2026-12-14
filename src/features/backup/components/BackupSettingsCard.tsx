import { AlertTriangle, Check, Database, HardDriveDownload, Save } from "lucide-react";
import { type SubmitEvent, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { formatBytes } from "@/features/updates/service";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";

import { useBackupStatus, useCreateBackupNow, useUpdateBackupConfig } from "../api";
import { backupConfigFormSchema, type BackupStatus, SECONDARY_DIR_MAX } from "../schemas";

interface FormErrors {
  retentionCount?: string;
  secondaryDir?: string;
}

export function BackupSettingsCard({ canEdit }: { canEdit: boolean }) {
  const statusQuery = useBackupStatus();

  if (statusQuery.isPending) {
    return null;
  }

  if (statusQuery.isError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
      >
        {errorMessage(statusQuery.error)}
      </div>
    );
  }

  return <BackupSettingsForm status={statusQuery.data} canEdit={canEdit} />;
}

function BackupSettingsForm({ status, canEdit }: { status: BackupStatus; canEdit: boolean }) {
  const saveConfig = useUpdateBackupConfig();
  const createBackup = useCreateBackupNow();

  const [enabled, setEnabled] = useState(status.config.enabled);
  const [retentionCount, setRetentionCount] = useState(String(status.config.retentionCount));
  const [secondaryDir, setSecondaryDir] = useState(status.config.secondaryDir);
  const [errors, setErrors] = useState<FormErrors>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit) return;

    const parsed = backupConfigFormSchema.safeParse({
      enabled,
      retentionCount,
      secondaryDir,
    });

    if (!parsed.success) {
      const next: FormErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string") {
          next[key as keyof FormErrors] ??= issue.message;
        }
      }
      setErrors(next);
      setSavedBanner(false);
      return;
    }

    setErrors({});
    saveConfig.mutate(parsed.data, {
      onSuccess: () => setSavedBanner(true),
    });
  };

  const busy = saveConfig.isPending || createBackup.isPending;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Database className="size-4 text-primary" aria-hidden />
          <h2 className="text-base font-semibold tracking-tight">
            Respaldo automático diario de la base de datos
          </h2>
        </div>

        <Badge variant={status.config.enabled ? "secondary" : "outline"}>
          {status.config.enabled ? "Activo" : "Pausado"}
        </Badge>
      </div>

      <div className="flex flex-col gap-1 text-xs text-muted-foreground">
        <p>
          Carpeta local: <span className="font-mono text-foreground">{status.primaryDir}</span>
        </p>
        <p>
          Último respaldo:{" "}
          <strong className="font-medium text-foreground">
            {status.lastBackupAt ? formatLocalDateTime(status.lastBackupAt) : "Aún sin respaldos"}
          </strong>
        </p>
      </div>

      <label className="flex cursor-pointer items-center gap-2.5 text-sm select-none">
        <input
          type="checkbox"
          checked={enabled}
          onChange={(event) => {
            setEnabled(event.target.checked);
            setSavedBanner(false);
          }}
          disabled={!canEdit || busy}
          className="size-4 rounded border-input accent-primary"
        />
        <span>Crear respaldo automático diario al abrir la aplicación</span>
      </label>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
        <div className="flex flex-col gap-1.5">
          <Label htmlFor="backup-retention-count">Copias a conservar</Label>
          <Input
            id="backup-retention-count"
            inputMode="numeric"
            value={retentionCount}
            onChange={(event) => {
              setRetentionCount(event.target.value);
              setSavedBanner(false);
              setErrors((prev) => ({ ...prev, retentionCount: undefined }));
            }}
            className="tabular-nums"
            disabled={!canEdit || busy}
          />
          {errors.retentionCount ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.retentionCount}
            </p>
          ) : null}
        </div>

        <div className="flex flex-col gap-1.5 sm:col-span-2">
          <Label htmlFor="backup-secondary-dir">
            Carpeta secundaria opcional (USB / OneDrive / Google Drive)
          </Label>
          <Input
            id="backup-secondary-dir"
            maxLength={SECONDARY_DIR_MAX}
            placeholder="Ej. E:\RespaldosLavanderia"
            value={secondaryDir}
            onChange={(event) => {
              setSecondaryDir(event.target.value);
              setSavedBanner(false);
              setErrors((prev) => ({ ...prev, secondaryDir: undefined }));
            }}
            disabled={!canEdit || busy}
          />
          {errors.secondaryDir ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.secondaryDir}
            </p>
          ) : null}
        </div>
      </div>

      {saveConfig.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(saveConfig.error)}
        </p>
      ) : null}

      {createBackup.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(createBackup.error)}
        </p>
      ) : null}

      {createBackup.isSuccess ? (
        <div
          role="status"
          className="flex flex-col gap-1 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm text-emerald-950"
        >
          <div className="flex items-center gap-2 font-medium">
            <Check className="size-4 shrink-0" aria-hidden />
            Respaldo creado: {createBackup.data.backup.fileName} (
            {formatBytes(createBackup.data.backup.sizeBytes)})
            {createBackup.data.secondaryCopied ? " · copiado a carpeta secundaria" : ""}
          </div>
          {createBackup.data.secondaryError ? (
            <div className="flex items-start gap-1.5 text-xs text-amber-900">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" aria-hidden />
              <span>{createBackup.data.secondaryError}</span>
            </div>
          ) : null}
        </div>
      ) : null}

      {savedBanner ? (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
          <Check className="size-4" aria-hidden />
          Configuración de respaldos guardada.
        </p>
      ) : null}

      {status.backups.length > 0 ? (
        <div className="flex flex-col gap-1.5">
          <span className="text-xs font-medium text-muted-foreground">
            Respaldos recientes ({status.backups.length})
          </span>
          <ul className="max-h-36 divide-y overflow-auto rounded-lg border bg-background text-xs">
            {status.backups.slice(0, 8).map((file) => (
              <li key={file.fileName} className="flex items-center justify-between gap-3 px-3 py-2">
                <span className="truncate font-mono text-foreground">{file.fileName}</span>
                <span className="shrink-0 text-muted-foreground tabular-nums">
                  {formatBytes(file.sizeBytes)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={busy}
            onClick={() => createBackup.mutate()}
          >
            <HardDriveDownload data-icon="inline-start" />
            {createBackup.isPending ? "Respaldando…" : "Respaldar ahora"}
          </Button>

          <Button type="submit" disabled={busy}>
            <Save data-icon="inline-start" />
            {saveConfig.isPending ? "Guardando…" : "Guardar respaldos"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
