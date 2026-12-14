import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  resetUpdaterAdapter,
  setUpdaterAdapter,
  type UpdateHandle,
} from "@/features/updates/service";
import { resetUpdaterStore } from "@/stores/updater";

import { UpdateBanner } from "./UpdateBanner";
import { UpdateSettingsCard } from "./UpdateSettingsCard";

function makeHandle(overrides: Partial<UpdateHandle> = {}): UpdateHandle {
  return {
    version: "0.2.0",
    currentVersion: "0.1.0",
    date: "2026-12-15T18:00:00Z",
    body: "Corrección en impresión de tickets y mejoras en caja.",
    downloadAndInstall: vi.fn().mockResolvedValue(undefined),
    close: vi.fn().mockResolvedValue(undefined),
    ...overrides,
  };
}

describe("Update UI components", () => {
  beforeEach(() => {
    resetUpdaterStore();
    resetUpdaterAdapter();
  });

  afterEach(() => {
    cleanup();
    resetUpdaterStore();
    resetUpdaterAdapter();
  });

  it("checks for updates from settings, shows release notes, and installs", async () => {
    const user = userEvent.setup();
    const handle = makeHandle();
    const relaunchApp = vi.fn().mockResolvedValue(undefined);

    setUpdaterAdapter({
      isAvailable: () => true,
      getAppVersion: vi.fn().mockResolvedValue("0.1.0"),
      checkUpdate: vi.fn().mockResolvedValue(handle),
      relaunchApp,
    });

    render(<UpdateSettingsCard />);

    await user.click(screen.getByRole("button", { name: /buscar actualizaciones/i }));

    expect(await screen.findByText(/Versión v0\.2\.0 lista para instalar/i)).toBeInTheDocument();
    expect(
      screen.getByText(/Corrección en impresión de tickets y mejoras en caja\./i),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /descargar e instalar v0\.2\.0/i }));

    expect(handle.downloadAndInstall).toHaveBeenCalledTimes(1);
    expect(relaunchApp).toHaveBeenCalledTimes(1);
  });

  it("shows and dismisses the workspace update banner", async () => {
    const user = userEvent.setup();
    const handle = makeHandle();

    setUpdaterAdapter({
      isAvailable: () => true,
      getAppVersion: vi.fn().mockResolvedValue("0.1.0"),
      checkUpdate: vi.fn().mockResolvedValue(handle),
      relaunchApp: vi.fn().mockResolvedValue(undefined),
    });

    render(
      <>
        <UpdateBanner />
        <UpdateSettingsCard />
      </>,
    );

    await user.click(screen.getByRole("button", { name: /buscar actualizaciones/i }));

    expect(await screen.findByText(/Nueva versión v0\.2\.0 disponible/i)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /posponer aviso/i }));

    expect(screen.queryByText(/Nueva versión v0\.2\.0 disponible/i)).not.toBeInTheDocument();
    // Still accessible from Settings card after dismissing the banner
    expect(screen.getByText(/Versión v0\.2\.0 lista para instalar/i)).toBeInTheDocument();
  });
});
