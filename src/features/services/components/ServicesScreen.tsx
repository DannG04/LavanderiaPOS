import { Plus, Sparkles } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useServices } from "../api";
import {
  PRICING_TYPE_LABELS,
  PRICING_UNIT_SHORT,
  type PricingType,
  type Service,
} from "../schemas";
import { ServiceFormPanel } from "./ServiceFormPanel";

type FilterType = "all" | PricingType;
type PanelState = { mode: "closed" } | { mode: "create" } | { mode: "edit"; service: Service };

const FILTERS: ReadonlyArray<{ value: FilterType; label: string }> = [
  { value: "all", label: "Todos" },
  { value: "kg", label: "Por kilo" },
  { value: "piece", label: "Por pieza" },
];

export function ServicesScreen({ canEdit }: { canEdit: boolean }) {
  const [filter, setFilter] = useState<FilterType>("all");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [panel, setPanel] = useState<PanelState>({ mode: "closed" });

  const services = useServices(includeInactive);
  const allRows = services.data ?? [];
  const rows =
    filter === "all" ? allRows : allRows.filter((service) => service.pricingType === filter);
  const editingId = panel.mode === "edit" ? panel.service.id : null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-4">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">Servicios</h1>
            {services.isSuccess ? (
              <span className="text-sm text-muted-foreground tabular-nums">{rows.length}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
              {FILTERS.map((item) => (
                <button
                  key={item.value}
                  type="button"
                  onClick={() => setFilter(item.value)}
                  className={cn(
                    "h-8 rounded-md px-3 text-sm font-medium transition-colors duration-150",
                    filter === item.value
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground select-none">
              <input
                type="checkbox"
                checked={includeInactive}
                onChange={(event) => setIncludeInactive(event.target.checked)}
                className="size-4 rounded border-input accent-primary"
              />
              Mostrar archivados
            </label>

            {canEdit ? (
              <Button size="lg" className="h-9" onClick={() => setPanel({ mode: "create" })}>
                <Plus data-icon="inline-start" />
                Nuevo servicio
              </Button>
            ) : null}
          </div>
        </header>

        <div className="flex flex-1 flex-col gap-4 overflow-auto p-6">
          {!canEdit ? (
            <p className="text-sm text-muted-foreground">
              Catálogo en modo consulta. Solo el administrador puede editar servicios y precios.
            </p>
          ) : null}

          {services.isPending ? (
            <ServicesTableSkeleton />
          ) : services.isError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {errorMessage(services.error)}
            </div>
          ) : rows.length === 0 ? (
            <ServicesEmptyState
              filtered={filter !== "all"}
              canEdit={canEdit}
              onResetFilter={() => setFilter("all")}
              onCreate={() => setPanel({ mode: "create" })}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Servicio</th>
                    <th className="px-4 py-2.5 font-medium">Cobro</th>
                    <th className="px-4 py-2.5 text-right font-medium">Precio</th>
                    {includeInactive ? <th className="px-4 py-2.5 font-medium">Estado</th> : null}
                    {canEdit ? (
                      <th className="w-24 px-4 py-2.5 text-right font-medium">Acción</th>
                    ) : null}
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((service) => {
                    const selected = editingId === service.id;
                    return (
                      <tr
                        key={service.id}
                        className={cn(
                          "transition-colors duration-150 hover:bg-muted/40",
                          selected && "bg-primary/5",
                          !service.active && "text-muted-foreground",
                        )}
                      >
                        <td className="px-4 py-3 font-medium text-foreground">{service.name}</td>
                        <td className="px-4 py-3">
                          <Badge variant="secondary">
                            {PRICING_TYPE_LABELS[service.pricingType]}
                          </Badge>
                        </td>
                        <td className="px-4 py-3 text-right font-medium tabular-nums">
                          {formatCents(service.priceCents)}{" "}
                          <span className="font-normal text-muted-foreground">
                            / {PRICING_UNIT_SHORT[service.pricingType]}
                          </span>
                        </td>
                        {includeInactive ? (
                          <td className="px-4 py-3">
                            <Badge variant={service.active ? "secondary" : "outline"}>
                              {service.active ? "Activo" : "Archivado"}
                            </Badge>
                          </td>
                        ) : null}
                        {canEdit ? (
                          <td className="px-4 py-3 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setPanel({ mode: "edit", service })}
                            >
                              Editar
                            </Button>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      {canEdit && panel.mode !== "closed" ? (
        <ServiceFormPanel
          key={panel.mode === "edit" ? `edit-${panel.service.id}` : "create"}
          service={panel.mode === "edit" ? panel.service : null}
          onClose={() => setPanel({ mode: "closed" })}
          onSaved={() => setPanel({ mode: "closed" })}
        />
      ) : null}
    </div>
  );
}

function ServicesEmptyState({
  filtered,
  canEdit,
  onResetFilter,
  onCreate,
}: {
  filtered: boolean;
  canEdit: boolean;
  onResetFilter: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Sparkles className="size-5" aria-hidden />
      </span>
      {filtered ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Sin servicios en esta categoría</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Cambia el filtro o agrega un servicio nuevo con este tipo de cobro.
            </p>
          </div>
          <Button variant="outline" onClick={onResetFilter}>
            Ver todos
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Aún no hay servicios</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Agrega los servicios de tu lavandería, por ejemplo Lavado por kilo, Planchado de
              camisa o Edredón.
            </p>
          </div>
          {canEdit ? (
            <Button onClick={onCreate}>
              <Plus data-icon="inline-start" />
              Agregar primer servicio
            </Button>
          ) : null}
        </>
      )}
    </div>
  );
}

function ServicesTableSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy>
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
    </div>
  );
}
