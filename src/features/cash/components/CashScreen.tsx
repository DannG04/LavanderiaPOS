import {
  ArrowDownLeft,
  ArrowUpRight,
  CheckCircle2,
  ClipboardCheck,
  Clock,
  CreditCard,
  DoorOpen,
  History,
  Lock,
  Printer,
  Wallet,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useCashUiActions } from "@/stores/cashUi";

import { useCashClosings, useCashRegisterState, usePrintCashClosing } from "../api";
import {
  CASH_MOVEMENT_LABELS,
  type CashClosing,
  type CashClosingDetail,
  type CashMovementType,
  formatClosingFolio,
  type ManualMovementKind,
  type OpenSessionSummary,
} from "../schemas";
import { CashClosingDetailPanel, DifferenceBadge } from "./CashClosingDetailPanel";
import { CashMovementDialog } from "./CashMovementDialog";
import { CloseCashDialog } from "./CloseCashDialog";

type CashTab = "current" | "history";

export function CashScreen({ canViewHistory }: { canViewHistory: boolean }) {
  const stateQuery = useCashRegisterState();
  const printClosing = usePrintCashClosing();
  const { requestOpenCashRegister } = useCashUiActions();

  const [activeTab, setActiveTab] = useState<CashTab>("current");
  const [movementDialogKind, setMovementDialogKind] = useState<ManualMovementKind | null>(null);
  const [closeDialogOpen, setCloseDialogOpen] = useState(false);
  const [selectedClosingId, setSelectedClosingId] = useState<number | null>(null);
  const [justClosed, setJustClosed] = useState<CashClosingDetail | null>(null);

  const effectiveTab: CashTab = canViewHistory ? activeTab : "current";
  const closingsQuery = useCashClosings(canViewHistory && effectiveTab === "history");

  const state = stateQuery.data;
  const session = state?.session ?? null;

  const handleClosed = (detail: CashClosingDetail, shouldPrint: boolean) => {
    setCloseDialogOpen(false);
    setJustClosed(detail);
    setSelectedClosingId(detail.id);
    if (shouldPrint) {
      printClosing.mutate({ id: detail.id, reprint: false });
    }
  };

  return (
    <section className="flex min-w-0 flex-1 overflow-hidden">
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b bg-background px-6 py-4">
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">Caja</h1>
            {state ? (
              state.isOpen ? (
                <Badge
                  variant="outline"
                  className="border-emerald-200 bg-emerald-50 text-emerald-800"
                >
                  Abierta
                </Badge>
              ) : (
                <Badge variant="outline" className="border-amber-300 bg-amber-50 text-amber-900">
                  Cerrada
                </Badge>
              )
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {state?.isOpen ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMovementDialogKind("in")}
                >
                  <ArrowDownLeft data-icon="inline-start" />
                  Entrada
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMovementDialogKind("out")}
                >
                  <ArrowUpRight data-icon="inline-start" />
                  Salida
                </Button>
                <Button type="button" size="sm" onClick={() => setCloseDialogOpen(true)}>
                  <ClipboardCheck data-icon="inline-start" />
                  Hacer corte de caja
                </Button>
              </>
            ) : state ? (
              <Button type="button" size="sm" onClick={() => requestOpenCashRegister()}>
                <Wallet data-icon="inline-start" />
                Abrir caja
              </Button>
            ) : null}
          </div>
        </header>

        {canViewHistory ? (
          <div className="flex shrink-0 items-center gap-1 border-b bg-background px-6">
            <button
              type="button"
              onClick={() => setActiveTab("current")}
              className={cn(
                "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                effectiveTab === "current"
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <Wallet className="size-4" aria-hidden />
              Turno actual
            </button>
            <button
              type="button"
              onClick={() => setActiveTab("history")}
              className={cn(
                "flex items-center gap-1.5 border-b-2 px-3 py-2.5 text-sm font-medium transition-colors",
                effectiveTab === "history"
                  ? "border-primary text-primary"
                  : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              <History className="size-4" aria-hidden />
              Historial de cortes
            </button>
          </div>
        ) : null}

        <div className="min-h-0 flex-1 overflow-y-auto p-6">
          {effectiveTab === "current" ? (
            stateQuery.isPending ? (
              <CashScreenSkeleton />
            ) : stateQuery.isError ? (
              <p
                role="alert"
                className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
              >
                {errorMessage(stateQuery.error)}
              </p>
            ) : state?.isOpen && session ? (
              <OpenShiftView session={session} />
            ) : (
              <ClosedShiftView
                lastClosing={canViewHistory ? (state?.lastClosing ?? null) : null}
                justClosed={justClosed}
                onOpenRegister={() => requestOpenCashRegister()}
                onViewClosing={(id) => setSelectedClosingId(id)}
                onPrintClosing={(id, reprint) => printClosing.mutate({ id, reprint })}
                printing={printClosing.isPending}
              />
            )
          ) : (
            <ClosingHistoryView
              closings={closingsQuery.data}
              isPending={closingsQuery.isPending}
              isError={closingsQuery.isError}
              error={closingsQuery.error}
              selectedId={selectedClosingId}
              onSelect={(id) => setSelectedClosingId(id)}
            />
          )}
        </div>
      </div>

      {selectedClosingId !== null ? (
        <CashClosingDetailPanel
          closingId={selectedClosingId}
          onClose={() => setSelectedClosingId(null)}
        />
      ) : null}

      <CashMovementDialog
        open={movementDialogKind !== null}
        initialKind={movementDialogKind ?? "out"}
        onClose={() => setMovementDialogKind(null)}
      />

      {session ? (
        <CloseCashDialog
          open={closeDialogOpen}
          session={session}
          onClose={() => setCloseDialogOpen(false)}
          onClosed={handleClosed}
        />
      ) : null}
    </section>
  );
}

function ClosedShiftView({
  lastClosing,
  justClosed,
  onOpenRegister,
  onViewClosing,
  onPrintClosing,
  printing,
}: {
  lastClosing: CashClosing | null;
  justClosed: CashClosingDetail | null;
  onOpenRegister: () => void;
  onViewClosing: (id: number) => void;
  onPrintClosing: (id: number, reprint: boolean) => void;
  printing: boolean;
}) {
  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-5">
      {justClosed ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-200 bg-emerald-50/70 p-4">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden />
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <p className="text-sm font-semibold text-emerald-950">
                  Corte {formatClosingFolio(justClosed.id)} registrado
                </p>
                <DifferenceBadge differenceCents={justClosed.differenceCents} />
              </div>
              <p className="mt-0.5 text-xs text-emerald-900/80 tabular-nums">
                Esperado {formatCents(justClosed.expectedCents)} · Contado{" "}
                {formatCents(justClosed.countedCents)}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => onViewClosing(justClosed.id)}
            >
              Ver detalle
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              disabled={printing}
              onClick={() => onPrintClosing(justClosed.id, true)}
            >
              <Printer data-icon="inline-start" />
              Reimprimir
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-col items-center gap-4 rounded-2xl border border-dashed bg-card px-6 py-10 text-center">
        <span className="flex size-12 items-center justify-center rounded-2xl bg-amber-100 text-amber-800">
          <Lock className="size-6" aria-hidden />
        </span>
        <div className="max-w-md space-y-1">
          <h2 className="text-lg font-semibold tracking-tight">La caja está cerrada</h2>
          <p className="text-sm text-muted-foreground">
            Ingresa el fondo inicial en efectivo para abrir el turno y poder registrar pagos,
            entradas o salidas de caja.
          </p>
        </div>
        <Button type="button" size="lg" onClick={onOpenRegister}>
          <Wallet data-icon="inline-start" />
          Abrir caja con fondo inicial
        </Button>
      </div>

      {lastClosing && lastClosing.id !== justClosed?.id ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border bg-card p-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="text-xs font-medium text-muted-foreground">Último corte</span>
              <span className="text-sm font-semibold tabular-nums">
                {formatClosingFolio(lastClosing.id)}
              </span>
              <DifferenceBadge differenceCents={lastClosing.differenceCents} />
            </div>
            <p className="text-xs text-muted-foreground">
              Cerrado el {formatLocalDateTime(lastClosing.closedAt)} por {lastClosing.closedByName}{" "}
              · Contado{" "}
              <strong className="text-foreground tabular-nums">
                {formatCents(lastClosing.countedCents)}
              </strong>
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => onViewClosing(lastClosing.id)}
          >
            Ver detalle
          </Button>
        </div>
      ) : null}
    </div>
  );
}

function OpenShiftView({ session }: { session: OpenSessionSummary }) {
  const totalSalesCents =
    session.cashSalesCents + session.cardSalesCents + session.transferSalesCents;

  return (
    <div className="flex flex-col gap-6">
      {/* KPI grid */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <div className="flex flex-col gap-1 rounded-2xl border border-primary/25 bg-primary/5 p-4">
          <span className="text-xs font-medium text-primary">Efectivo esperado en cajón</span>
          <span className="text-2xl font-semibold tracking-tight text-foreground tabular-nums">
            {formatCents(session.expectedCents)}
          </span>
          <span className="text-[11px] text-muted-foreground">
            Fondo + efectivo + entradas − salidas
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">Fondo inicial</span>
          <span className="text-2xl font-semibold tracking-tight tabular-nums">
            {formatCents(session.openingCents)}
          </span>
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground">
            <Clock className="size-3" aria-hidden />
            {formatLocalDateTime(session.openedAt)} · {session.openedByName}
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">Ventas en efectivo</span>
          <span className="text-2xl font-semibold tracking-tight tabular-nums">
            {formatCents(session.cashSalesCents)}
          </span>
          <span className="text-[11px] text-muted-foreground tabular-nums">
            {session.paymentCount} {session.paymentCount === 1 ? "pago" : "pagos"} en total (todos
            los métodos)
          </span>
        </div>

        <div className="flex flex-col gap-1 rounded-2xl border bg-card p-4">
          <span className="text-xs font-medium text-muted-foreground">Entradas / Salidas</span>
          <div className="flex items-baseline gap-2.5 tabular-nums">
            <span className="text-lg font-semibold text-emerald-700">
              +{formatCents(session.cashInCents)}
            </span>
            <span className="text-lg font-semibold text-amber-700">
              -{formatCents(session.cashOutCents)}
            </span>
          </div>
          <span className="flex items-center gap-1 text-[11px] text-muted-foreground tabular-nums">
            <DoorOpen className="size-3" aria-hidden />
            {session.drawerOpenCount}{" "}
            {session.drawerOpenCount === 1 ? "apertura manual" : "aperturas manuales"} de cajón
          </span>
        </div>
      </div>

      {/* Non-cash payment methods strip */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 px-4 py-3 text-sm">
        <div className="flex items-center gap-2 text-xs font-medium text-muted-foreground">
          <CreditCard className="size-4 text-primary" aria-hidden />
          Otros métodos cobrados en el turno (no entran al cajón):
        </div>
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs tabular-nums">
          <span>
            Tarjeta:{" "}
            <strong className="text-foreground">{formatCents(session.cardSalesCents)}</strong>
          </span>
          <span>
            Transferencia:{" "}
            <strong className="text-foreground">{formatCents(session.transferSalesCents)}</strong>
          </span>
          <span className="border-l pl-4">
            Total ventas turno:{" "}
            <strong className="text-foreground">{formatCents(totalSalesCents)}</strong>
          </span>
        </div>
      </div>

      {/* Movements table */}
      <div className="flex flex-col gap-2.5">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold tracking-tight">
            Movimientos del turno ({session.movements.length})
          </h2>
        </div>

        <div className="overflow-hidden rounded-xl border bg-card">
          <table className="w-full text-left text-sm">
            <thead className="border-b bg-muted/30 text-xs text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-medium">Hora</th>
                <th className="px-4 py-2.5 font-medium">Tipo</th>
                <th className="px-4 py-2.5 font-medium">Motivo</th>
                <th className="px-4 py-2.5 font-medium">Usuario</th>
                <th className="px-4 py-2.5 text-right font-medium">Monto</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              {session.movements.map((mv) => (
                <tr key={mv.id} className="hover:bg-muted/20">
                  <td className="px-4 py-2.5 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                    {formatLocalDateTime(mv.createdAt)}
                  </td>
                  <td className="px-4 py-2.5">
                    <MovementTypeBadge type={mv.movementType} />
                  </td>
                  <td className="px-4 py-2.5 text-xs text-foreground">
                    {mv.reason || "—"}
                    {mv.authorizedByName ? (
                      <span className="ml-1.5 text-[11px] text-muted-foreground">
                        (Autorizó: {mv.authorizedByName})
                      </span>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5 text-xs text-muted-foreground">{mv.createdByName}</td>
                  <td className="px-4 py-2.5 text-right text-xs font-medium whitespace-nowrap tabular-nums">
                    {mv.movementType === "drawer_open" ? (
                      <span className="text-muted-foreground">—</span>
                    ) : (
                      <span
                        className={cn(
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
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}

function MovementTypeBadge({ type }: { type: CashMovementType }) {
  const styles: Record<CashMovementType, string> = {
    opening: "border-primary/25 bg-primary/10 text-primary",
    in: "border-emerald-200 bg-emerald-50 text-emerald-800",
    out: "border-amber-200 bg-amber-50 text-amber-900",
    drawer_open: "border-border bg-muted/50 text-muted-foreground",
  };
  return (
    <Badge variant="outline" className={cn("text-[11px]", styles[type])}>
      {CASH_MOVEMENT_LABELS[type]}
    </Badge>
  );
}

function ClosingHistoryView({
  closings,
  isPending,
  isError,
  error,
  selectedId,
  onSelect,
}: {
  closings: CashClosing[] | undefined;
  isPending: boolean;
  isError: boolean;
  error: unknown;
  selectedId: number | null;
  onSelect: (id: number) => void;
}) {
  if (isPending) {
    return (
      <div className="flex flex-col gap-3" aria-busy>
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
        <Skeleton className="h-12 w-full rounded-xl" />
      </div>
    );
  }

  if (isError) {
    return (
      <p
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
      >
        {errorMessage(error)}
      </p>
    );
  }

  const rows = closings ?? [];
  if (rows.length === 0) {
    return (
      <div className="rounded-2xl border border-dashed bg-card px-6 py-12 text-center">
        <p className="text-sm font-medium text-foreground">Aún no hay cortes registrados</p>
        <p className="mt-1 text-xs text-muted-foreground">
          Cuando cierres un turno aparecerá aquí su historial y podrás reimprimirlo.
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden rounded-xl border bg-card">
      <table className="w-full text-left text-sm">
        <thead className="border-b bg-muted/30 text-xs text-muted-foreground">
          <tr>
            <th className="px-4 py-2.5 font-medium">Folio</th>
            <th className="px-4 py-2.5 font-medium">Cierre</th>
            <th className="px-4 py-2.5 font-medium">Cerró</th>
            <th className="px-4 py-2.5 text-right font-medium">Esperado</th>
            <th className="px-4 py-2.5 text-right font-medium">Contado</th>
            <th className="px-4 py-2.5 font-medium">Diferencia</th>
            <th className="px-4 py-2.5 text-right font-medium">Ventas totales</th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((closing) => {
            const totalSales =
              closing.cashSalesCents + closing.cardSalesCents + closing.transferSalesCents;
            const selected = closing.id === selectedId;
            return (
              <tr
                key={closing.id}
                onClick={() => onSelect(closing.id)}
                className={cn(
                  "cursor-pointer transition-colors hover:bg-muted/30",
                  selected && "bg-primary/5",
                )}
              >
                <td className="px-4 py-3 font-medium tabular-nums">
                  {formatClosingFolio(closing.id)}
                </td>
                <td className="px-4 py-3 text-xs whitespace-nowrap text-muted-foreground tabular-nums">
                  {formatLocalDateTime(closing.closedAt)}
                </td>
                <td className="px-4 py-3 text-xs text-foreground">{closing.closedByName}</td>
                <td className="px-4 py-3 text-right text-xs tabular-nums">
                  {formatCents(closing.expectedCents)}
                </td>
                <td className="px-4 py-3 text-right text-xs font-medium tabular-nums">
                  {formatCents(closing.countedCents)}
                </td>
                <td className="px-4 py-3">
                  <DifferenceBadge differenceCents={closing.differenceCents} />
                </td>
                <td className="px-4 py-3 text-right text-xs font-medium tabular-nums">
                  {formatCents(totalSales)}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function CashScreenSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
        <Skeleton className="h-28 rounded-2xl" />
      </div>
      <Skeleton className="h-48 rounded-2xl" />
    </div>
  );
}
