import { Calculator, CheckCircle2, ClipboardCheck, Printer, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";
import { formatCents, formatCentsInput, parseNonNegativePesosToCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useCloseCashRegister } from "../api";
import {
  calculateDenominationsTotalCents,
  CASH_NOTES_MAX,
  type CashClosingDetail,
  closeCashRegisterFormSchema,
  type OpenSessionSummary,
} from "../schemas";
import { DenominationCalculator } from "./DenominationCalculator";

interface CloseCashDialogProps {
  open: boolean;
  session: OpenSessionSummary;
  onClose: () => void;
  onClosed: (detail: CashClosingDetail, printTicket: boolean) => void;
}

export function CloseCashDialog({ open, session, onClose, onClosed }: CloseCashDialogProps) {
  if (!open) return null;
  return <CloseCashDialogContent session={session} onClose={onClose} onClosed={onClosed} />;
}

function CloseCashDialogContent({
  session,
  onClose,
  onClosed,
}: {
  session: OpenSessionSummary;
  onClose: () => void;
  onClosed: (detail: CashClosingDetail, printTicket: boolean) => void;
}) {
  const closeRegister = useCloseCashRegister();
  const [countedInput, setCountedInput] = useState("");
  const [showCalculator, setShowCalculator] = useState(false);
  const [denomCounts, setDenomCounts] = useState<Record<string, number>>({});
  const [notes, setNotes] = useState("");
  const [printAfterClose, setPrintAfterClose] = useState(true);
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const parsedCounted = parseNonNegativePesosToCents(countedInput);
  const liveDifference = parsedCounted !== null ? parsedCounted - session.expectedCents : null;

  const handleDenominationsChange = (next: Record<string, number>) => {
    setDenomCounts(next);
    const total = calculateDenominationsTotalCents(next);
    setCountedInput(formatCentsInput(total));
    setFieldError(null);
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = closeCashRegisterFormSchema.safeParse({ counted: countedInput, notes });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Ingresa el efectivo contado.");
      return;
    }

    setFieldError(null);
    closeRegister.mutate(parsed.data, {
      onSuccess: (detail) => {
        onClosed(detail, printAfterClose);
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
        aria-labelledby="close-cash-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[92svh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ClipboardCheck className="size-4" aria-hidden />
            </span>
            <div>
              <h2 id="close-cash-title" className="text-base font-semibold tracking-tight">
                Corte de caja
              </h2>
              <p className="text-xs text-muted-foreground">
                Cuenta el efectivo físico en el cajón y confirma el cierre del turno.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Cerrar corte de caja"
          >
            <X />
          </Button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
          <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-5">
            {/* Expected cash breakdown */}
            <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/20 p-3.5 text-sm">
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Fondo inicial</span>
                <span className="tabular-nums">{formatCents(session.openingCents)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>+ Ventas en efectivo</span>
                <span className="tabular-nums">{formatCents(session.cashSalesCents)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>+ Entradas de efectivo</span>
                <span className="tabular-nums">{formatCents(session.cashInCents)}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-muted-foreground">
                <span>− Salidas de efectivo</span>
                <span className="tabular-nums">-{formatCents(session.cashOutCents)}</span>
              </div>
              <div className="mt-1 flex items-center justify-between border-t pt-2 font-semibold">
                <span>Efectivo esperado en cajón</span>
                <span className="text-base text-primary tabular-nums">
                  {formatCents(session.expectedCents)}
                </span>
              </div>
              <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 border-t pt-2 text-[11px] text-muted-foreground">
                <span className="tabular-nums">
                  Tarjeta: <strong>{formatCents(session.cardSalesCents)}</strong>
                </span>
                <span className="tabular-nums">
                  Transferencia: <strong>{formatCents(session.transferSalesCents)}</strong>
                </span>
                <span className="tabular-nums">
                  Aperturas cajón: <strong>{session.drawerOpenCount}</strong>
                </span>
              </div>
            </div>

            {/* Counted cash input */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="close-cash-counted">Efectivo contado (MXN)</Label>
                <div className="flex items-center gap-3">
                  {session.expectedCents >= 0 ? (
                    <button
                      type="button"
                      disabled={closeRegister.isPending}
                      onClick={() => {
                        setCountedInput(formatCentsInput(session.expectedCents));
                        setFieldError(null);
                      }}
                      className="text-xs font-medium text-primary hover:underline"
                    >
                      Usar esperado
                    </button>
                  ) : null}
                  <button
                    type="button"
                    onClick={() => setShowCalculator((prev) => !prev)}
                    className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
                  >
                    <Calculator className="size-3.5" aria-hidden />
                    {showCalculator ? "Ocultar denominaciones" : "Contar billetes y monedas"}
                  </button>
                </div>
              </div>

              <Input
                id="close-cash-counted"
                type="text"
                inputMode="decimal"
                autoFocus
                value={countedInput}
                onChange={(event) => {
                  setCountedInput(event.target.value);
                  setFieldError(null);
                }}
                placeholder="0.00"
                disabled={closeRegister.isPending}
                className="h-11 text-lg font-semibold tabular-nums"
              />

              {showCalculator ? (
                <DenominationCalculator
                  counts={denomCounts}
                  onChange={handleDenominationsChange}
                  disabled={closeRegister.isPending}
                />
              ) : null}

              {liveDifference !== null ? (
                <div
                  className={cn(
                    "flex items-center justify-between rounded-lg border px-3 py-2 text-sm font-medium",
                    liveDifference === 0
                      ? "border-emerald-200 bg-emerald-50 text-emerald-900"
                      : liveDifference > 0
                        ? "border-sky-200 bg-sky-50 text-sky-900"
                        : "border-amber-300 bg-amber-50 text-amber-950",
                  )}
                >
                  <span className="flex items-center gap-1.5">
                    {liveDifference === 0 ? (
                      <CheckCircle2 className="size-4 text-emerald-700" aria-hidden />
                    ) : null}
                    {liveDifference === 0
                      ? "Caja cuadrada"
                      : liveDifference > 0
                        ? "Sobrante"
                        : "Faltante"}
                  </span>
                  <span className="tabular-nums">
                    {liveDifference > 0
                      ? `+${formatCents(liveDifference)}`
                      : formatCents(liveDifference)}
                  </span>
                </div>
              ) : null}

              {fieldError ? (
                <p role="alert" className="text-xs text-destructive">
                  {fieldError}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="close-cash-notes">Observaciones (opcional)</Label>
              <Textarea
                id="close-cash-notes"
                rows={2}
                maxLength={CASH_NOTES_MAX}
                value={notes}
                onChange={(event) => setNotes(event.target.value)}
                placeholder="Ej. Todo cuadró correctamente, o detalle de faltante/sobrante"
                disabled={closeRegister.isPending}
              />
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={printAfterClose}
                onChange={(event) => setPrintAfterClose(event.target.checked)}
                disabled={closeRegister.isPending}
                className="size-4 rounded border-border accent-primary"
              />
              <Printer className="size-3.5 text-muted-foreground" aria-hidden />
              Imprimir ticket de corte al cerrar
            </label>

            {closeRegister.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {errorMessage(closeRegister.error)}
              </p>
            ) : null}
          </div>

          <div className="flex shrink-0 items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3.5">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={closeRegister.isPending}
            >
              Cancelar
            </Button>
            <Button type="submit" disabled={closeRegister.isPending}>
              {closeRegister.isPending ? "Cerrando caja…" : "Confirmar corte de caja"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
