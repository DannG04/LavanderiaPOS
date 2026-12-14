import { create } from "zustand";

export type AppSection =
  "orders" | "cash" | "inventory" | "customers" | "services" | "reports" | "settings";

interface NavigationState {
  activeSection: AppSection;
  actions: {
    setSection: (section: AppSection) => void;
    reset: () => void;
  };
}

const useNavigationStore = create<NavigationState>()((set) => ({
  activeSection: "orders",
  actions: {
    setSection: (activeSection) => set({ activeSection }),
    reset: () => set({ activeSection: "orders" }),
  },
}));

export const useActiveSection = () => useNavigationStore((state) => state.activeSection);
export const useNavigationActions = () => useNavigationStore((state) => state.actions);
export const resetNavigationStore = () => useNavigationStore.getState().actions.reset();
