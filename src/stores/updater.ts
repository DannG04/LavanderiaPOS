import { create } from "zustand";

import {
  friendlyUpdateError,
  getUpdaterAdapter,
  type UpdateHandle,
  type UpdateMetadata,
} from "@/features/updates/service";

export type UpdateStatus =
  "idle" | "checking" | "available" | "up-to-date" | "downloading" | "installing" | "error";

interface CheckOptions {
  silent?: boolean;
}

interface UpdaterState {
  isSupported: boolean;
  currentVersion: string | null;
  status: UpdateStatus;
  availableUpdate: UpdateMetadata | null;
  downloadedBytes: number;
  totalBytes: number | null;
  error: string | null;
  dismissedVersion: string | null;
  lastCheckedAt: string | null;
  actions: {
    initVersion: () => Promise<void>;
    checkForUpdates: (options?: CheckOptions) => Promise<void>;
    installUpdate: () => Promise<void>;
    dismissBanner: () => void;
    clearError: () => void;
    reset: () => void;
  };
}

let activeUpdateHandle: UpdateHandle | null = null;

function releaseActiveHandle(): void {
  const handle = activeUpdateHandle;
  activeUpdateHandle = null;
  if (handle) {
    void handle.close().catch(() => undefined);
  }
}

function toMetadata(handle: UpdateHandle): UpdateMetadata {
  return {
    version: handle.version,
    currentVersion: handle.currentVersion,
    date: handle.date,
    body: handle.body,
  };
}

const INITIAL_DATA = {
  isSupported: true,
  currentVersion: null as string | null,
  status: "idle" as UpdateStatus,
  availableUpdate: null as UpdateMetadata | null,
  downloadedBytes: 0,
  totalBytes: null as number | null,
  error: null as string | null,
  dismissedVersion: null as string | null,
  lastCheckedAt: null as string | null,
};

const useUpdaterStore = create<UpdaterState>()((set, get) => ({
  ...INITIAL_DATA,
  actions: {
    initVersion: async () => {
      const adapter = getUpdaterAdapter();
      if (!adapter.isAvailable()) {
        set({ isSupported: false });
        return;
      }
      set({ isSupported: true });
      try {
        const version = await adapter.getAppVersion();
        set({ currentVersion: version });
      } catch {
        // Non-critical: version will still be populated on check().
      }
    },

    checkForUpdates: async ({ silent = false } = {}) => {
      const adapter = getUpdaterAdapter();
      if (!adapter.isAvailable()) {
        set({ isSupported: false });
        return;
      }

      const currentStatus = get().status;
      if (
        currentStatus === "checking" ||
        currentStatus === "downloading" ||
        currentStatus === "installing"
      ) {
        return;
      }

      const previousStatus = currentStatus;
      set({
        isSupported: true,
        status: silent && get().availableUpdate ? previousStatus : "checking",
        error: silent ? get().error : null,
      });

      try {
        const update = await adapter.checkUpdate();
        const checkedAt = new Date().toISOString();

        if (update) {
          releaseActiveHandle();
          activeUpdateHandle = update;
          const prevDismissed = get().dismissedVersion;
          set({
            currentVersion: update.currentVersion,
            availableUpdate: toMetadata(update),
            status: "available",
            error: null,
            downloadedBytes: 0,
            totalBytes: null,
            dismissedVersion: prevDismissed === update.version ? prevDismissed : null,
            lastCheckedAt: checkedAt,
          });
        } else {
          releaseActiveHandle();
          set({
            availableUpdate: null,
            status: silent ? "idle" : "up-to-date",
            error: null,
            downloadedBytes: 0,
            totalBytes: null,
            dismissedVersion: null,
            lastCheckedAt: checkedAt,
          });
        }
      } catch (err) {
        if (silent) {
          // Offline POS should never show unsolicited network errors during background checks.
          set({
            status: get().availableUpdate ? "available" : "idle",
          });
          return;
        }
        set({
          status: "error",
          error: friendlyUpdateError(err),
        });
      }
    },

    installUpdate: async () => {
      const handle = activeUpdateHandle;
      const currentStatus = get().status;
      if (!handle || currentStatus === "downloading" || currentStatus === "installing") {
        return;
      }

      set({
        status: "downloading",
        downloadedBytes: 0,
        totalBytes: null,
        error: null,
      });

      try {
        await handle.downloadAndInstall(
          (event) => {
            if (event.event === "Started") {
              set({
                totalBytes: event.data.contentLength ?? null,
                downloadedBytes: 0,
              });
            } else if (event.event === "Progress") {
              set((state) => ({
                downloadedBytes: state.downloadedBytes + event.data.chunkLength,
              }));
            } else {
              set({ status: "installing" });
            }
          },
          { restartAfterInstall: true },
        );

        set({ status: "installing" });
        await getUpdaterAdapter().relaunchApp();
      } catch (err) {
        set({
          status: "error",
          error: friendlyUpdateError(err),
        });
      }
    },

    dismissBanner: () => {
      const version = get().availableUpdate?.version ?? null;
      if (version) {
        set({ dismissedVersion: version });
      }
    },

    clearError: () => {
      set((state) => ({
        error: null,
        status: state.availableUpdate ? "available" : "idle",
      }));
    },

    reset: () => {
      releaseActiveHandle();
      set({ ...INITIAL_DATA });
    },
  },
}));

export const useUpdaterSupported = () => useUpdaterStore((state) => state.isSupported);
export const useCurrentAppVersion = () => useUpdaterStore((state) => state.currentVersion);
export const useUpdateStatus = () => useUpdaterStore((state) => state.status);
export const useAvailableUpdate = () => useUpdaterStore((state) => state.availableUpdate);
export const useDownloadedBytes = () => useUpdaterStore((state) => state.downloadedBytes);
export const useTotalBytes = () => useUpdaterStore((state) => state.totalBytes);
export const useUpdateError = () => useUpdaterStore((state) => state.error);
export const useDismissedUpdateVersion = () => useUpdaterStore((state) => state.dismissedVersion);
export const useLastUpdateCheckAt = () => useUpdaterStore((state) => state.lastCheckedAt);
export const useUpdaterActions = () => useUpdaterStore((state) => state.actions);
export const resetUpdaterStore = () => useUpdaterStore.getState().actions.reset();
