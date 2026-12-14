import { AlertTriangle, Download, Loader2, RefreshCw, Sparkles, X } from "lucide-react";

import { Button } from "@/components/ui/button";
import { formatBytes } from "@/features/updates/service";
import {
  useAvailableUpdate,
  useDismissedUpdateVersion,
  useDownloadedBytes,
  useTotalBytes,
  useUpdateError,
  useUpdaterActions,
  useUpdateStatus,
} from "@/stores/updater";

/**
 * Non-intrusive top bar shown inside the workspace when a newer signed release
 * is available or actively downloading/installing.
 */
export function UpdateBanner() {
  const status = useUpdateStatus();
  const availableUpdate = useAvailableUpdate();
  const downloadedBytes = useDownloadedBytes();
  const totalBytes = useTotalBytes();
  const error = useUpdateError();
  const dismissedVersion = useDismissedUpdateVersion();
  const { installUpdate, dismissBanner } = useUpdaterActions();

  if (!availableUpdate) return null;

  const isBusy = status === "downloading" || status === "installing";
  if (!isBusy && dismissedVersion === availableUpdate.version) {
    return null;
  }

  const percent =
    totalBytes && totalBytes > 0
      ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
      : null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="flex shrink-0 flex-col gap-2 border-b border-primary/20 bg-primary/5 px-6 py-2.5 text-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2.5">
          {status === "error" ? (
            <AlertTriangle className="size-4 shrink-0 text-destructive" aria-hidden />
          ) : isBusy ? (
            <Loader2 className="size-4 shrink-0 animate-spin text-primary" aria-hidden />
          ) : (
            <Sparkles className="size-4 shrink-0 text-primary" aria-hidden />
          )}

          <div className="flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
            {status === "downloading" ? (
              <span className="font-medium text-foreground">
                Descargando versión v{availableUpdate.version}…
              </span>
            ) : status === "installing" ? (
              <span className="font-medium text-foreground">
                Instalando versión v{availableUpdate.version} y reiniciando…
              </span>
            ) : status === "error" ? (
              <span className="font-medium text-destructive">{error}</span>
            ) : (
              <>
                <span className="font-semibold text-foreground">
                  Nueva versión v{availableUpdate.version} disponible
                </span>
                <span className="text-xs text-muted-foreground">
                  Tus datos y órdenes se conservan automáticamente.
                </span>
              </>
            )}
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          {status === "downloading" ? (
            <span className="text-xs font-medium text-muted-foreground tabular-nums">
              {percent !== null && totalBytes
                ? `${percent}% · ${formatBytes(downloadedBytes)} / ${formatBytes(totalBytes)}`
                : formatBytes(downloadedBytes)}
            </span>
          ) : status === "installing" ? null : (
            <>
              <Button
                type="button"
                size="sm"
                onClick={() => {
                  void installUpdate();
                }}
              >
                {status === "error" ? (
                  <RefreshCw data-icon="inline-start" />
                ) : (
                  <Download data-icon="inline-start" />
                )}
                {status === "error" ? "Reintentar" : "Actualizar ahora"}
              </Button>

              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                aria-label="Posponer aviso de actualización"
                onClick={dismissBanner}
              >
                <X className="size-3.5" />
              </Button>
            </>
          )}
        </div>
      </div>

      {status === "downloading" ? (
        <div
          role="progressbar"
          aria-label="Progreso de descarga de la actualización"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={percent ?? undefined}
          className="h-1.5 w-full overflow-hidden rounded-full bg-primary/15"
        >
          <div
            className="h-full rounded-full bg-primary transition-[width] duration-150"
            style={{ width: percent !== null ? `${percent}%` : "35%" }}
          />
        </div>
      ) : null}
    </div>
  );
}
