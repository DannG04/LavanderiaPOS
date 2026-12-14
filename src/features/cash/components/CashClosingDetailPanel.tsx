import { Printer, X } from "lucide-react";
import { useEffect } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useCashClosingDetail, usePrintCashClosing } from "../api";
import { CASH_MOVEMENT_LABELS, type CashClosingDetail, formatClosingFolio } from "../schemas";

interface CashClosingDetailPanelProps {
  closingId: number;
  onClose: () => void;
}

export function CashClosingDetailPanel({ closingId, onClose }: CashClosingDetailPanelProps) {
  const detailQuery = useCashClosingDetail(closingId);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  return (
    <aside
      aria-label="Detalle de corte de caja"
      className="flex min-h-0 w-[28rem] max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      {detailQuery.isPending ? (
        <div className="flex flex-1 flex-col" aria-busy>
          <div className="flex items-center justify-between border-b px-5 py-4">
            <Skeleton className="h-5 w-32" />
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar detalle">
              <X />
            </Button>
          </div>
          <div className="flex flex-col gap-3 p-5">
            <Skeleton className="h-24 w-full rounded-xl" />
            <Skeleton className="h-32 w-full rounded-xl" />
          </div>
        </div>
      ) : detailQuery.isError ? (
        <div className="flex flex-1 flex-col">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="text-base font-semibold tracking-tight">Detalle de corte</h2>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar detalle">
              <X />
            </Button>
          </div>
          <div className="p-5">
            <p
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {errorMessage(detailQuery.error)}
            </p>
          </div>
        </div>
      ) : (
        <CashClosingDetailContent detail={detailQuery.data} onClose={onClose} />
      )}
    </aside>
  );
}

function CashClosingDetailContent({
  detail,
  onClose,
}: {
  detail: CashClosingDetail;
  onClose: () => void;
}) {
  const printClosing = usePrintCashClosing();
  const totalSalesCents = detail.cashSalesCents + detail.cardSalesCents + detail.transferSalesCents;

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight tabular-nums">
            {formatClosingFolio(detail.id)}
          </h2>
          <DifferenceBadge differenceCents={detail.differenceCents} />
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar detalle">
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 w-full"
          disabled={printClosing.isPending}
          onClick={() => printClosing.mutate({ id: detail.id, reprint: true })}
        >
          <Printer data-icon="inline-start" />
          {printClosing.isPending ? "Imprimiendo…" : "Reimprimir ticket de corte"}
        </Button>

        {printClosing.isError ? (
          <p role="alert" className="text-xs text-destructive">
            {errorMessage(printClosing.error)}
          </p>
        ) : null}

        {/* Shift metadata */}
        <section className="flex flex-col gap-1 rounded-xl border bg-muted/20 p-3.5 text-xs text-muted-foreground">
          <div className="flex justify-between gap-2">
            <span>Apertura</span>
            <span className="font-medium text-foreground tabular-nums">
              {formatLocalDateTime(detail.periodStartAt)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Cierre</span>
            <span className="font-medium text-foreground tabular-nums">
              {formatLocalDateTime(detail.closedAt)}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Abrió / Cerró</span>
            <span className="font-medium text-foreground">
              {detail.openedByName} / {detail.closedByName}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Aperturas manuales de cajón</span>
            <span className="font-medium text-foreground tabular-nums">
              {detail.drawerOpenCount}
            </span>
          </div>
        </section>

        {/* Cash reconciliation */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Arqueo de efectivo</h3>
          <div className="flex flex-col gap-1.5 rounded-xl border bg-background p-3.5 text-sm">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Fondo inicial</span>
              <span className="tabular-nums">{formatCents(detail.openingCents)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>+ Ventas en efectivo</span>
              <span className="tabular-nums">{formatCents(detail.cashSalesCents)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>+ Entradas</span>
              <span className="tabular-nums">{formatCents(detail.cashInCents)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>− Salidas</span>
              <span className="tabular-nums">-{formatCents(detail.cashOutCents)}</span>
            </div>
            <div className="flex justify-between border-t pt-2 font-medium">
              <span>Efectivo esperado</span>
              <span className="tabular-nums">{formatCents(detail.expectedCents)}</span>
            </div>
            <div className="flex justify-between font-medium">
              <span>Efectivo contado</span>
              <span className="tabular-nums">{formatCents(detail.countedCents)}</span>
            </div>
            <div className="flex justify-between border-t pt-2 font-semibold">
              <span>Diferencia</span>
              <span
                className={cn(
                  "tabular-nums",
                  detail.differenceCents === 0
                    ? "text-emerald-700"
                    : detail.differenceCents > 0
                      ? "text-sky-700"
                      : "text-amber-700",
                )}
              >
                {detail.differenceCents > 0
                  ? `+${formatCents(detail.differenceCents)}`
                  : formatCents(detail.differenceCents)}
              </span>
            </div>
          </div>
        </section>

        {/* Sales by method */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Ventas del turno</h3>
          <div className="flex flex-col gap-1.5 rounded-xl border bg-background p-3.5 text-sm">
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Efectivo</span>
              <span className="tabular-nums">{formatCents(detail.cashSalesCents)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Tarjeta</span>
              <span className="tabular-nums">{formatCents(detail.cardSalesCents)}</span>
            </div>
            <div className="flex justify-between text-xs text-muted-foreground">
              <span>Transferencia</span>
              <span className="tabular-nums">{formatCents(detail.transferSalesCents)}</span>
            </div>
            <div className="flex justify-between border-t pt-2 font-semibold">
              <span>Total cobrado</span>
              <span className="tabular-nums">{formatCents(totalSalesCents)}</span>
            </div>
          </div>
        </section>

        {detail.notes ? (
          <section className="flex flex-col gap-1.5">
            <h3 className="text-xs font-medium text-muted-foreground">Observaciones</h3>
            <p className="rounded-xl border bg-muted/20 p-3 text-xs text-foreground">
              {detail.notes}
            </p>
          </section>
        ) : null}

        {/* Movements log */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">
            Bitácora de movimientos ({detail.movements.length})
          </h3>
          <ul className="divide-y rounded-xl border bg-background">
            {detail.movements.map((mv) => (
              <li key={mv.id} className="flex items-start justify-between gap-2 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="text-xs font-medium text-foreground">
                    {CASH_MOVEMENT_LABELS[mv.movementType]}
                  </p>
                  {mv.reason ? <p className="text-xs text-muted-foreground">{mv.reason}</p> : null}
                  <p className="text-[11px] text-muted-foreground">
                    {formatLocalDateTime(mv.createdAt)} · {mv.createdByName}
                    {mv.authorizedByName ? ` · Autorizó: ${mv.authorizedByName}` : ""}
                  </p>
                </div>
                {mv.movementType !== "drawer_open" ? (
                  <span
                    className={cn(
                      "shrink-0 text-xs font-medium tabular-nums",
                      mv.movementType === "out"
                        ? "text-amber-700"
                        : mv.movementType === "in"
                          ? "text-emerald-700"
                          : "text-foreground",
                    )}
                  >
                    {mv.movementType === "out" ? "-" : mv.movementType === "in" ? "+" : ""}
                    {formatCents(mv.amountCents)}
                  </span>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      </div>
    </>
  );
}

export function DifferenceBadge({ differenceCents }: { differenceCents: number }) {
  if (differenceCents === 0) {
    return (
      <Badge
        variant="outline"
        className="border-emerald-200 bg-emerald-50 text-[11px] text-emerald-800"
      >
        Cuadra
      </Badge>
    );
  }
  if (differenceCents > 0) {
    return (
      <Badge variant="outline" className="border-sky-200 bg-sky-50 text-[11px] text-sky-800">
        Sobrante +{formatCents(differenceCents)}
      </Badge>
    );
  }
  return (
    <Badge variant="outline" className="border-amber-300 bg-amber-50 text-[11px] text-amber-900">
      Faltante {formatCents(differenceCents)}
    </Badge>
  );
}
