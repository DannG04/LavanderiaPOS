import { create } from "zustand";

export interface OpenCashRegisterRequest {
  reason?: string;
  onOpened?: () => void;
}

interface CashUiState {
  openPromptOpen: boolean;
  promptReason: string | null;
  onOpenedCallback: (() => void) | null;
  actions: {
    requestOpenCashRegister: (request?: OpenCashRegisterRequest) => void;
    closeOpenPrompt: () => void;
    completeOpenPrompt: () => void;
    reset: () => void;
  };
}

const useCashUiStore = create<CashUiState>()((set, get) => ({
  openPromptOpen: false,
  promptReason: null,
  onOpenedCallback: null,
  actions: {
    requestOpenCashRegister: (request) =>
      set({
        openPromptOpen: true,
        promptReason: request?.reason ?? null,
        onOpenedCallback: request?.onOpened ?? null,
      }),
    closeOpenPrompt: () =>
      set({
        openPromptOpen: false,
        promptReason: null,
        onOpenedCallback: null,
      }),
    completeOpenPrompt: () => {
      const callback = get().onOpenedCallback;
      set({
        openPromptOpen: false,
        promptReason: null,
        onOpenedCallback: null,
      });
      callback?.();
    },
    reset: () =>
      set({
        openPromptOpen: false,
        promptReason: null,
        onOpenedCallback: null,
      }),
  },
}));

export const useOpenCashPromptOpen = () => useCashUiStore((state) => state.openPromptOpen);
export const useOpenCashPromptReason = () => useCashUiStore((state) => state.promptReason);
export const useCashUiActions = () => useCashUiStore((state) => state.actions);
export const resetCashUiStore = () => useCashUiStore.getState().actions.reset();
