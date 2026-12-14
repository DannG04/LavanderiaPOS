import { getVersion } from "@tauri-apps/api/app";
import { isTauri } from "@tauri-apps/api/core";
import { relaunch } from "@tauri-apps/plugin-process";
import { check, type DownloadEvent } from "@tauri-apps/plugin-updater";

export interface UpdateMetadata {
  version: string;
  currentVersion: string;
  date?: string;
  body?: string;
}

export interface UpdateHandle extends UpdateMetadata {
  downloadAndInstall: (
    onEvent?: (event: DownloadEvent) => void,
    options?: { restartAfterInstall?: boolean; timeout?: number },
  ) => Promise<void>;
  close: () => Promise<void>;
}

export interface UpdaterAdapter {
  isAvailable: () => boolean;
  getAppVersion: () => Promise<string>;
  checkUpdate: () => Promise<UpdateHandle | null>;
  relaunchApp: () => Promise<void>;
}

const CHECK_TIMEOUT_MS = 15_000;
const DOWNLOAD_TIMEOUT_MS = 120_000;

export const defaultUpdaterAdapter: UpdaterAdapter = {
  isAvailable: () => isTauri(),
  getAppVersion: () => getVersion(),
  checkUpdate: async () => {
    const update = await check({ timeout: CHECK_TIMEOUT_MS });
    if (!update) return null;
    return {
      version: update.version,
      currentVersion: update.currentVersion,
      date: update.date,
      body: update.body,
      downloadAndInstall: (onEvent, options) =>
        update.downloadAndInstall(onEvent, {
          restartAfterInstall: options?.restartAfterInstall ?? true,
          timeout: options?.timeout ?? DOWNLOAD_TIMEOUT_MS,
        }),
      close: () => update.close(),
    };
  },
  relaunchApp: () => relaunch(),
};

let activeAdapter: UpdaterAdapter = defaultUpdaterAdapter;

export function getUpdaterAdapter(): UpdaterAdapter {
  return activeAdapter;
}

/** Overrides the updater adapter (intended for automated tests). */
export function setUpdaterAdapter(adapter: UpdaterAdapter): void {
  activeAdapter = adapter;
}

export function resetUpdaterAdapter(): void {
  activeAdapter = defaultUpdaterAdapter;
}

/** Formats byte counts into a compact human-readable label (KB / MB). */
export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(0)} KB`;
  const mb = kb / 1024;
  return `${mb.toFixed(1)} MB`;
}

/** Maps raw updater/network errors to clear Spanish messages for POS users. */
export function friendlyUpdateError(err: unknown): string {
  const raw = err instanceof Error ? err.message : typeof err === "string" ? err : "";
  const lower = raw.toLowerCase();

  if (
    lower.includes("network") ||
    lower.includes("dns") ||
    lower.includes("timed out") ||
    lower.includes("timeout") ||
    lower.includes("connect") ||
    lower.includes("failed to fetch") ||
    lower.includes("error sending request")
  ) {
    return "No se pudo conectar al servidor de actualizaciones. Verifica tu conexión a internet e intenta de nuevo.";
  }

  if (lower.includes("signature") || lower.includes("pubkey") || lower.includes("verify")) {
    return "La firma de la actualización no es válida. Se canceló la instalación por seguridad.";
  }

  if (lower.includes("404") || lower.includes("not found") || lower.includes("release")) {
    return "No se encontró un paquete de actualización publicado para este equipo.";
  }

  return raw.trim()
    ? `No se pudo completar la actualización: ${raw.trim()}`
    : "No se pudo completar la actualización. Intenta de nuevo más tarde.";
}
