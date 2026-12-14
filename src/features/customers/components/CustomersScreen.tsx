import { Plus, Search, Users } from "lucide-react";
import { useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import { useCustomers } from "../api";
import type { Customer } from "../schemas";
import { CustomerFormPanel } from "./CustomerFormPanel";

type PanelState = { mode: "closed" } | { mode: "create" } | { mode: "edit"; customer: Customer };

export function CustomersScreen() {
  const [search, setSearch] = useState("");
  const [includeInactive, setIncludeInactive] = useState(false);
  const [panel, setPanel] = useState<PanelState>({ mode: "closed" });

  const customers = useCustomers(search, includeInactive);
  const rows = customers.data ?? [];
  const editingId = panel.mode === "edit" ? panel.customer.id : null;

  return (
    <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-4">
          <div className="flex items-baseline gap-2.5">
            <h1 className="text-xl font-semibold tracking-tight">Clientes</h1>
            {customers.isSuccess ? (
              <span className="text-sm text-muted-foreground tabular-nums">{rows.length}</span>
            ) : null}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            <div className="relative w-64">
              <Search
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
              />
              <Input
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Buscar por nombre o teléfono"
                aria-label="Buscar clientes"
                className="h-9 pl-8"
              />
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

            <Button size="lg" className="h-9" onClick={() => setPanel({ mode: "create" })}>
              <Plus data-icon="inline-start" />
              Nuevo cliente
            </Button>
          </div>
        </header>

        <div className="flex-1 overflow-auto p-6">
          {customers.isPending ? (
            <CustomersTableSkeleton />
          ) : customers.isError ? (
            <div
              role="alert"
              className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
            >
              {errorMessage(customers.error)}
            </div>
          ) : rows.length === 0 ? (
            <CustomersEmptyState
              hasFilter={search.trim().length > 0}
              onClearSearch={() => setSearch("")}
              onCreate={() => setPanel({ mode: "create" })}
            />
          ) : (
            <div className="overflow-x-auto rounded-xl border bg-card">
              <table className="w-full border-collapse text-left text-sm">
                <thead>
                  <tr className="border-b bg-muted/50 text-xs font-medium text-muted-foreground">
                    <th className="px-4 py-2.5 font-medium">Nombre</th>
                    <th className="px-4 py-2.5 font-medium">Teléfono</th>
                    <th className="px-4 py-2.5 font-medium">Notas</th>
                    {includeInactive ? <th className="px-4 py-2.5 font-medium">Estado</th> : null}
                    <th className="w-24 px-4 py-2.5 text-right font-medium">Acción</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {rows.map((customer) => {
                    const selected = editingId === customer.id;
                    return (
                      <tr
                        key={customer.id}
                        className={cn(
                          "transition-colors duration-150 hover:bg-muted/40",
                          selected && "bg-primary/5",
                          !customer.active && "text-muted-foreground",
                        )}
                      >
                        <td className="px-4 py-3 font-medium text-foreground">{customer.name}</td>
                        <td className="px-4 py-3 tabular-nums">
                          {customer.phone || <span className="text-muted-foreground">—</span>}
                        </td>
                        <td className="max-w-xs truncate px-4 py-3 text-muted-foreground">
                          {customer.notes || "—"}
                        </td>
                        {includeInactive ? (
                          <td className="px-4 py-3">
                            <Badge variant={customer.active ? "secondary" : "outline"}>
                              {customer.active ? "Activo" : "Archivado"}
                            </Badge>
                          </td>
                        ) : null}
                        <td className="px-4 py-3 text-right">
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => setPanel({ mode: "edit", customer })}
                          >
                            Editar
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

      {panel.mode !== "closed" ? (
        <CustomerFormPanel
          key={panel.mode === "edit" ? `edit-${panel.customer.id}` : "create"}
          customer={panel.mode === "edit" ? panel.customer : null}
          onClose={() => setPanel({ mode: "closed" })}
          onSaved={() => setPanel({ mode: "closed" })}
        />
      ) : null}
    </div>
  );
}

function CustomersEmptyState({
  hasFilter,
  onClearSearch,
  onCreate,
}: {
  hasFilter: boolean;
  onClearSearch: () => void;
  onCreate: () => void;
}) {
  return (
    <div className="flex flex-col items-center justify-center gap-3 rounded-xl border border-dashed py-16 text-center">
      <span className="flex size-11 items-center justify-center rounded-xl bg-muted text-muted-foreground">
        <Users className="size-5" aria-hidden />
      </span>
      {hasFilter ? (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Sin coincidencias</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              No hay clientes que coincidan con tu búsqueda. Revisa el nombre o teléfono.
            </p>
          </div>
          <Button variant="outline" onClick={onClearSearch}>
            Limpiar búsqueda
          </Button>
        </>
      ) : (
        <>
          <div className="flex flex-col gap-1">
            <h2 className="text-base font-medium">Aún no hay clientes</h2>
            <p className="max-w-sm text-sm text-muted-foreground">
              Registra a tus clientes con su teléfono y preferencias para seleccionarlos rápido al
              levantar una orden.
            </p>
          </div>
          <Button onClick={onCreate}>
            <Plus data-icon="inline-start" />
            Agregar primer cliente
          </Button>
        </>
      )}
    </div>
  );
}

function CustomersTableSkeleton() {
  return (
    <div className="flex flex-col gap-2" aria-busy>
      <Skeleton className="h-10 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
      <Skeleton className="h-12 w-full rounded-lg" />
    </div>
  );
}
