import { create } from "zustand";

export type AppSection =
  "orders" | "cash" | "inventory" | "customers" | "services" | "reports" | "settings";

export interface OrdersFilterPreset {
  search: string;
  onlyUnpaid: boolean;
}

interface NavigationState {
  activeSection: AppSection;
  ordersPreset: OrdersFilterPreset | null;
  actions: {
    setSection: (section: AppSection) => void;
    openCustomerDebts: (customerQuery: string) => void;
    clearOrdersPreset: () => void;
    reset: () => void;
  };
}

const useNavigationStore = create<NavigationState>()((set) => ({
  activeSection: "orders",
  ordersPreset: null,
  actions: {
    setSection: (activeSection) => set({ activeSection }),
    openCustomerDebts: (customerQuery) =>
      set({
        activeSection: "orders",
        ordersPreset: { search: customerQuery, onlyUnpaid: true },
      }),
    clearOrdersPreset: () => set({ ordersPreset: null }),
    reset: () => set({ activeSection: "orders", ordersPreset: null }),
  },
}));

export const useActiveSection = () => useNavigationStore((state) => state.activeSection);
export const useOrdersPreset = () => useNavigationStore((state) => state.ordersPreset);
export const useNavigationActions = () => useNavigationStore((state) => state.actions);
export const resetNavigationStore = () => useNavigationStore.getState().actions.reset();
