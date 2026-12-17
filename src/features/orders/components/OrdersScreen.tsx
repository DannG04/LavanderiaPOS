import { AlertTriangle, ClipboardList, Plus, Printer, Search } from "lucide-react";
import { useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { ReprintByFolioDialog } from "@/features/hardware/components/ReprintByFolioDialog";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useNavigationActions, useOrdersPreset } from "@/stores/navigation";

import { useOrders } from "../api";
import { ORDER_STATUS_LABELS, type OrderStatus } from "../schemas";
import { NewOrderPanel } from "./NewOrderPanel";
import { OrderDetailPanel } from "./OrderDetailPanel";
import { OrderStatusBadge } from "./OrderStatusBadge";

type StatusFilter = "all" | OrderStatus | "unpaid";
type PanelState = { mode: "closed" } | { mode: "create" } | { mode: "detail"; orderId: number };

const STATUS_FILTERS: ReadonlyArray<{ value: StatusFilter; label: string }> = [
  { value: "all", label: "Todas" },
  { value: "received", label: ORDER_STATUS_LABELS.received },
  { value: "in_progress", label: ORDER_STATUS_LABELS.in_progress },
  { value: "ready", label: ORDER_STATUS_LABELS.ready },
  { value: "delivered", label: ORDER_STATUS_LABELS.delivered },
  { value: "unpaid", label: "Con adeudo" },
];

export function OrdersScreen() {
  const ordersPreset = useOrdersPreset();
  const { clearOrdersPreset } = useNavigationActions();
  const [search, setSearch] = useState(() => ordersPreset?.search ?? "");
  const [statusFilter, setStatusFilter] = useState<StatusFilter>(() =>
    ordersPreset?.onlyUnpaid ? "unpaid" : "all",
  );
  const [panel, setPanel] = useState<PanelState>({ mode: "closed" });
  const [reprintOpen, setReprintOpen] = useState(false);

  useEffect(() => {
    if (!ordersPreset) return;
    clearOrdersPreset();
  }, [ordersPreset, clearOrdersPreset]);

  const onlyWithBalance = statusFilter === "unpaid";
  const statusQuery: OrderStatus | null =
    statusFilter === "all" || statusFilter === "unpaid" ? null : statusFilter;

  const orders = useOrders(search, statusQuery, onlyWithBalance);
  const rows = orders.data ?? [];
  const selectedId = panel.mode === "detail" ? panel.orderId : null;
  const unpaidTotalCents = onlyWithBalance
    ? rows.reduce((sum, item) => sum + item.balanceCents, 0)
    : 0;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-4">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">Órdenes</h1>
            {orders.isSuccess ? (
              <span className="text-sm text-muted-foreground tabular-nums">{rows.length}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-72">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por folio, teléfono o nombre"
                aria-label="Buscar órdenes"
                className="h-9 pl-8"
              />
            </div>

            <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
              {STATUS_FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setStatusFilter(item.value)}
                  className={cn(
                    "h-8 rounded-md px-2.5 text-sm font-medium transition-colors duration-150",
                    statusFilter === item.value
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-9"
              onClick={() => setReprintOpen(true)}
            >
              <Printer data-icon="inline-start" />
              Reimprimir folio
            </Button>

            <Button size="lg" className="h-9" onClick={() => setPanel({ mode: "create" })}>
              <Plus data-icon="inline-start" />
              Nueva orden
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6">
          {orders.isPending ? (
            <OrdersTableSkeleton />
          ) : orders.isError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {errorMessage(orders.error)}
            </div>
          ) : rows.length === 0 ? (
            <OrdersEmptyState
              hasSearch={search.trim().length > 0}
              hasStatusFilter={statusFilter !== "all"}
              onClearSearch={() => setSearch("")}
              onResetStatus={() => setStatusFilter("all")}
              onCreate={() => setPanel({ mode: "create" })}
            />
          ) : (
            <div className="flex flex-col gap-3">
              {onlyWithBalance ? (
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-200 bg-amber-50/70 px-4 py-2.5 text-sm text-amber-950">
                  <div className="flex items-center gap-2 font-medium">
                    <AlertTriangle className="size-4 shrink-0 text-amber-700" aria-hidden />
                    <span>
                      {rows.length} {rows.length === 1 ? "orden con adeudo" : "órdenes con adeudo"}
                    </span>
                  </div>
                  <span className="font-semibold tabular-nums">
                    Total por cobrar: {formatCents(unpaidTotalCents)}
                  </span>
                </div>
              ) : null}

              <div className="overflow-x-auto rounded-xl border bg-card">
                <table className="w-full border-collapse text-left text-sm">
                  <thead>
                    <tr className="border-b bg-muted/50 text-xs font-medium text-muted-foreground">
                      <th className="px-4 py-2.5 font-medium">Folio</th>
                      <th className="px-4 py-2.5 font-medium">Cliente</th>
                      <th className="px-4 py-2.5 font-medium">Estado</th>
                      <th className="px-4 py-2.5 text-right font-medium">Total</th>
                      <th className="px-4 py-2.5 text-right font-medium">Saldo</th>
                      <th className="px-4 py-2.5 font-medium">Registro</th>
                      <th className="w-20 px-4 py-2.5 text-right font-medium">Acción</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {rows.map((order) => {
                      const selected = selectedId === order.id;
                      const deliveredOnCredit =
                        order.status === "delivered" && order.balanceCents > 0;
                      return (
                        <tr
                          key={order.id}
                          onClick={() => setPanel({ mode: "detail", orderId: order.id })}
                          className={cn(
                            "cursor-pointer transition-colors duration-150 hover:bg-muted/40",
                            selected && "bg-primary/5",
                          )}
                        >
                          <td className="px-4 py-3 font-semibold text-foreground tabular-nums">
                            {order.folio}
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-col">
                              <span className="font-medium text-foreground">
                                {order.customerName}
                              </span>
                              {order.customerPhone ? (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {order.customerPhone}
                                </span>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <OrderStatusBadge status={order.status} />
                              {deliveredOnCredit ? (
                                <Badge
                                  variant="outline"
                                  className="border-amber-300 bg-amber-50 text-[11px] text-amber-900"
                                >
                                  Fiado
                                </Badge>
                              ) : null}
                            </div>
                          </td>
                          <td className="px-4 py-3 text-right font-medium tabular-nums">
                            {formatCents(order.totalCents)}
                          </td>
                          <td className="px-4 py-3 text-right tabular-nums">
                            {order.balanceCents === 0 ? (
                              <span className="text-xs font-medium text-emerald-700">Pagada</span>
                            ) : (
                              <span className="font-medium text-amber-700">
                                {formatCents(order.balanceCents)}
                              </span>
                            )}
                          </td>
                          <td className="px-4 py-3 text-xs text-muted-foreground tabular-nums">
                            {formatLocalDateTime(order.createdAt)}
                          </td>
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={(event) => {
                                event.stopPropagation();
                                setPanel({ mode: "detail", orderId: order.id });
                              }}
                            >
                              Ver
                            </Button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      </section>

      {panel.mode === "create" ? (
        <NewOrderPanel
          onClose={() => setPanel({ mode: "closed" })}
          onCreated={(created) => setPanel({ mode: "detail", orderId: created.id })}
        />
      ) : panel.mode === "detail" ? (
        <OrderDetailPanel
          key={panel.orderId}
          orderId={panel.orderId}
          onClose={() => setPanel({ mode: "closed" })}
        />
      ) : null}

      <ReprintByFolioDialog open={reprintOpen} onClose={() => setReprintOpen(false)} />
    </div>
  );
}

function OrdersEmptyState({
  hasSearch,
  hasStatusFilter,
  onClearSearch,
  onResetStatus,
  onCreate,
}: {
  hasSearch: boolean;
  hasStatusFilter: boolean;
  onClearSearch: () => void;
  onResetStatus: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <ClipboardList className="size-5" aria-hidden />
      </span>
      {hasSearch ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">No se encontró la orden</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Verifica el folio, teléfono o nombre del cliente e intenta de nuevo.
            </p>
          </div>
          <Button variant="outline" onClick={onClearSearch}>
            Limpiar búsqueda
          </Button>
        </>
      ) : hasStatusFilter ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Sin órdenes en este estado</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Cambia el filtro para consultar todas las órdenes registradas.
            </p>
          </div>
          <Button variant="outline" onClick={onResetStatus}>
            Ver todas
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Aún no hay órdenes</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Registra una orden con el cliente y los servicios solicitados para controlar entregas
              y pagos.
            </p>
          </div>
          <Button onClick={onCreate}>
            <Plus data-icon="inline-start" />
            Crear primera orden
          </Button>
        </>
      )}
    </div>
  );
}

function OrdersTableSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy>
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-14 w-full rounded-lg" />
      <Skeleton className="h-14 w-full rounded-lg" />
      <Skeleton className="h-14 w-full rounded-lg" />
    </div>
  );
}
