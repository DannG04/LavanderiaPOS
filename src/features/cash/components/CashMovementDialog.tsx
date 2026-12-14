import { ArrowDownLeft, ArrowUpRight, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { useRecordCashMovement } from "../api";
import { CASH_REASON_MAX, cashMovementFormSchema, type ManualMovementKind } from "../schemas";

const QUICK_REASONS: Record<ManualMovementKind, readonly string[]> = {
  in: ["Cambio / sencillo", "Reposición de fondo"],
  out: ["Compra de insumos", "Retiro a caja fuerte", "Pago a proveedor"],
};

interface CashMovementDialogProps {
  open: boolean;
  initialKind?: ManualMovementKind;
  onClose: () => void;
}

export function CashMovementDialog({
  open,
  initialKind = "out",
  onClose,
}: CashMovementDialogProps) {
  if (!open) return null;
  return <CashMovementDialogContent initialKind={initialKind} onClose={onClose} />;
}

function CashMovementDialogContent({
  initialKind,
  onClose,
}: {
  initialKind: ManualMovementKind;
  onClose: () => void;
}) {
  const recordMovement = useRecordCashMovement();
  const [kind, setKind] = useState<ManualMovementKind>(initialKind);
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<{ amount?: string; reason?: string }>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = cashMovementFormSchema.safeParse({ kind, amount, reason });
    if (!parsed.success) {
      const next: { amount?: string; reason?: string } = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (key === "amount") next.amount ??= issue.message;
        if (key === "reason") next.reason ??= issue.message;
      }
      setErrors(next);
      return;
    }

    setErrors({});
    recordMovement.mutate(parsed.data, {
      onSuccess: () => onClose(),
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
        aria-labelledby="cash-movement-title"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <h2 id="cash-movement-title" className="text-base font-semibold tracking-tight">
            Registrar movimiento de efectivo
          </h2>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Cerrar movimiento"
          >
            <X />
          </Button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 p-5">
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => setKind("in")}
              disabled={recordMovement.isPending}
              className={cn(
                "flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                kind === "in"
                  ? "border-emerald-500 bg-emerald-50 text-emerald-900"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowDownLeft className="size-4" aria-hidden />
              Entrada
            </button>
            <button
              type="button"
              onClick={() => setKind("out")}
              disabled={recordMovement.isPending}
              className={cn(
                "flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                kind === "out"
                  ? "border-amber-500 bg-amber-50 text-amber-900"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
              )}
            >
              <ArrowUpRight className="size-4" aria-hidden />
              Salida
            </button>
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cash-movement-amount">Monto (MXN)</Label>
            <Input
              id="cash-movement-amount"
              type="text"
              inputMode="decimal"
              autoFocus
              value={amount}
              onChange={(event) => {
                setAmount(event.target.value);
                setErrors((prev) => ({ ...prev, amount: undefined }));
              }}
              placeholder="0.00"
              disabled={recordMovement.isPending}
              className="h-10 text-base font-medium tabular-nums"
            />
            {errors.amount ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.amount}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="cash-movement-reason">Motivo</Label>
            <Input
              id="cash-movement-reason"
              type="text"
              maxLength={CASH_REASON_MAX}
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setErrors((prev) => ({ ...prev, reason: undefined }));
              }}
              placeholder={
                kind === "in" ? "Ej. Cambio para caja" : "Ej. Compra de detergente o retiro"
              }
              disabled={recordMovement.isPending}
            />
            <div className="flex flex-wrap gap-1.5">
              {QUICK_REASONS[kind].map((preset) => (
                <button
                  key={preset}
                  type="button"
                  disabled={recordMovement.isPending}
                  onClick={() => {
                    setReason(preset);
                    setErrors((prev) => ({ ...prev, reason: undefined }));
                  }}
                  className="rounded-md border border-border bg-muted/40 px-2 py-0.5 text-xs text-muted-foreground transition-colors hover:bg-muted hover:text-foreground"
                >
                  {preset}
                </button>
              ))}
            </div>
            {errors.reason ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.reason}
              </p>
            ) : null}
          </div>

          {recordMovement.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(recordMovement.error)}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 border-t pt-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={recordMovement.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={recordMovement.isPending}>
              {recordMovement.isPending
                ? "Guardando…"
                : kind === "in"
                  ? "Registrar entrada"
                  : "Registrar salida"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
