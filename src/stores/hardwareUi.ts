import { create } from "zustand";

import type { DrawerStatus, PrintTicketResult } from "@/features/hardware/schemas";

export interface HardwareNotice {
  tone: "success" | "warning";
  message: string;
}

interface HardwareUiState {
  ticketPreview: PrintTicketResult | null;
  notice: HardwareNotice | null;
  supervisorDrawerOpen: boolean;
  actions: {
    showPreview: (result: PrintTicketResult) => void;
    closePreview: () => void;
    showNotice: (notice: HardwareNotice) => void;
    notifyDrawerStatus: (status: DrawerStatus, context?: "payment" | "manual") => void;
    clearNotice: () => void;
    openSupervisorDrawer: () => void;
    closeSupervisorDrawer: () => void;
    reset: () => void;
  };
}

export function formatDrawerStatusNotice(
  status: DrawerStatus,
  context: "payment" | "manual" = "manual",
): HardwareNotice {
  if (status.opened) {
    return {
      tone: "success",
      message: status.simulated
        ? "Cajón de dinero abierto (impresora simulada)."
        : "Cajón de dinero abierto.",
    };
  }
  return {
    tone: "warning",
    message:
      context === "payment"
        ? "Pago registrado, pero no se pudo abrir el cajón. Verifica la impresora."
        : "No se pudo abrir el cajón de dinero. Verifica la impresora.",
  };
}

const useHardwareUiStore = create<HardwareUiState>()((set) => ({
  ticketPreview: null,
  notice: null,
  supervisorDrawerOpen: false,
  actions: {
    showPreview: (ticketPreview) => set({ ticketPreview }),
    closePreview: () => set({ ticketPreview: null }),
    showNotice: (notice) => set({ notice }),
    notifyDrawerStatus: (status, context = "manual") =>
      set({ notice: formatDrawerStatusNotice(status, context) }),
    clearNotice: () => set({ notice: null }),
    openSupervisorDrawer: () => set({ supervisorDrawerOpen: true }),
    closeSupervisorDrawer: () => set({ supervisorDrawerOpen: false }),
    reset: () => set({ ticketPreview: null, notice: null, supervisorDrawerOpen: false }),
  },
}));

export const useTicketPreview = () => useHardwareUiStore((state) => state.ticketPreview);
export const useHardwareNotice = () => useHardwareUiStore((state) => state.notice);
export const useSupervisorDrawerOpen = () =>
  useHardwareUiStore((state) => state.supervisorDrawerOpen);
export const useHardwareUiActions = () => useHardwareUiStore((state) => state.actions);
export const resetHardwareUiStore = () => useHardwareUiStore.getState().actions.reset();
