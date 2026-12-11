import { create } from "zustand";

export type AppSection = "customers" | "services";

interface NavigationState {
  activeSection: AppSection;
  actions: {
    setSection: (section: AppSection) => void;
    reset: () => void;
  };
}

const useNavigationStore = create<NavigationState>()((set) => ({
  activeSection: "customers",
  actions: {
    setSection: (activeSection) => set({ activeSection }),
    reset: () => set({ activeSection: "customers" }),
  },
}));

export const useActiveSection = () => useNavigationStore((state) => state.activeSection);
export const useNavigationActions = () => useNavigationStore((state) => state.actions);
