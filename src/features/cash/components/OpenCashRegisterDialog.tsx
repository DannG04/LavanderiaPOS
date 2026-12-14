import { Wallet, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { formatCentsInput } from "@/lib/money";
import { useCashUiActions, useOpenCashPromptOpen, useOpenCashPromptReason } from "@/stores/cashUi";

import { useOpenCashRegister } from "../api";
import { CASH_REASON_MAX, openCashRegisterFormSchema } from "../schemas";

const QUICK_OPENING_CENTS = [0, 20_000, 50_000, 100_000] as const;

/**
 * Global modal that prompts for the initial cash float whenever the operator
 * opens the register or attempts to record a payment while the register is closed.
 */
export function OpenCashRegisterDialog() {
  const open = useOpenCashPromptOpen();
  const reason = useOpenCashPromptReason();
  const { closeOpenPrompt, completeOpenPrompt } = useCashUiActions();

  if (!open) return null;

  return (
    <OpenCashRegisterDialogContent
      reason={reason}
      onClose={closeOpenPrompt}
      onOpened={completeOpenPrompt}
    />
  );
}

function OpenCashRegisterDialogContent({
  reason,
  onClose,
  onOpened,
}: {
  reason: string | null;
  onClose: () => void;
  onOpened: () => void;
}) {
  const openRegister = useOpenCashRegister();
  const [amount, setAmount] = useState("500.00");
  const [notes, setNotes] = useState("");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = openCashRegisterFormSchema.safeParse({ amount, notes });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Monto inicial inválido.");
      return;
    }

    setFieldError(null);
    openRegister.mutate(parsed.data, {
      onSuccess: () => {
        onOpened();
      },
    });
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="open-cash-register-title"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Wallet className="size-4" aria-hidden />
            </span>
            <div>
              <h2 id="open-cash-register-title" className="text-base font-semibold tracking-tight">
                Abrir caja
              </h2>
              <p className="text-xs text-muted-foreground">
                Captura el fondo inicial en efectivo para comenzar el turno.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Cerrar apertura de caja"
          >
            <X />
          </Button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 p-5">
          {reason ? (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-950">
              {reason}
            </p>
          ) : null}

          <div className="flex flex-col gap-2">
            <Label htmlFor="opening-cash-amount">Fondo inicial (MXN)</Label>
            <Input
              id="opening-cash-amount"
              type="text"
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setFieldError(null);
                if (openRegister.isError) openRegister.reset();
              }}
              placeholder="0.00"
              disabled={openRegister.isPending}
              className="h-10 text-base font-medium tabular-nums"
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_OPENING_CENTS.map((cents) => (
                <button
                  key={cents}
                  type="button"
                  disabled={openRegister.isPending}
                  onClick={() => {
                    setAmount(formatCentsInput(cents));
                    setFieldError(null);
                  }}
                  className="rounded-md border border-border bg-muted/40 px-2.5 py-1 text-xs font-medium text-foreground transition-colors hover:bg-muted"
                >
                  ${cents / 100}
                </button>
              ))}
            </div>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="opening-cash-notes">Nota (opcional)</Label>
            <Input
              id="opening-cash-notes"
              type="text"
              maxLength={CASH_REASON_MAX}
              value={notes}
              onChange={(event) => setNotes(event.target.value)}
              placeholder="Ej. Fondo turno matutino"
              disabled={openRegister.isPending}
            />
          </div>

          {fieldError ? (
            <p role="alert" className="text-xs text-destructive">
              {fieldError}
            </p>
          ) : null}

          {openRegister.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(openRegister.error)}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={openRegister.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={openRegister.isPending}>
              {openRegister.isPending ? "Abriendo…" : "Abrir caja"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
