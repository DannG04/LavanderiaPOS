import {
  Activity,
  AlertTriangle,
  ArrowRight,
  BarChart3,
  CalendarClock,
  ClipboardList,
  Clock,
  Crown,
  DollarSign,
  Download,
  MapPin,
  Package,
  Phone,
  Printer,
  Receipt,
  Sparkles,
  TrendingDown,
  TrendingUp,
  UserCheck,
  Users,
} from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { AGING_LABELS } from "@/features/inventory/schemas";
import { formatOrderItemQuantity, ORDER_STATUS_LABELS } from "@/features/orders/schemas";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useHardwareUiActions } from "@/stores/hardwareUi";
import { useNavigationActions } from "@/stores/navigation";

import { usePrintSalesReport, useReports } from "../api";
import { downloadReportsCsv } from "../csv";
import {
  computePeriodDelta,
  type DailySalesRow,
  formatFullDay,
  formatShortDay,
  formatTurnaroundHours,
  getPresetRange,
  type PeriodDelta,
  type ReportPreset,
  type ReportsSnapshot,
  TIME_SLOT_LABELS,
  WEEKDAY_FULL_LABELS,
  WEEKDAY_SHORT_LABELS,
} from "../schemas";

type ReportTab = "sales" | "demand" | "customers" | "operations";

const PRESETS: ReadonlyArray<{ value: Exclude<ReportPreset, "custom">; label: string }> = [
  { value: "today", label: "Hoy" },
  { value: "7d", label: "7 días" },
  { value: "30d", label: "30 días" },
  { value: "month", label: "Este mes" },
];

const TABS: ReadonlyArray<{ id: ReportTab; label: string; icon: typeof BarChart3 }> = [
  { id: "sales", label: "Ventas y servicios", icon: BarChart3 },
  { id: "demand", label: "Días y horarios pico", icon: CalendarClock },
  { id: "customers", label: "Clientes VIP y rescate", icon: Users },
  { id: "operations", label: "Operación y cobranza", icon: Activity },
];

export function ReportsScreen() {
  const { setSection } = useNavigationActions();
  const hardwareActions = useHardwareUiActions();
  const printReport = usePrintSalesReport();

  const [preset, setPreset] = useState<ReportPreset>("7d");
  const [range, setRange] = useState(() => getPresetRange("7d"));
  const [activeTab, setActiveTab] = useState<ReportTab>("sales");

  const rangeInvalid = Boolean(range.fromDate && range.toDate && range.fromDate > range.toDate);
  const reportsQuery = useReports(range.fromDate, range.toDate);

  const selectPreset = (next: Exclude<ReportPreset, "custom">) => {
    setPreset(next);
    setRange(getPresetRange(next));
  };

  const handleExportCsv = () => {
    if (!reportsQuery.data) return;
    downloadReportsCsv(reportsQuery.data);
    hardwareActions.showNotice({
      tone: "success",
      message: "Reporte CSV descargado listo para Excel.",
    });
  };

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b bg-background px-6 py-4">
        <div className="flex items-baseline gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">Reportes</h1>
          <span className="text-sm text-muted-foreground">Indicadores para toma de decisiones</span>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
            {PRESETS.map((item) => (
              <button
                key={item.value}
                type="button"
                onClick={() => selectPreset(item.value)}
                className={cn(
                  "h-8 rounded-md px-2.5 text-sm font-medium transition-colors",
                  preset === item.value
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                {item.label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-1.5">
            <Input
              type="date"
              aria-label="Fecha inicial"
              value={range.fromDate}
              onChange={(event) => {
                setPreset("custom");
                setRange((prev) => ({ ...prev, fromDate: event.target.value }));
              }}
              className="h-9 w-36 tabular-nums"
            />
            <span className="text-xs text-muted-foreground">a</span>
            <Input
              type="date"
              aria-label="Fecha final"
              value={range.toDate}
              onChange={(event) => {
                setPreset("custom");
                setRange((prev) => ({ ...prev, toDate: event.target.value }));
              }}
              className="h-9 w-36 tabular-nums"
            />
          </div>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!reportsQuery.data || printReport.isPending || rangeInvalid}
            onClick={() => printReport.mutate(range)}
          >
            <Printer data-icon="inline-start" />
            {printReport.isPending ? "Imprimiendo…" : "Imprimir resumen"}
          </Button>

          <Button
            type="button"
            variant="outline"
            size="sm"
            className="h-9"
            disabled={!reportsQuery.data || rangeInvalid}
            onClick={handleExportCsv}
          >
            <Download data-icon="inline-start" />
            Exportar CSV
          </Button>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-5 overflow-auto p-6">
        {printReport.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(printReport.error)}
          </p>
        ) : null}

        {rangeInvalid ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          >
            La fecha inicial no puede ser posterior a la fecha final.
          </div>
        ) : reportsQuery.isPending ? (
          <ReportsSkeleton />
        ) : reportsQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          >
            {errorMessage(reportsQuery.error)}
          </div>
        ) : (
          <ReportsContent
            data={reportsQuery.data}
            activeTab={activeTab}
            onTabChange={setActiveTab}
            onOpenInventory={() => setSection("inventory")}
          />
        )}
      </div>
    </section>
  );
}

function ReportsContent({
  data,
  activeTab,
  onTabChange,
  onOpenInventory,
}: {
  data: ReportsSnapshot;
  activeTab: ReportTab;
  onTabChange: (tab: ReportTab) => void;
  onOpenInventory: () => void;
}) {
  const { summary, previousSummary, unclaimed, operations } = data;
  const collectedDelta = computePeriodDelta(
    summary.totalCollectedCents,
    previousSummary.totalCollectedCents,
  );
  const ordersDelta = computePeriodDelta(summary.ordersCreated, previousSummary.ordersCreated);
  const avgDelta = computePeriodDelta(
    summary.averageTicketCents,
    previousSummary.averageTicketCents,
  );

  return (
    <>
      {/* Top KPI strip with comparative vs previous period */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <KpiCard
          icon={DollarSign}
          label="Cobrado en periodo"
          value={formatCents(summary.totalCollectedCents)}
          delta={collectedDelta}
          detail={`${summary.paymentCount} ${summary.paymentCount === 1 ? "pago" : "pagos"} · Anterior: ${formatCents(previousSummary.totalCollectedCents)}`}
        />
        <KpiCard
          icon={ClipboardList}
          label="Órdenes recibidas"
          value={String(summary.ordersCreated)}
          delta={ordersDelta}
          detail={`Facturado: ${formatCents(summary.ordersBilledCents)} · Anterior: ${previousSummary.ordersCreated}`}
        />
        <KpiCard
          icon={Receipt}
          label="Ticket promedio"
          value={formatCents(summary.averageTicketCents)}
          delta={avgDelta}
          detail={`Periodo anterior: ${formatCents(previousSummary.averageTicketCents)}`}
        />
        <KpiCard
          icon={unclaimed.overdueCount > 0 ? AlertTriangle : Package}
          label="Por cobrar / Anaquel"
          value={formatCents(operations.totalReceivablesCents)}
          tone={unclaimed.overdueCount > 0 ? "danger" : "default"}
          detail={
            unclaimed.overdueCount > 0
              ? `${unclaimed.storedCount} sin recoger (${unclaimed.overdueCount} rezagadas +${unclaimed.thresholdDays} d)`
              : `${unclaimed.storedCount} prendas listas en resguardo`
          }
        />
      </div>

      {/* Sub-navigation tabs */}
      <div
        role="tablist"
        aria-label="Secciones de reportes"
        className="flex flex-wrap items-center gap-1 self-start rounded-xl border bg-muted/40 p-1"
      >
        {TABS.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onTabChange(tab.id)}
              className={cn(
                "flex h-9 items-center gap-2 rounded-lg px-3.5 text-sm font-medium transition-colors",
                active
                  ? "bg-card text-foreground shadow-xs"
                  : "text-muted-foreground hover:text-foreground",
              )}
            >
              <Icon className="size-4" aria-hidden />
              {tab.label}
            </button>
          );
        })}
      </div>

      {activeTab === "sales" ? (
        <SalesTab data={data} />
      ) : activeTab === "demand" ? (
        <DemandTab data={data} />
      ) : activeTab === "customers" ? (
        <CustomersTab data={data} />
      ) : (
        <OperationsTab data={data} onOpenInventory={onOpenInventory} />
      )}
    </>
  );
}

function SalesTab({ data }: { data: ReportsSnapshot }) {
  const { summary, dailySales, topServices } = data;
  const activeDays = dailySales.filter((row) => row.totalCents > 0 || row.ordersCreated > 0);
  const tableDays = dailySales.length <= 7 ? dailySales : activeDays;
  const maxDayCents = Math.max(...dailySales.map((row) => row.totalCents), 0);
  const maxServiceRevenue = Math.max(...topServices.map((svc) => svc.totalRevenueCents), 0);

  const paymentTotal = summary.totalCollectedCents;
  const pct = (part: number) => (paymentTotal > 0 ? Math.round((part * 100) / paymentTotal) : 0);

  return (
    <div className="flex flex-col gap-5">
      {/* Payment method breakdown */}
      <section className="flex flex-col gap-3 rounded-xl border bg-card p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-base font-semibold tracking-tight">Cobros por método de pago</h2>
          <span className="text-xs text-muted-foreground tabular-nums">
            Total cobrado: {formatCents(summary.totalCollectedCents)}
          </span>
        </div>

        <div className="flex h-3 overflow-hidden rounded-full bg-muted">
          {summary.cashCents > 0 ? (
            <div
              style={{ width: `${pct(summary.cashCents)}%` }}
              className="bg-emerald-500 transition-all"
              title={`Efectivo: ${formatCents(summary.cashCents)}`}
            />
          ) : null}
          {summary.cardCents > 0 ? (
            <div
              style={{ width: `${pct(summary.cardCents)}%` }}
              className="bg-primary transition-all"
              title={`Tarjeta: ${formatCents(summary.cardCents)}`}
            />
          ) : null}
          {summary.transferCents > 0 ? (
            <div
              style={{ width: `${pct(summary.transferCents)}%` }}
              className="bg-violet-500 transition-all"
              title={`Transferencia: ${formatCents(summary.transferCents)}`}
            />
          ) : null}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
          <MethodStat
            dotClass="bg-emerald-500"
            label="Efectivo"
            amountCents={summary.cashCents}
            percent={pct(summary.cashCents)}
          />
          <MethodStat
            dotClass="bg-primary"
            label="Tarjeta"
            amountCents={summary.cardCents}
            percent={pct(summary.cardCents)}
          />
          <MethodStat
            dotClass="bg-violet-500"
            label="Transferencia"
            amountCents={summary.transferCents}
            percent={pct(summary.transferCents)}
          />
        </div>
      </section>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-3">
        {/* Daily sales chart & table */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5 xl:col-span-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BarChart3 className="size-4 text-primary" aria-hidden />
              <h2 className="text-base font-semibold tracking-tight">Ventas por día</h2>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">
              {formatShortDay(data.fromDate)} — {formatShortDay(data.toDate)}
            </span>
          </div>

          {maxDayCents === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              Sin cobros registrados en este periodo.
            </p>
          ) : (
            <DailySalesChart rows={dailySales} maxCents={maxDayCents} />
          )}

          {tableDays.length > 0 ? (
            <div className="overflow-x-auto rounded-lg border">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-xs font-medium text-muted-foreground">
                    <th className="px-3.5 py-2 font-medium">Día</th>
                    <th className="px-3.5 py-2 text-right font-medium">Órdenes</th>
                    <th className="px-3.5 py-2 text-right font-medium">Efectivo</th>
                    <th className="px-3.5 py-2 text-right font-medium">Tarjeta</th>
                    <th className="px-3.5 py-2 text-right font-medium">Transf.</th>
                    <th className="px-3.5 py-2 text-right font-medium">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {tableDays.map((row) => (
                    <tr key={row.date} className="hover:bg-muted/30">
                      <td className="px-3.5 py-2.5 font-medium text-foreground capitalize">
                        {formatFullDay(row.date)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right text-muted-foreground tabular-nums">
                        {row.ordersCreated}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatCents(row.cashCents)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatCents(row.cardCents)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right tabular-nums">
                        {formatCents(row.transferCents)}
                      </td>
                      <td className="px-3.5 py-2.5 text-right font-semibold tabular-nums">
                        {formatCents(row.totalCents)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          ) : null}
        </section>

        {/* Top requested services */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="size-4 text-primary" aria-hidden />
              <h2 className="text-base font-semibold tracking-tight">Servicios más pedidos</h2>
            </div>
            <span className="text-xs text-muted-foreground tabular-nums">{topServices.length}</span>
          </div>

          {topServices.length === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              Sin servicios registrados en este periodo.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {topServices.map((svc, idx) => {
                const widthPct =
                  maxServiceRevenue > 0
                    ? Math.max(6, Math.round((svc.totalRevenueCents * 100) / maxServiceRevenue))
                    : 0;
                return (
                  <li
                    key={`${svc.serviceId}-${svc.serviceName}`}
                    className="flex flex-col gap-1.5 rounded-lg border bg-background p-3"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        <span className="flex size-5 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                          {idx + 1}
                        </span>
                        <span className="truncate text-sm font-medium text-foreground">
                          {svc.serviceName}
                        </span>
                      </div>
                      <span className="shrink-0 text-sm font-semibold tabular-nums">
                        {formatCents(svc.totalRevenueCents)}
                      </span>
                    </div>

                    <div className="h-1.5 overflow-hidden rounded-full bg-muted">
                      <div
                        style={{ width: `${widthPct}%` }}
                        className="h-full rounded-full bg-primary/80"
                      />
                    </div>

                    <div className="flex items-center justify-between text-xs text-muted-foreground tabular-nums">
                      <span>
                        {formatOrderItemQuantity(svc.pricingType, svc.totalQuantityOrGrams)}
                      </span>
                      <span>
                        {svc.orderCount} {svc.orderCount === 1 ? "orden" : "órdenes"}
                      </span>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function DemandTab({ data }: { data: ReportsSnapshot }) {
  const { demand } = data;
  const maxWeekdayOrders = Math.max(...demand.byWeekday.map((row) => row.ordersCount), 0);
  const totalSlotOrders = demand.byTimeSlot.reduce((sum, row) => sum + row.ordersCount, 0);

  return (
    <div className="flex flex-col gap-5">
      {demand.busiestWeekday !== null && demand.slowestWeekday !== null ? (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          <div className="flex items-center gap-3 rounded-xl border border-primary/25 bg-primary/5 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary">
              <TrendingUp className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Día de mayor demanda</p>
              <p className="text-base font-semibold text-foreground">
                {WEEKDAY_FULL_LABELS[demand.busiestWeekday]}
              </p>
              <p className="text-xs text-muted-foreground">
                Conviene reforzar recepción, lavado y rutas a domicilio este día.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 rounded-xl border bg-muted/25 p-4">
            <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-muted text-muted-foreground">
              <Sparkles className="size-5" aria-hidden />
            </span>
            <div>
              <p className="text-xs font-medium text-muted-foreground">Día ideal para promoción</p>
              <p className="text-base font-semibold text-foreground">
                {WEEKDAY_FULL_LABELS[demand.slowestWeekday]}
              </p>
              <p className="text-xs text-muted-foreground">
                Es el día con menos entrada de ropa; ideal para descuentos en cobertores o por kilo.
              </p>
            </div>
          </div>
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Weekday chart */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <CalendarClock className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">Órdenes por día de la semana</h2>
          </div>

          {maxWeekdayOrders === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              Sin órdenes registradas en este periodo.
            </p>
          ) : (
            <ul className="flex flex-col gap-2.5">
              {demand.byWeekday.map((row) => {
                const pct = Math.round((row.ordersCount * 100) / maxWeekdayOrders);
                const isPeak = demand.busiestWeekday === row.weekday;
                return (
                  <li key={row.weekday} className="flex items-center gap-3 text-sm">
                    <span className="w-10 shrink-0 font-medium text-foreground">
                      {WEEKDAY_SHORT_LABELS[row.weekday]}
                    </span>
                    <div className="h-3 flex-1 overflow-hidden rounded-full bg-muted">
                      <div
                        style={{ width: `${row.ordersCount > 0 ? Math.max(4, pct) : 0}%` }}
                        className={cn(
                          "h-full rounded-full transition-all",
                          isPeak ? "bg-primary" : "bg-primary/55",
                        )}
                      />
                    </div>
                    <span className="w-20 shrink-0 text-right font-medium tabular-nums">
                      {row.ordersCount} {row.ordersCount === 1 ? "orden" : "órdenes"}
                    </span>
                    <span className="w-24 shrink-0 text-right text-xs text-muted-foreground tabular-nums">
                      {formatCents(row.billedCents)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>

        {/* Time slots */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">Horarios de mayor recepción</h2>
          </div>

          {totalSlotOrders === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              Sin órdenes registradas en este periodo.
            </p>
          ) : (
            <ul className="flex flex-col gap-3">
              {demand.byTimeSlot.map((row) => {
                const pct = Math.round((row.ordersCount * 100) / totalSlotOrders);
                return (
                  <li
                    key={row.slot}
                    className="flex flex-col gap-1.5 rounded-lg border bg-background p-3.5"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-medium text-foreground">
                        {TIME_SLOT_LABELS[row.slot]}
                      </span>
                      <span className="text-sm font-semibold tabular-nums">
                        {row.ordersCount} ({pct}%)
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-muted">
                      <div
                        style={{ width: `${row.ordersCount > 0 ? Math.max(4, pct) : 0}%` }}
                        className="h-full rounded-full bg-primary/80"
                      />
                    </div>
                    <span className="text-xs text-muted-foreground tabular-nums">
                      Facturado en este horario: {formatCents(row.billedCents)}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function CustomersTab({ data }: { data: ReportsSnapshot }) {
  const { topCustomers, inactiveCustomers } = data.customers;

  return (
    <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
      {/* Top customers */}
      <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Crown className="size-4 text-amber-600" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">Clientes VIP del periodo</h2>
          </div>
          <span className="text-xs text-muted-foreground tabular-nums">
            Top {topCustomers.length}
          </span>
        </div>

        {topCustomers.length === 0 ? (
          <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
            Sin clientes con órdenes en este periodo.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-background">
            {topCustomers.map((cust, index) => (
              <li
                key={cust.customerId}
                className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm"
              >
                <div className="flex min-w-0 items-center gap-2.5">
                  <span className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-xs font-semibold text-primary tabular-nums">
                    {index + 1}
                  </span>
                  <div className="min-w-0">
                    <p className="truncate font-medium text-foreground">{cust.customerName}</p>
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {cust.orderCount} {cust.orderCount === 1 ? "orden" : "órdenes"}
                      {cust.customerPhone ? ` · ${cust.customerPhone}` : ""}
                    </p>
                  </div>
                </div>
                <div className="shrink-0 text-right tabular-nums">
                  <p className="font-semibold text-foreground">
                    {formatCents(cust.totalBilledCents)}
                  </p>
                  {cust.pendingBalanceCents > 0 ? (
                    <p className="text-xs text-amber-700">
                      Saldo {formatCents(cust.pendingBalanceCents)}
                    </p>
                  ) : (
                    <p className="text-xs text-emerald-700">Al corriente</p>
                  )}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* Inactive repeat customers to win back */}
      <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <UserCheck className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">
              Clientes frecuentes por recuperar
            </h2>
          </div>
          <Badge variant="secondary" className="tabular-nums">
            +30 días sin volver
          </Badge>
        </div>

        <p className="text-xs text-muted-foreground">
          Clientes con 2 o más visitas históricas cuya última orden fue hace más de 30 días. Ideales
          para seguimiento por WhatsApp o servicio a domicilio.
        </p>

        {inactiveCustomers.length === 0 ? (
          <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
            Todos tus clientes frecuentes han regresado en los últimos 30 días.
          </p>
        ) : (
          <ul className="divide-y rounded-lg border bg-background">
            {inactiveCustomers.map((cust) => (
              <li
                key={cust.customerId}
                className="flex items-center justify-between gap-3 px-3.5 py-3 text-sm"
              >
                <div className="min-w-0">
                  <p className="truncate font-medium text-foreground">{cust.customerName}</p>
                  <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                    {cust.customerPhone ? (
                      <span className="inline-flex items-center gap-1 font-medium text-primary tabular-nums">
                        <Phone className="size-3" aria-hidden />
                        {cust.customerPhone}
                      </span>
                    ) : (
                      <span>Sin teléfono</span>
                    )}
                    <span className="tabular-nums">
                      · {cust.totalOrders} visitas ({formatCents(cust.lifetimeBilledCents)})
                    </span>
                  </div>
                </div>

                <Badge
                  variant="outline"
                  className="shrink-0 border-amber-300 bg-amber-50 text-xs text-amber-900 tabular-nums"
                >
                  Hace {cust.daysSinceLastOrder} d
                </Badge>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function OperationsTab({
  data,
  onOpenInventory,
}: {
  data: ReportsSnapshot;
  onOpenInventory: () => void;
}) {
  const { operations, unclaimed } = data;

  return (
    <div className="flex flex-col gap-5">
      {/* Receivables & turnaround metrics */}
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-5">
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Por cobrar en proceso</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {formatCents(operations.inProgressBalanceCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Órdenes recibidas o lavándose</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Por cobrar en anaquel</p>
          <p className="mt-1 text-xl font-semibold text-amber-700 tabular-nums">
            {formatCents(operations.readyBalanceCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Prendas listas sin recoger</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Por cobrar (fiado)</p>
          <p
            className={cn(
              "mt-1 text-xl font-semibold tabular-nums",
              operations.deliveredBalanceCents > 0 ? "text-amber-700" : "text-foreground",
            )}
          >
            {formatCents(operations.deliveredBalanceCents)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Entregadas con saldo pendiente</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Tiempo promedio de proceso</p>
          <p className="mt-1 text-xl font-semibold tabular-nums">
            {formatTurnaroundHours(operations.avgTurnaroundHours)}
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">De recibida a lista</p>
        </div>
        <div className="rounded-xl border bg-card p-4">
          <p className="text-xs font-medium text-muted-foreground">Entregas con fecha límite</p>
          <p
            className={cn(
              "mt-1 text-xl font-semibold tabular-nums",
              operations.overdueDueCount > 0 ? "text-destructive" : "text-foreground",
            )}
          >
            {operations.overdueDueCount} atrasadas · {operations.dueTodayCount} hoy
          </p>
          <p className="mt-0.5 text-xs text-muted-foreground">Órdenes abiertas por terminar</p>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-5 xl:grid-cols-2">
        {/* Urgent orders by due_at */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center gap-2">
            <Clock className="size-4 text-primary" aria-hidden />
            <h2 className="text-base font-semibold tracking-tight">
              Entregas urgentes y atrasadas
            </h2>
          </div>

          {operations.urgentOrders.length === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              No hay órdenes atrasadas ni con entrega comprometida en los próximos 2 días.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-background">
              {operations.urgentOrders.map((ord) => (
                <li
                  key={ord.orderId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">{ord.folio}</span>
                      <span className="truncate font-medium text-foreground">
                        {ord.customerName}
                      </span>
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {ORDER_STATUS_LABELS[ord.status]} · Entrega: {formatLocalDateTime(ord.dueAt)}
                    </p>
                  </div>

                  <Badge
                    variant="outline"
                    className={cn(
                      "shrink-0 text-[11px]",
                      ord.isOverdue
                        ? "border-destructive/40 bg-destructive/10 text-destructive"
                        : "border-amber-300 bg-amber-50 text-amber-800",
                    )}
                  >
                    {ord.isOverdue ? "Atrasada" : "Próxima"}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
        </section>

        {/* Unclaimed orders summary */}
        <section className="flex flex-col gap-4 rounded-xl border bg-card p-5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Package className="size-4 text-primary" aria-hidden />
              <h2 className="text-base font-semibold tracking-tight">Órdenes sin recoger</h2>
            </div>
            <Button type="button" variant="outline" size="sm" onClick={onOpenInventory}>
              Ir a Inventario
              <ArrowRight data-icon="inline-end" />
            </Button>
          </div>

          <div className="grid grid-cols-3 gap-2 text-center">
            <div className="rounded-lg border bg-muted/20 px-2.5 py-2">
              <p className="text-xs text-muted-foreground">En resguardo</p>
              <p className="text-lg font-semibold tabular-nums">{unclaimed.storedCount}</p>
            </div>
            <div className="rounded-lg border bg-amber-50/50 px-2.5 py-2">
              <p className="text-xs text-amber-800">Por vencer</p>
              <p className="text-lg font-semibold text-amber-800 tabular-nums">
                {unclaimed.warningCount}
              </p>
            </div>
            <div className="rounded-lg border bg-destructive/5 px-2.5 py-2">
              <p className="text-xs text-destructive">+{unclaimed.thresholdDays} días</p>
              <p className="text-lg font-semibold text-destructive tabular-nums">
                {unclaimed.overdueCount}
              </p>
            </div>
          </div>

          {unclaimed.oldestItems.length === 0 ? (
            <p className="rounded-lg border border-dashed py-10 text-center text-sm text-muted-foreground">
              No hay órdenes listas pendientes de recoger.
            </p>
          ) : (
            <ul className="divide-y rounded-lg border bg-background">
              {unclaimed.oldestItems.map((item) => (
                <li
                  key={item.orderId}
                  className="flex items-center justify-between gap-3 px-3.5 py-2.5 text-sm"
                >
                  <div className="min-w-0">
                    <div className="flex items-center gap-2">
                      <span className="font-semibold tabular-nums">{item.folio}</span>
                      <span className="truncate font-medium text-foreground">
                        {item.customerName}
                      </span>
                    </div>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                      {item.location ? (
                        <span className="inline-flex items-center gap-1 text-foreground/80">
                          <MapPin className="size-3 text-primary" aria-hidden />
                          {item.location}
                        </span>
                      ) : (
                        <span>Sin anaquel</span>
                      )}
                      {item.customerPhone ? (
                        <span className="tabular-nums">· {item.customerPhone}</span>
                      ) : null}
                    </div>
                  </div>

                  <div className="flex shrink-0 flex-col items-end gap-1">
                    <Badge
                      variant="outline"
                      className={cn(
                        "text-[11px] tabular-nums",
                        item.aging === "overdue"
                          ? "border-destructive/40 bg-destructive/10 text-destructive"
                          : item.aging === "warning"
                            ? "border-amber-300 bg-amber-50 text-amber-800"
                            : "border-emerald-200 bg-emerald-50 text-emerald-800",
                      )}
                    >
                      {item.daysWaiting} d · {AGING_LABELS[item.aging]}
                    </Badge>
                    {item.balanceCents > 0 ? (
                      <span className="text-xs font-medium text-amber-700 tabular-nums">
                        Saldo {formatCents(item.balanceCents)}
                      </span>
                    ) : (
                      <span className="text-xs text-emerald-700">Pagada</span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function DailySalesChart({ rows, maxCents }: { rows: DailySalesRow[]; maxCents: number }) {
  const showAllLabels = rows.length <= 10;
  const labelStride = Math.max(1, Math.ceil(rows.length / 8));

  return (
    <div
      role="img"
      aria-label="Gráfica de ventas por día"
      className="flex h-44 items-end gap-1.5 rounded-lg border bg-muted/15 px-3 pt-4 pb-2"
    >
      {rows.map((row, index) => {
        const heightPct =
          row.totalCents > 0 ? Math.max(6, Math.round((row.totalCents * 100) / maxCents)) : 0;
        const showLabel = showAllLabels || index % labelStride === 0 || index === rows.length - 1;
        return (
          <div
            key={row.date}
            className="flex h-full min-w-0 flex-1 flex-col items-center justify-end gap-1.5"
            title={`${formatFullDay(row.date)}: ${formatCents(row.totalCents)} (${row.ordersCreated} órdenes)`}
          >
            <div className="flex w-full flex-1 items-end justify-center">
              <div
                style={{ height: `${heightPct}%` }}
                className={cn(
                  "w-full max-w-10 rounded-t-md transition-all",
                  row.totalCents > 0 ? "bg-primary hover:bg-primary/85" : "h-0.5 bg-border",
                )}
              />
            </div>
            <span className="h-4 truncate text-[10px] text-muted-foreground tabular-nums">
              {showLabel ? formatShortDay(row.date) : ""}
            </span>
          </div>
        );
      })}
    </div>
  );
}

function KpiCard({
  icon: Icon,
  label,
  value,
  delta,
  detail,
  tone = "default",
}: {
  icon: typeof DollarSign;
  label: string;
  value: string;
  delta?: PeriodDelta;
  detail: string;
  tone?: "default" | "danger";
}) {
  return (
    <div className="flex items-start justify-between gap-3 rounded-xl border bg-card p-4">
      <div className="flex min-w-0 flex-col gap-1">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <div className="flex flex-wrap items-baseline gap-2">
          <span
            className={cn(
              "text-2xl font-semibold tracking-tight tabular-nums",
              tone === "danger" ? "text-destructive" : "text-foreground",
            )}
          >
            {value}
          </span>
          {delta ? (
            <span
              className={cn(
                "inline-flex items-center gap-0.5 rounded-full px-1.5 py-0.5 text-[11px] font-medium tabular-nums",
                delta.direction === "up"
                  ? "bg-emerald-50 text-emerald-700"
                  : delta.direction === "down"
                    ? "bg-rose-50 text-rose-700"
                    : "bg-muted text-muted-foreground",
              )}
            >
              {delta.direction === "up" ? (
                <TrendingUp className="size-3" aria-hidden />
              ) : delta.direction === "down" ? (
                <TrendingDown className="size-3" aria-hidden />
              ) : null}
              {delta.label}
            </span>
          ) : null}
        </div>
        <span className="truncate text-xs text-muted-foreground">{detail}</span>
      </div>
      <span
        className={cn(
          "flex size-9 shrink-0 items-center justify-center rounded-lg",
          tone === "danger" ? "bg-destructive/10 text-destructive" : "bg-primary/10 text-primary",
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>
    </div>
  );
}

function MethodStat({
  dotClass,
  label,
  amountCents,
  percent,
}: {
  dotClass: string;
  label: string;
  amountCents: number;
  percent: number;
}) {
  return (
    <div className="flex items-center justify-between rounded-lg border bg-background px-3 py-2 text-sm">
      <div className="flex items-center gap-2">
        <span className={cn("size-2.5 rounded-full", dotClass)} aria-hidden />
        <span className="text-muted-foreground">{label}</span>
      </div>
      <div className="flex items-baseline gap-1.5 tabular-nums">
        <span className="font-semibold text-foreground">{formatCents(amountCents)}</span>
        <span className="text-xs text-muted-foreground">({percent}%)</span>
      </div>
    </div>
  );
}

function ReportsSkeleton() {
  return (
    <div className="flex flex-col gap-5" aria-busy>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
        <Skeleton className="h-24 rounded-xl" />
      </div>
      <Skeleton className="h-11 w-96 rounded-xl" />
      <Skeleton className="h-64 w-full rounded-xl" />
    </div>
  );
}
