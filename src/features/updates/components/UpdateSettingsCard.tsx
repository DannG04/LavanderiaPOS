import { AlertTriangle, CheckCircle2, Download, Loader2, RefreshCw, Sparkles } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { formatBytes } from "@/features/updates/service";
import { formatLocalDateTime } from "@/lib/dates";
import { cn } from "@/lib/utils";
import {
  useAvailableUpdate,
  useCurrentAppVersion,
  useDownloadedBytes,
  useLastUpdateCheckAt,
  useTotalBytes,
  useUpdateError,
  useUpdaterActions,
  useUpdaterSupported,
  useUpdateStatus,
} from "@/stores/updater";

export function UpdateSettingsCard() {
  const isSupported = useUpdaterSupported();
  const currentVersion = useCurrentAppVersion();
  const status = useUpdateStatus();
  const availableUpdate = useAvailableUpdate();
  const downloadedBytes = useDownloadedBytes();
  const totalBytes = useTotalBytes();
  const error = useUpdateError();
  const lastCheckedAt = useLastUpdateCheckAt();
  const { checkForUpdates, installUpdate } = useUpdaterActions();

  const isChecking = status === "checking";
  const isDownloading = status === "downloading";
  const isInstalling = status === "installing";
  const isBusy = isChecking || isDownloading || isInstalling;

  const percent =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : null;

  return (
    <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Sparkles className="size-4 text-primary" aria-hidden />
          <h2 className="text-base font-semibold tracking-tight">
            Actualizaciones de la aplicación
          </h2>
        </div>

        <StatusBadge status={status} hasUpdate={availableUpdate !== null} />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
          <span>
            Versión instalada:{" "}
            <strong className="font-semibold text-foreground tabular-nums">
              {currentVersion ? `v${currentVersion}` : "—"}
            </strong>
          </span>
          {lastCheckedAt ? (
            <span className="text-xs">
              Última comprobación: {formatLocalDateTime(lastCheckedAt)}
            </span>
          ) : null}
        </div>

        {isSupported ? (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={isBusy}
            onClick={() => {
              void checkForUpdates({ silent: false });
            }}
          >
            <RefreshCw data-icon="inline-start" className={cn(isChecking && "animate-spin")} />
            {isChecking ? "Buscando…" : "Buscar actualizaciones"}
          </Button>
        ) : null}
      </div>

      {!isSupported ? (
        <p className="rounded-lg border bg-muted/30 px-3.5 py-2.5 text-xs text-muted-foreground">
          Las actualizaciones automáticas solo están disponibles en la aplicación instalada de
          escritorio.
        </p>
      ) : null}

      {status === "up-to-date" && !availableUpdate ? (
        <p
          role="status"
          className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50/70 px-3.5 py-2.5 text-sm font-medium text-emerald-900"
        >
          <CheckCircle2 className="size-4 shrink-0" aria-hidden />
          Tu aplicación está actualizada a la versión más reciente.
        </p>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3.5 py-2.5 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>{error}</span>
        </div>
      ) : null}

      {availableUpdate ? (
        <div className="flex flex-col gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-col gap-0.5">
              <span className="text-sm font-semibold text-foreground">
                Versión v{availableUpdate.version} lista para instalar
              </span>
              {availableUpdate.date ? (
                <span className="text-xs text-muted-foreground">
                  Publicada: {formatLocalDateTime(availableUpdate.date)}
                </span>
              ) : null}
            </div>

            <Button
              type="button"
              size="sm"
              disabled={isBusy}
              onClick={() => {
                void installUpdate();
              }}
            >
              {isDownloading || isInstalling ? (
                <Loader2 data-icon="inline-start" className="animate-spin" />
              ) : (
                <Download data-icon="inline-start" />
              )}
              {isDownloading
                ? "Descargando…"
                : isInstalling
                  ? "Instalando…"
                  : `Descargar e instalar v${availableUpdate.version}`}
            </Button>
          </div>

          {availableUpdate.body?.trim() ? (
            <div className="rounded-lg border bg-background/80 p-3 text-xs leading-relaxed whitespace-pre-line text-foreground/90">
              {availableUpdate.body.trim()}
            </div>
          ) : null}

          {isDownloading ? (
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                <span>Descargando paquete firmado…</span>
                <span>
                  {percent !== null && totalBytes
                    ? `${percent}% · ${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
                    : formatBytes(downloadedBytes)}
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Progreso de descarga"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={percent ?? undefined}
                className="h-2 w-full overflow-hidden rounded-full bg-primary/15"
              >
                <div
                  className="h-full rounded-full bg-primary transition-[width] duration-150"
                  style={{ width: percent !== null ? `${percent}%` : "35%" }}
                />
              </div>
            </div>
          ) : null}

          {isInstalling ? (
            <p role="status" className="text-xs font-medium text-primary">
              Instalando actualización… la aplicación se reiniciará automáticamente.
            </p>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function StatusBadge({
  status,
  hasUpdate,
}: {
  status: ReturnType<typeof useUpdateStatus>;
  hasUpdate: boolean;
}) {
  if (status === "downloading") {
    return <Badge variant="secondary">Descargando…</Badge>;
  }
  if (status === "installing") {
    return <Badge variant="secondary">Instalando…</Badge>;
  }
  if (status === "checking") {
    return <Badge variant="secondary">Buscando…</Badge>;
  }
  if (hasUpdate) {
    return <Badge>Actualización disponible</Badge>;
  }
  if (status === "up-to-date") {
    return <Badge variant="secondary">Al día</Badge>;
  }
  if (status === "error") {
    return <Badge variant="destructive">Error</Badge>;
  }
  return <Badge variant="outline">Automáticas</Badge>;
}
