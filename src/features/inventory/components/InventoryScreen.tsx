import { AlertTriangle, Clock, MapPin, Package, PackageX, Search } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useInventory } from "../api";
import { AGING_LABELS, DISPOSITION_LABELS, type InventoryItem } from "../schemas";
import { StorageDetailPanel } from "./StorageDetailPanel";

type InventoryFilter = "stored" | "warning" | "overdue" | "disposed";

export function InventoryScreen({ canDispose }: { canDispose: boolean }) {
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<InventoryFilter>("stored");
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(null);

  const inventoryQuery = useInventory(search);
  const overview = inventoryQuery.data;
  const thresholdDays = overview?.thresholdDays ?? 30;
  const allItems = overview?.items ?? [];

  const filteredItems = allItems.filter((item) => {
    if (filter === "stored") return item.disposition === "stored";
    if (filter === "warning") return item.aging === "warning";
    if (filter === "overdue") return item.aging === "overdue";
    return item.disposition !== "stored";
  });

  const selectedItem: InventoryItem | null =
    selectedOrderId === null
      ? null
      : (allItems.find((item) => item.orderId === selectedOrderId) ?? null);

  const filterTabs: ReadonlyArray<{ value: InventoryFilter; label: string; count: number }> = [
    { value: "stored", label: "En resguardo", count: overview?.storedCount ?? 0 },
    { value: "warning", label: "Por vencer", count: overview?.warningCount ?? 0 },
    {
      value: "overdue",
      label: `Rezagadas (+${thresholdDays} d)`,
      count: overview?.overdueCount ?? 0,
    },
    { value: "disposed", label: "Dadas de baja", count: overview?.disposedCount ?? 0 },
  ];

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-4">
          <div className="flex flex-col">
            <div className="flex items-baseline gap-2.5">
              <h1 className="text-xl font-semibold tracking-tight">Inventario</h1>
              <span className="text-sm text-muted-foreground">
                Prendas listas en resguardo (plazo: {thresholdDays} días)
              </span>
            </div>
          </div>

          <div className="relative w-72">
            <Search
              aria-hidden
              className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
            />
            <Input
              type="search"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              placeholder="Buscar folio, cliente o anaquel"
              aria-label="Buscar en inventario"
              className="h-9 pl-8"
            />
          </div>
        </header>

        <div className="flex flex-1 flex-col gap-5 overflow-auto p-6">
          {/* KPI summary cards */}
          <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <SummaryCard
              icon={Package}
              label="En resguardo"
              value={overview?.storedCount ?? 0}
              active={filter === "stored"}
              onClick={() => setFilter("stored")}
            />
            <SummaryCard
              icon={Clock}
              label="Por vencer"
              value={overview?.warningCount ?? 0}
              tone="amber"
              active={filter === "warning"}
              onClick={() => setFilter("warning")}
            />
            <SummaryCard
              icon={AlertTriangle}
              label={`Rezagadas (+${thresholdDays} d)`}
              value={overview?.overdueCount ?? 0}
              tone="danger"
              active={filter === "overdue"}
              onClick={() => setFilter("overdue")}
            />
            <SummaryCard
              icon={PackageX}
              label="Dadas de baja"
              value={overview?.disposedCount ?? 0}
              active={filter === "disposed"}
              onClick={() => setFilter("disposed")}
            />
          </div>

          {/* Filter pills */}
          <div className="flex flex-wrap items-center gap-1 self-start rounded-lg border bg-muted/40 p-0.5">
            {filterTabs.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setFilter(tab.value)}
                className={cn(
                  "flex h-8 items-center gap-1.5 rounded-md px-3 text-sm font-medium transition-colors",
                  filter === tab.value
                    ? "bg-card text-foreground shadow-xs"
                    : "text-muted-foreground hover:text-foreground",
                )}
              >
                <span>{tab.label}</span>
                <span className="text-xs text-muted-foreground tabular-nums">{tab.count}</span>
              </button>
            ))}
          </div>

          {inventoryQuery.isPending ? (
            <InventorySkeleton />
          ) : inventoryQuery.isError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {errorMessage(inventoryQuery.error)}
            </div>
          ) : filteredItems.length === 0 ? (
            <InventoryEmptyState
              filter={filter}
              hasSearch={search.trim().length > 0}
              onClearSearch={() => setSearch("")}
              onShowStored={() => setFilter("stored")}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Folio</th>
                    <th className="px-4 py-2.5 font-medium">Cliente</th>
                    <th className="px-4 py-2.5 font-medium">Prendas</th>
                    <th className="px-4 py-2.5 font-medium">Ubicación</th>
                    <th className="px-4 py-2.5 font-medium">Antigüedad</th>
                    <th className="px-4 py-2.5 text-right font-medium">Saldo</th>
                    <th className="w-24 px-4 py-2.5 text-right font-medium">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {filteredItems.map((item) => {
                    const selected = selectedItem?.orderId === item.orderId;
                    return (
                      <tr
                        key={item.orderId}
                        onClick={() => setSelectedOrderId(item.orderId)}
                        className={cn(
                          "cursor-pointer transition-colors duration-150 hover:bg-muted/40",
                          selected && "bg-primary/5",
                        )}
                      >
                        <td className="px-4 py-3 font-semibold text-foreground tabular-nums">
                          {item.folio}
                        </td>
                        <td className="px-4 py-3">
                          <div className="flex flex-col">
                            <span className="font-medium text-foreground">{item.customerName}</span>
                            {item.customerPhone ? (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {item.customerPhone}
                              </span>
                            ) : null}
                          </div>
                        </td>
                        <td className="max-w-56 truncate px-4 py-3 text-muted-foreground">
                          {item.itemSummary}
                        </td>
                        <td className="px-4 py-3">
                          {item.location ? (
                            <span className="inline-flex items-center gap-1 rounded-md border bg-muted/40 px-2 py-0.5 text-xs font-medium text-foreground">
                              <MapPin className="size-3 text-primary" aria-hidden />
                              {item.location}
                            </span>
                          ) : (
                            <span className="text-xs text-muted-foreground">Sin asignar</span>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          {item.disposition !== "stored" ? (
                            <Badge variant="secondary">
                              {DISPOSITION_LABELS[item.disposition]}
                            </Badge>
                          ) : (
                            <Badge
                              variant="outline"
                              className={cn(
                                "tabular-nums",
                                item.aging === "overdue"
                                  ? "border-destructive/40 bg-destructive/10 text-destructive"
                                  : item.aging === "warning"
                                    ? "border-amber-300 bg-amber-50 text-amber-800"
                                    : "border-emerald-200 bg-emerald-50 text-emerald-800",
                              )}
                            >
                              {item.daysWaiting} d · {AGING_LABELS[item.aging]}
                            </Badge>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums">
                          {item.balanceCents === 0 ? (
                            <span className="text-xs font-medium text-emerald-700">Pagada</span>
                          ) : (
                            <span className="font-medium text-amber-700">
                              {formatCents(item.balanceCents)}
                            </span>
                          )}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(event) => {
                              event.stopPropagation();
                              setSelectedOrderId(item.orderId);
                            }}
                          >
                            Gestionar
                          </Button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {selectedItem ? (
        <StorageDetailPanel
          key={`${selectedItem.orderId}-${selectedItem.disposition}-${selectedItem.location}-${selectedItem.contactNotes}`}
          item={selectedItem}
          thresholdDays={thresholdDays}
          canDispose={canDispose}
          onClose={() => setSelectedOrderId(null)}
        />
      ) : null}
    </div>
  );
}

function SummaryCard({
  icon: Icon,
  label,
  value,
  tone = "default",
  active,
  onClick,
}: {
  icon: typeof Package;
  label: string;
  value: number;
  tone?: "default" | "amber" | "danger";
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center justify-between rounded-xl border bg-card px-4 py-3 text-left transition-colors hover:bg-muted/30",
        active && "border-primary ring-2 ring-primary/15",
      )}
    >
      <div className="flex flex-col gap-0.5">
        <span className="text-xs font-medium text-muted-foreground">{label}</span>
        <span
          className={cn(
            "text-2xl font-semibold tracking-tight tabular-nums",
            tone === "danger" && value > 0
              ? "text-destructive"
              : tone === "amber" && value > 0
                ? "text-amber-700"
                : "text-foreground",
          )}
        >
          {value}
        </span>
      </div>
      <span
        className={cn(
          "flex size-9 items-center justify-center rounded-lg",
          tone === "danger"
            ? "bg-destructive/10 text-destructive"
            : tone === "amber"
              ? "bg-amber-100/80 text-amber-800"
              : "bg-primary/10 text-primary",
        )}
      >
        <Icon className="size-4" aria-hidden />
      </span>
    </button>
  );
}

function InventoryEmptyState({
  filter,
  hasSearch,
  onClearSearch,
  onShowStored,
}: {
  filter: InventoryFilter;
  hasSearch: boolean;
  onClearSearch: () => void;
  onShowStored: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Package className="size-5" aria-hidden />
      </span>
      {hasSearch ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Sin coincidencias en inventario</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Verifica el folio, cliente o ubicación de anaquel e intenta de nuevo.
            </p>
          </div>
          <Button variant="outline" onClick={onClearSearch}>
            Limpiar búsqueda
          </Button>
        </>
      ) : filter !== "stored" ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Sin prendas en esta categoría</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Todas las prendas listas están dentro de tiempo o ya fueron entregadas.
            </p>
          </div>
          <Button variant="outline" onClick={onShowStored}>
            Ver prendas en resguardo
          </Button>
        </>
      ) : (
        <div className="flex flex-col gap-1">
          <h2 className="text-base font-medium">No hay prendas pendientes de recoger</h2>
          <p className="max-w-sm text-sm text-muted-foreground">
            Cuando marques una orden como <strong>Lista</strong>, aparecerá aquí para asignar su
            ubicación en estante y controlar los días sin recoger.
          </p>
        </div>
      )}
    </div>
  );
}

function InventorySkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy>
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-14 w-full rounded-lg" />
      <Skeleton className="h-14 w-full rounded-lg" />
    </div>
  );
}
