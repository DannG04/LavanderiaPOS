import { AlertTriangle, Plus, Scale, Search, Trash2, X } from "lucide-react";
import { type SubmitEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCustomers } from "@/features/customers/api";
import { useReadScaleWeight, useScaleConfig } from "@/features/hardware/api";
import { useServices } from "@/features/services/api";
import { PRICING_UNIT_SHORT, type PricingType } from "@/features/services/schemas";
import { isoToLocalDateTimeInput } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { formatGramsAsKg, gramsToKgInput, parseKgToGrams } from "@/lib/weight";

import { useUpdateOrder } from "../api";
import { calculateItemSubtotalCents, calculateOrderTotalCents } from "../pricing";
import {
  formatOrderItemQuantity,
  MAX_ORDER_ITEMS,
  MAX_PIECE_QUANTITY,
  ORDER_NOTES_MAX,
  type OrderDetail,
  updateOrderFormSchema,
} from "../schemas";
import { OrderStatusBadge } from "./OrderStatusBadge";

interface EditableItem {
  key: number;
  serviceId: number;
  serviceName: string;
  pricingType: PricingType;
  unitPriceCents: number;
  quantityOrGrams: number;
  subtotalCents: number;
}

interface SelectedCustomerSummary {
  id: number;
  name: string;
  phone: string;
}

interface FormErrors {
  customerId?: string;
  items?: string;
  itemEntry?: string;
  dueAt?: string;
  notes?: string;
}

interface EditOrderFormProps {
  order: OrderDetail;
  onCancel: () => void;
  onSaved: (order: OrderDetail) => void;
}

export function EditOrderForm({ order, onCancel, onSaved }: EditOrderFormProps) {
  const updateOrder = useUpdateOrder();
  const scaleConfigQuery = useScaleConfig();
  const readScaleWeight = useReadScaleWeight();
  const servicesQuery = useServices(false);
  const activeServices = servicesQuery.data ?? [];

  const [selectedCustomer, setSelectedCustomer] = useState<SelectedCustomerSummary | null>({
    id: order.customerId,
    name: order.customerName,
    phone: order.customerPhone,
  });
  const [customerSearch, setCustomerSearch] = useState("");
  const customersQuery = useCustomers(customerSearch, false, selectedCustomer === null);
  const activeCustomers = customersQuery.data ?? [];

  const [items, setItems] = useState<EditableItem[]>(() =>
    order.items.map((item, idx) => ({
      key: idx + 1,
      serviceId: item.serviceId,
      serviceName: item.serviceName,
      pricingType: item.pricingType,
      unitPriceCents: item.unitPriceCents,
      quantityOrGrams: item.quantityOrGrams,
      subtotalCents: item.subtotalCents,
    })),
  );
  const [nextItemKey, setNextItemKey] = useState(order.items.length + 1);
  const [selectedServiceId, setSelectedServiceId] = useState<string>("");
  const [quantityInput, setQuantityInput] = useState("");

  const [dueAt, setDueAt] = useState(() => isoToLocalDateTimeInput(order.dueAt));
  const [notes, setNotes] = useState(order.notes);
  const [errors, setErrors] = useState<FormErrors>({});

  const effectiveServiceId =
    selectedServiceId || (activeServices[0] ? String(activeServices[0].id) : "");
  const currentService =
    activeServices.find((svc) => String(svc.id) === effectiveServiceId) ?? null;

  const existingSnapshots = new Map(
    order.items.map((item) => [
      item.serviceId,
      {
        serviceName: item.serviceName,
        pricingType: item.pricingType,
        unitPriceCents: item.unitPriceCents,
      },
    ]),
  );

  const totalCents = calculateOrderTotalCents(
    items.map((item) => ({
      pricingType: item.pricingType,
      quantityOrGrams: item.quantityOrGrams,
      unitPriceCents: item.unitPriceCents,
    })),
  );
  const totalBelowPaid = totalCents > 0 && totalCents < order.paidCents;
  const previewBalanceCents = Math.max(0, totalCents - order.paidCents);

  const handleAddItem = () => {
    if (!currentService) {
      setErrors((prev) => ({ ...prev, itemEntry: "Selecciona un servicio." }));
      return;
    }
    if (items.length >= MAX_ORDER_ITEMS) {
      setErrors((prev) => ({
        ...prev,
        itemEntry: `Máximo ${MAX_ORDER_ITEMS} partidas por orden.`,
      }));
      return;
    }

    const snapshot = existingSnapshots.get(currentService.id);
    const serviceName = snapshot?.serviceName ?? currentService.name;
    const pricingType = snapshot?.pricingType ?? currentService.pricingType;
    const unitPriceCents = snapshot?.unitPriceCents ?? currentService.priceCents;

    let quantityOrGrams: number | null = null;
    if (pricingType === "kg") {
      quantityOrGrams = parseKgToGrams(quantityInput);
      if (quantityOrGrams === null) {
        setErrors((prev) => ({
          ...prev,
          itemEntry: "Ingresa un peso válido en kg (ej. 2.5).",
        }));
        return;
      }
    } else {
      const trimmed = quantityInput.trim();
      if (!/^\d+$/.test(trimmed)) {
        setErrors((prev) => ({
          ...prev,
          itemEntry: "Ingresa un número entero de piezas.",
        }));
        return;
      }
      const qty = Number.parseInt(trimmed, 10);
      if (!Number.isSafeInteger(qty) || qty <= 0 || qty > MAX_PIECE_QUANTITY) {
        setErrors((prev) => ({
          ...prev,
          itemEntry: `Ingresa entre 1 y ${MAX_PIECE_QUANTITY} piezas.`,
        }));
        return;
      }
      quantityOrGrams = qty;
    }

    const subtotalCents = calculateItemSubtotalCents(pricingType, quantityOrGrams, unitPriceCents);

    setItems((prev) => [
      ...prev,
      {
        key: nextItemKey,
        serviceId: currentService.id,
        serviceName,
        pricingType,
        unitPriceCents,
        quantityOrGrams,
        subtotalCents,
      },
    ]);
    setNextItemKey((k) => k + 1);
    setQuantityInput("");
    setErrors((prev) => ({ ...prev, itemEntry: undefined, items: undefined }));
  };

  const handleRemoveItem = (key: number) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
    setErrors((prev) => ({ ...prev, items: undefined, itemEntry: undefined }));
  };

  const handleClearItems = () => {
    setItems([]);
    setErrors((prev) => ({ ...prev, items: undefined, itemEntry: undefined }));
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (totalBelowPaid) return;

    const parsed = updateOrderFormSchema.safeParse({
      customerId: selectedCustomer?.id ?? null,
      items: items.map((item) => ({
        serviceId: item.serviceId,
        quantityOrGrams: item.quantityOrGrams,
      })),
      dueAt,
      notes,
    });

    if (!parsed.success) {
      const next: FormErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string") {
          next[key as keyof FormErrors] ??= issue.message;
        }
      }
      setErrors(next);
      return;
    }

    updateOrder.mutate(
      { id: order.id, input: parsed.data },
      { onSuccess: (updated) => onSaved(updated) },
    );
  };

  const busy = updateOrder.isPending;

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold tracking-tight tabular-nums">
            Modificar {order.folio}
          </h2>
          <OrderStatusBadge status={order.status} />
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onCancel} aria-label="Cancelar edición">
          <X />
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {/* Customer selector */}
          <div className="flex flex-col gap-2">
            <Label htmlFor="edit-order-customer-search">Cliente</Label>
            {selectedCustomer ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{selectedCustomer.name}</p>
                  {selectedCustomer.phone ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {selectedCustomer.phone}
                    </p>
                  ) : null}
                </div>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => setSelectedCustomer(null)}
                  disabled={busy}
                >
                  Cambiar
                </Button>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                <div className="relative">
                  <Search
                    aria-hidden
                    className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  />
                  <Input
                    id="edit-order-customer-search"
                    type="search"
                    value={customerSearch}
                    onChange={(event) => setCustomerSearch(event.target.value)}
                    placeholder="Buscar cliente por nombre o teléfono"
                    className="h-9 pl-8"
                    disabled={busy}
                  />
                </div>
                <div className="max-h-36 overflow-auto rounded-lg border bg-background">
                  {customersQuery.isPending ? (
                    <p className="p-3 text-xs text-muted-foreground">Cargando clientes…</p>
                  ) : activeCustomers.length === 0 ? (
                    <p className="p-3 text-xs text-muted-foreground">
                      No se encontraron clientes activos.
                    </p>
                  ) : (
                    <ul className="divide-y" role="listbox" aria-label="Clientes disponibles">
                      {activeCustomers.map((customer) => (
                        <li key={customer.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomer({
                                id: customer.id,
                                name: customer.name,
                                phone: customer.phone,
                              });
                              setCustomerSearch("");
                              setErrors((prev) => ({ ...prev, customerId: undefined }));
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50"
                          >
                            <span className="truncate font-medium">{customer.name}</span>
                            {customer.phone ? (
                              <span className="text-xs text-muted-foreground tabular-nums">
                                {customer.phone}
                              </span>
                            ) : null}
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            )}
            {errors.customerId ? (
              <p role="alert" className="text-sm text-destructive">
                {errors.customerId}
              </p>
            ) : null}
          </div>

          {/* Service line items */}
          <div className="flex flex-col gap-2.5">
            <Label htmlFor="edit-order-service-select">Servicios</Label>
            {servicesQuery.isPending ? (
              <p className="text-xs text-muted-foreground">Cargando servicios…</p>
            ) : activeServices.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                No hay servicios activos para agregar.
              </p>
            ) : (
              <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
                <select
                  id="edit-order-service-select"
                  value={effectiveServiceId}
                  onChange={(event) => {
                    setSelectedServiceId(event.target.value);
                    setQuantityInput("");
                    readScaleWeight.reset();
                    setErrors((prev) => ({ ...prev, itemEntry: undefined }));
                  }}
                  disabled={busy}
                  className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
                >
                  {activeServices.map((svc) => {
                    const snapshot = existingSnapshots.get(svc.id);
                    const priceCents = snapshot?.unitPriceCents ?? svc.priceCents;
                    return (
                      <option key={svc.id} value={svc.id}>
                        {svc.name} — {formatCents(priceCents)} /{" "}
                        {PRICING_UNIT_SHORT[svc.pricingType]}
                      </option>
                    );
                  })}
                </select>

                <div className="flex items-end gap-2">
                  <div className="flex flex-1 flex-col gap-1">
                    <Label
                      htmlFor="edit-order-item-quantity"
                      className="text-xs text-muted-foreground"
                    >
                      {currentService?.pricingType === "kg" ? "Peso (kg)" : "Cantidad (piezas)"}
                    </Label>
                    <Input
                      id="edit-order-item-quantity"
                      type="text"
                      inputMode={currentService?.pricingType === "kg" ? "decimal" : "numeric"}
                      placeholder={currentService?.pricingType === "kg" ? "Ej. 2.5" : "Ej. 3"}
                      value={quantityInput}
                      onChange={(event) => {
                        setQuantityInput(event.target.value);
                        readScaleWeight.reset();
                        setErrors((prev) => ({ ...prev, itemEntry: undefined }));
                      }}
                      onKeyDown={(event) => {
                        if (event.key === "Enter") {
                          event.preventDefault();
                          handleAddItem();
                        }
                      }}
                      className="h-9 tabular-nums"
                      disabled={busy}
                    />
                  </div>
                  {currentService?.pricingType === "kg" &&
                  scaleConfigQuery.data &&
                  scaleConfigQuery.data.driver !== "manual" ? (
                    <Button
                      type="button"
                      variant="outline"
                      className="h-9"
                      onClick={() => {
                        readScaleWeight.mutate(undefined, {
                          onSuccess: (reading) => {
                            setQuantityInput(gramsToKgInput(reading.grams));
                            setErrors((prev) => ({ ...prev, itemEntry: undefined }));
                          },
                        });
                      }}
                      disabled={busy || readScaleWeight.isPending}
                    >
                      <Scale data-icon="inline-start" />
                      {readScaleWeight.isPending ? "Leyendo…" : "Leer báscula"}
                    </Button>
                  ) : null}
                  <Button
                    type="button"
                    variant="secondary"
                    className="h-9"
                    onClick={handleAddItem}
                    disabled={busy}
                  >
                    <Plus data-icon="inline-start" />
                    Agregar
                  </Button>
                </div>

                {readScaleWeight.isSuccess ? (
                  <p role="status" className="text-xs text-primary tabular-nums">
                    Peso leído de báscula{readScaleWeight.data.simulated ? " (simulada)" : ""}:{" "}
                    {formatGramsAsKg(readScaleWeight.data.grams)} ({readScaleWeight.data.grams} g)
                  </p>
                ) : null}

                {readScaleWeight.isError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errorMessage(readScaleWeight.error)} Puedes capturar el peso manualmente.
                  </p>
                ) : null}

                {errors.itemEntry ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errors.itemEntry}
                  </p>
                ) : null}
              </div>
            )}

            {items.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-muted-foreground tabular-nums">
                    Partidas en la orden ({items.length})
                  </span>
                  {items.length > 1 ? (
                    <Button
                      type="button"
                      variant="ghost"
                      size="xs"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      onClick={handleClearItems}
                      disabled={busy}
                    >
                      <Trash2 data-icon="inline-start" />
                      Quitar todo
                    </Button>
                  ) : null}
                </div>
                <ul className="divide-y rounded-lg border bg-background">
                  {items.map((item) => (
                    <li
                      key={item.key}
                      className="flex items-center justify-between gap-2 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium">{item.serviceName}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatOrderItemQuantity(item.pricingType, item.quantityOrGrams)} ×{" "}
                          {formatCents(item.unitPriceCents)} /{" "}
                          {PRICING_UNIT_SHORT[item.pricingType]}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <span className="text-sm font-medium tabular-nums">
                          {formatCents(item.subtotalCents)}
                        </span>
                        <Button
                          type="button"
                          variant="destructive"
                          size="xs"
                          aria-label={`Quitar ${item.serviceName}`}
                          title="Quitar servicio de la orden"
                          onClick={() => handleRemoveItem(item.key)}
                          disabled={busy}
                        >
                          <Trash2 data-icon="inline-start" />
                          Quitar
                        </Button>
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {errors.items ? (
              <p role="alert" className="text-sm text-destructive">
                {errors.items}
              </p>
            ) : null}
          </div>

          {/* Due date & notes */}
          <div className="grid grid-cols-1 gap-4">
            <div className="flex flex-col gap-1.5">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="edit-order-due-at">Fecha de entrega (opcional)</Label>
                {dueAt ? (
                  <button
                    type="button"
                    onClick={() => {
                      setDueAt("");
                      setErrors((prev) => ({ ...prev, dueAt: undefined }));
                    }}
                    disabled={busy}
                    className="text-xs text-muted-foreground hover:text-destructive"
                  >
                    Quitar fecha
                  </button>
                ) : null}
              </div>
              <Input
                id="edit-order-due-at"
                type="datetime-local"
                value={dueAt}
                onChange={(event) => {
                  setDueAt(event.target.value);
                  setErrors((prev) => ({ ...prev, dueAt: undefined }));
                }}
                className="h-9 tabular-nums"
                disabled={busy}
              />
              {errors.dueAt ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.dueAt}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="edit-order-notes">Notas (opcional)</Label>
              <Textarea
                id="edit-order-notes"
                maxLength={ORDER_NOTES_MAX}
                rows={2}
                placeholder="Indicaciones especiales, manchas, ganchos…"
                value={notes}
                onChange={(event) => {
                  setNotes(event.target.value);
                  setErrors((prev) => ({ ...prev, notes: undefined }));
                }}
                disabled={busy}
              />
              {errors.notes ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.notes}
                </p>
              ) : null}
            </div>
          </div>

          {totalBelowPaid ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/40 bg-destructive/5 p-3 text-xs text-destructive"
            >
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
              <p>
                El nuevo total ({formatCents(totalCents)}) no puede ser menor a lo ya pagado (
                {formatCents(order.paidCents)}).
              </p>
            </div>
          ) : null}

          {updateOrder.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(updateOrder.error)}
            </p>
          ) : null}
        </div>

        {/* Summary & actions footer */}
        <div className="flex shrink-0 flex-col gap-3 border-t bg-muted/20 px-5 py-4">
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Nuevo total</span>
              <span className="text-base font-semibold tabular-nums">
                {formatCents(totalCents)}
              </span>
            </div>
            {order.paidCents > 0 ? (
              <>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>Ya pagado</span>
                  <span className="tabular-nums">{formatCents(order.paidCents)}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Nuevo saldo pendiente</span>
                  <span className="tabular-nums">{formatCents(previewBalanceCents)}</span>
                </div>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="lg"
              className="h-10 flex-1"
              disabled={busy || totalBelowPaid}
            >
              {busy ? "Guardando…" : "Guardar cambios"}
            </Button>
            <Button
              type="button"
              variant="outline"
              size="lg"
              className="h-10"
              onClick={onCancel}
              disabled={busy}
            >
              Cancelar
            </Button>
          </div>
        </div>
      </form>
    </>
  );
}
