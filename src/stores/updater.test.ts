import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  formatBytes,
  friendlyUpdateError,
  resetUpdaterAdapter,
  setUpdaterAdapter,
  type UpdateHandle,
  type UpdaterAdapter,
} from "@/features/updates/service";
import { resetUpdaterStore } from "@/stores/updater";

import {
  useAvailableUpdate,
  useCurrentAppVersion,
  useDismissedUpdateVersion,
  useDownloadedBytes,
  useTotalBytes,
  useUpdateError,
  useUpdaterActions,
  useUpdateStatus,
} from "./updater";

function createFakeAdapter(overrides: Partial<UpdaterAdapter> = {}): UpdaterAdapter {
  return {
    isAvailable: () => true,
    getAppVersion: vi.fn().mockResolvedValue("0.1.0"),
    checkUpdate: vi.fn().mockResolvedValue(null),
    relaunchApp: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

function createFakeHandle(overrides: Partial<UpdateHandle> = {}): UpdateHandle {
  return {
    version: "0.2.0",
    currentVersion: "0.1.0",
    date: "2026-12-15T12:00:00Z",
    body: "Mejoras en cortes de caja.",
    downloadAndInstall: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("updater store", () => {
  beforeEach(() => {
    resetUpdaterStore();
    resetUpdaterAdapter();
  });

  afterEach(() => {
    cleanup();
    resetUpdaterStore();
    resetUpdaterAdapter();
  });

  it("loads the current app version when Tauri runtime is available", async () => {
    setUpdaterAdapter(createFakeAdapter({ getAppVersion: vi.fn().mockResolvedValue("0.1.5") }));
    const { result } = renderHook(() => ({
      version: useCurrentAppVersion(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.initVersion();
    });

    expect(result.current.version).toBe("0.1.5");
  });

  it("stays silent on network failure during background checks", async () => {
    setUpdaterAdapter(
      createFakeAdapter({
        checkUpdate: vi.fn().mockRejectedValue(new Error("error sending request: dns error")),
      }),
    );

    const { result } = renderHook(() => ({
      status: useUpdateStatus(),
      error: useUpdateError(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: true });
    });

    expect(result.current.status).toBe("idle");
    expect(result.current.error).toBeNull();
  });

  it("reports a friendly Spanish error on manual check failure", async () => {
    setUpdaterAdapter(
      createFakeAdapter({
        checkUpdate: vi.fn().mockRejectedValue(new Error("network connection timed out")),
      }),
    );

    const { result } = renderHook(() => ({
      status: useUpdateStatus(),
      error: useUpdateError(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toContain("Verifica tu conexión a internet");
  });

  it("marks status up-to-date when manual check finds no release", async () => {
    setUpdaterAdapter(createFakeAdapter({ checkUpdate: vi.fn().mockResolvedValue(null) }));

    const { result } = renderHook(() => ({
      status: useUpdateStatus(),
      available: useAvailableUpdate(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });

    expect(result.current.status).toBe("up-to-date");
    expect(result.current.available).toBeNull();
  });

  it("tracks download progress and relaunches after install", async () => {
    const relaunchApp = vi.fn().mockResolvedValue(undefined);
    const handle = createFakeHandle({
      downloadAndInstall: vi
        .fn<UpdateHandle["downloadAndInstall"]>()
        .mockImplementation(async (onEvent) => {
          onEvent?.({ event: "Started", data: { contentLength: 1000 } });
          onEvent?.({ event: "Progress", data: { chunkLength: 400 } });
          onEvent?.({ event: "Progress", data: { chunkLength: 600 } });
          onEvent?.({ event: "Finished" });
          await Promise.resolve();
        }),
    });

    setUpdaterAdapter(
      createFakeAdapter({
        checkUpdate: vi.fn().mockResolvedValue(handle),
        relaunchApp,
      }),
    );

    const { result } = renderHook(() => ({
      status: useUpdateStatus(),
      available: useAvailableUpdate(),
      downloaded: useDownloadedBytes(),
      total: useTotalBytes(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });

    expect(result.current.status).toBe("available");
    expect(result.current.available?.version).toBe("0.2.0");

    await act(async () => {
      await result.current.actions.installUpdate();
    });

    expect(result.current.downloaded).toBe(1000);
    expect(result.current.total).toBe(1000);
    expect(result.current.status).toBe("installing");
    expect(relaunchApp).toHaveBeenCalledTimes(1);
  });

  it("surfaces signature verification errors and preserves update metadata for retry", async () => {
    const handle = createFakeHandle({
      downloadAndInstall: vi
        .fn()
        .mockRejectedValue(new Error("Signature verification failed for artifact")),
    });

    setUpdaterAdapter(createFakeAdapter({ checkUpdate: vi.fn().mockResolvedValue(handle) }));

    const { result } = renderHook(() => ({
      status: useUpdateStatus(),
      available: useAvailableUpdate(),
      error: useUpdateError(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });

    await act(async () => {
      await result.current.actions.installUpdate();
    });

    expect(result.current.status).toBe("error");
    expect(result.current.error).toContain("firma de la actualización no es válida");
    expect(result.current.available?.version).toBe("0.2.0");
  });

  it("dismisses banner only for the current available version and releases prior handles", async () => {
    const firstHandle = createFakeHandle({ version: "0.2.0" });
    const secondHandle = createFakeHandle({ version: "0.3.0" });
    const checkUpdate = vi
      .fn()
      .mockResolvedValueOnce(firstHandle)
      .mockResolvedValueOnce(secondHandle);

    setUpdaterAdapter(createFakeAdapter({ checkUpdate }));

    const { result } = renderHook(() => ({
      dismissed: useDismissedUpdateVersion(),
      available: useAvailableUpdate(),
      actions: useUpdaterActions(),
    }));

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });
    act(() => {
      result.current.actions.dismissBanner();
    });
    expect(result.current.dismissed).toBe("0.2.0");

    await act(async () => {
      await result.current.actions.checkForUpdates({ silent: false });
    });

    expect(firstHandle.close).toHaveBeenCalledTimes(1);
    expect(result.current.available?.version).toBe("0.3.0");
    expect(result.current.dismissed).toBeNull();
  });
});

describe("update helpers", () => {
  it("formats byte sizes cleanly", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(2048)).toBe("2 KB");
    expect(formatBytes(5 * 1024 * 1024)).toBe("5.0 MB");
  });

  it("maps signature and 404 errors to Spanish guidance", () => {
    expect(friendlyUpdateError(new Error("invalid pubkey"))).toContain("firma");
    expect(friendlyUpdateError(new Error("HTTP 404 Not Found"))).toContain("No se encontró");
  });
});
