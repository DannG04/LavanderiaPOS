import { AlertTriangle, Plus, RotateCcw, Scale, Search, Trash2, UserPlus, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { useCashRegisterState } from "@/features/cash/api";
import { useCreateCustomer, useCustomers, useSetCustomerActive } from "@/features/customers/api";
import { duplicateReasonLabel, findCustomerDuplicates } from "@/features/customers/duplicates";
import {
  type Customer,
  CUSTOMER_NAME_MAX,
  CUSTOMER_NOTES_MAX,
  CUSTOMER_PHONE_MAX,
  customerFormSchema,
} from "@/features/customers/schemas";
import { useReadScaleWeight, useScaleConfig } from "@/features/hardware/api";
import { useServices } from "@/features/services/api";
import { PRICING_UNIT_SHORT, type Service } from "@/features/services/schemas";
import { errorMessage } from "@/lib/errors";
import { IpcError } from "@/lib/ipc";
import { formatCents, parsePesosToCents } from "@/lib/money";
import { cn } from "@/lib/utils";
import { formatGramsAsKg, gramsToKgInput, parseKgToGrams } from "@/lib/weight";
import { useCashUiActions } from "@/stores/cashUi";

import { useCreateOrder } from "../api";
import { calculateItemSubtotalCents, calculateOrderTotalCents } from "../pricing";
import {
  createOrderFormSchema,
  type CreateOrderPayload,
  formatOrderItemQuantity,
  type InitialPaymentMode,
  MAX_ORDER_ITEMS,
  MAX_PIECE_QUANTITY,
  ORDER_NOTES_MAX,
  type OrderDetail,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
} from "../schemas";

interface DraftItem {
  key: number;
  service: Service;
  quantityOrGrams: number;
  subtotalCents: number;
}

interface FormErrors {
  customerId?: string;
  items?: string;
  itemEntry?: string;
  dueAt?: string;
  notes?: string;
  paymentAmount?: string;
}

const PAYMENT_MODES: ReadonlyArray<{ value: InitialPaymentMode; label: string }> = [
  { value: "none", label: "Sin anticipo" },
  { value: "deposit", label: "Anticipo" },
  { value: "full", label: "Pago completo" },
];

const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "card", "transfer"];

interface NewOrderPanelProps {
  onClose: () => void;
  onCreated: (order: OrderDetail) => void;
}

export function NewOrderPanel({ onClose, onCreated }: NewOrderPanelProps) {
  const createOrder = useCreateOrder();
  const createCustomer = useCreateCustomer();
  const setCustomerActive = useSetCustomerActive();
  const cashStateQuery = useCashRegisterState();
  const scaleConfigQuery = useScaleConfig();
  const readScaleWeight = useReadScaleWeight();
  const { requestOpenCashRegister } = useCashUiActions();
  const [customerSearch, setCustomerSearch] = useState("");
  const [selectedCustomer, setSelectedCustomer] = useState<Customer | null>(null);
  const [creatingCustomer, setCreatingCustomer] = useState(false);
  const [newCustomerName, setNewCustomerName] = useState("");
  const [newCustomerPhone, setNewCustomerPhone] = useState("");
  const [newCustomerNotes, setNewCustomerNotes] = useState("");
  const [quickCustomerError, setQuickCustomerError] = useState<string | null>(null);

  const customersQuery = useCustomers(customerSearch, false);
  const allCustomersQuery = useCustomers("", true, creatingCustomer);
  const servicesQuery = useServices(false);
  const activeCustomers = customersQuery.data ?? [];
  const activeServices = servicesQuery.data ?? [];
  const quickDuplicates = creatingCustomer
    ? findCustomerDuplicates(allCustomersQuery.data ?? [], {
        name: newCustomerName,
        phone: newCustomerPhone,
      })
    : { exactActive: null, exactArchived: null, similarActive: [] };
  const quickExactActive = quickDuplicates.exactActive;
  const quickExactArchived = quickDuplicates.exactArchived;
  const quickBusy = createCustomer.isPending || setCustomerActive.isPending;
  const quickBlockedByDuplicate = quickExactActive !== null;

  const [selectedServiceId, setSelectedServiceId] = useState<string>("");
  const [quantityInput, setQuantityInput] = useState("");
  const [items, setItems] = useState<DraftItem[]>([]);
  const [nextItemKey, setNextItemKey] = useState(1);

  const [dueAt, setDueAt] = useState("");
  const [notes, setNotes] = useState("");
  const [paymentMode, setPaymentMode] = useState<InitialPaymentMode>("none");
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>("cash");
  const [paymentAmount, setPaymentAmount] = useState("");
  const [errors, setErrors] = useState<FormErrors>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const effectiveServiceId =
    selectedServiceId || (activeServices[0] ? String(activeServices[0].id) : "");
  const currentService =
    activeServices.find((svc) => String(svc.id) === effectiveServiceId) ?? null;

  const totalCents = calculateOrderTotalCents(
    items.map((item) => ({
      pricingType: item.service.pricingType,
      quantityOrGrams: item.quantityOrGrams,
      unitPriceCents: item.service.priceCents,
    })),
  );

  const previewPaymentCents =
    paymentMode === "full"
      ? totalCents
      : paymentMode === "deposit"
        ? (parsePesosToCents(paymentAmount) ?? 0)
        : 0;
  const previewBalanceCents = Math.max(0, totalCents - previewPaymentCents);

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

    let quantityOrGrams: number | null = null;
    if (currentService.pricingType === "kg") {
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

    const subtotalCents = calculateItemSubtotalCents(
      currentService.pricingType,
      quantityOrGrams,
      currentService.priceCents,
    );

    setItems((prev) => [
      ...prev,
      {
        key: nextItemKey,
        service: currentService,
        quantityOrGrams,
        subtotalCents,
      },
    ]);
    setNextItemKey((k) => k + 1);
    setQuantityInput("");
    setErrors((prev) => ({ ...prev, itemEntry: undefined, items: undefined }));
  };

  const selectQuickCustomer = (customer: Customer) => {
    setSelectedCustomer(customer);
    setCustomerSearch("");
    setCreatingCustomer(false);
    setQuickCustomerError(null);
    createCustomer.reset();
    setCustomerActive.reset();
    setErrors((prev) => ({ ...prev, customerId: undefined }));
  };

  const handleOpenQuickCustomer = () => {
    const trimmed = customerSearch.trim();
    const looksLikePhone = trimmed.length > 0 && /^[\d\s()-]+$/.test(trimmed);
    setNewCustomerName(looksLikePhone ? "" : trimmed);
    setNewCustomerPhone(looksLikePhone ? trimmed : "");
    setNewCustomerNotes("");
    setQuickCustomerError(null);
    createCustomer.reset();
    setCustomerActive.reset();
    setCreatingCustomer(true);
  };

  const handleSaveQuickCustomer = () => {
    if (quickBlockedByDuplicate) return;
    const parsed = customerFormSchema.safeParse({
      name: newCustomerName,
      phone: newCustomerPhone,
      notes: newCustomerNotes,
    });
    if (!parsed.success) {
      setQuickCustomerError(parsed.error.issues[0]?.message ?? "Revisa los datos del cliente.");
      return;
    }
    setQuickCustomerError(null);
    createCustomer.mutate(parsed.data, {
      onSuccess: (created) => selectQuickCustomer(created),
    });
  };

  const handleRemoveItem = (key: number) => {
    setItems((prev) => prev.filter((item) => item.key !== key));
    setErrors((prev) => ({
      ...prev,
      items: undefined,
      itemEntry: undefined,
      paymentAmount: undefined,
    }));
  };

  const handleClearItems = () => {
    setItems([]);
    setErrors((prev) => ({
      ...prev,
      items: undefined,
      itemEntry: undefined,
      paymentAmount: undefined,
    }));
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = createOrderFormSchema.safeParse({
      customerId: selectedCustomer?.id ?? null,
      items: items.map((item) => ({
        serviceId: item.service.id,
        quantityOrGrams: item.quantityOrGrams,
      })),
      dueAt,
      notes,
      paymentMode,
      paymentMethod,
      paymentAmount,
      totalCents,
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

    const submitOrder = (payload: CreateOrderPayload) => {
      createOrder.mutate(payload, {
        onSuccess: (created) => onCreated(created),
        onError: (err) => {
          if (err instanceof IpcError && err.kind === "cash_register_closed") {
            createOrder.reset();
            requestOpenCashRegister({
              reason: "Abre la caja con el fondo inicial para registrar el pago de la orden.",
              onOpened: () => submitOrder(payload),
            });
          }
        },
      });
    };

    if (parsed.data.initialPayment !== null && cashStateQuery.data?.isOpen === false) {
      requestOpenCashRegister({
        reason: "Abre la caja con el fondo inicial para registrar el pago de la orden.",
        onOpened: () => submitOrder(parsed.data),
      });
      return;
    }

    submitOrder(parsed.data);
  };

  const busy = createOrder.isPending;

  return (
    <aside
      aria-label="Nueva orden"
      className="flex min-h-0 w-[30rem] max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      <div className="flex shrink-0 items-center justify-between border-b px-5 py-4">
        <h2 className="text-base font-semibold tracking-tight">Nueva orden</h2>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
          <X />
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          {/* Customer selector */}
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor={creatingCustomer ? "quick-customer-name" : "order-customer-search"}>
                Cliente
              </Label>
              {!selectedCustomer && !creatingCustomer ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-7 px-2 text-xs text-primary hover:text-primary"
                  onClick={handleOpenQuickCustomer}
                  disabled={busy}
                >
                  <UserPlus data-icon="inline-start" />
                  Nuevo cliente
                </Button>
              ) : null}
            </div>
            {selectedCustomer ? (
              <div className="flex items-center justify-between gap-2 rounded-lg border bg-muted/30 px-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{selectedCustomer.name}</p>
                  {selectedCustomer.phone ? (
                    <p className="text-xs text-muted-foreground tabular-nums">
                      {selectedCustomer.phone}
                    </p>
                  ) : null}
                  {selectedCustomer.pendingBalanceCents > 0 ? (
                    <p className="mt-1 text-xs font-medium text-amber-800 tabular-nums">
                      Adeudo previo: {formatCents(selectedCustomer.pendingBalanceCents)} (
                      {selectedCustomer.unpaidOrdersCount}{" "}
                      {selectedCustomer.unpaidOrdersCount === 1 ? "orden" : "órdenes"})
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
            ) : creatingCustomer ? (
              <div className="flex flex-col gap-2.5 rounded-lg border border-primary/30 bg-primary/5 p-3">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-foreground">
                    Registro rápido de cliente
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setCreatingCustomer(false);
                      setQuickCustomerError(null);
                      createCustomer.reset();
                      setCustomerActive.reset();
                    }}
                    className="text-xs text-muted-foreground hover:text-foreground"
                    disabled={quickBusy}
                  >
                    Cancelar
                  </button>
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="quick-customer-name" className="text-xs text-muted-foreground">
                    Nombre
                  </Label>
                  <Input
                    id="quick-customer-name"
                    autoFocus
                    maxLength={CUSTOMER_NAME_MAX}
                    placeholder="Ej. Ana María Torres"
                    value={newCustomerName}
                    onChange={(event) => {
                      setNewCustomerName(event.target.value);
                      setQuickCustomerError(null);
                      createCustomer.reset();
                      setCustomerActive.reset();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleSaveQuickCustomer();
                      }
                    }}
                    className="h-9 bg-background"
                    disabled={quickBusy}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="quick-customer-phone" className="text-xs text-muted-foreground">
                    Teléfono (opcional)
                  </Label>
                  <Input
                    id="quick-customer-phone"
                    type="tel"
                    maxLength={CUSTOMER_PHONE_MAX}
                    placeholder="Ej. 951 248-75-99"
                    value={newCustomerPhone}
                    onChange={(event) => {
                      setNewCustomerPhone(event.target.value);
                      setQuickCustomerError(null);
                      createCustomer.reset();
                      setCustomerActive.reset();
                    }}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleSaveQuickCustomer();
                      }
                    }}
                    className="h-9 bg-background tabular-nums"
                    disabled={quickBusy}
                  />
                </div>

                <div className="flex flex-col gap-1">
                  <Label htmlFor="quick-customer-notes" className="text-xs text-muted-foreground">
                    Notas / dirección (opcional)
                  </Label>
                  <Input
                    id="quick-customer-notes"
                    maxLength={CUSTOMER_NOTES_MAX}
                    placeholder="Ej. Entrega a domicilio, sin suavizante"
                    value={newCustomerNotes}
                    onChange={(event) => setNewCustomerNotes(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") {
                        event.preventDefault();
                        handleSaveQuickCustomer();
                      }
                    }}
                    className="h-9 bg-background"
                    disabled={quickBusy}
                  />
                </div>

                {quickExactActive ? (
                  <div
                    role="alert"
                    className="flex flex-col gap-2 rounded-lg border border-destructive/40 bg-background p-2.5 text-xs"
                  >
                    <div className="flex items-start gap-2 text-destructive">
                      <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                      <div>
                        <p className="font-semibold">
                          Ya existe un cliente activo con{" "}
                          {duplicateReasonLabel(quickExactActive.reason)}.
                        </p>
                        <p className="mt-0.5 text-foreground">
                          {quickExactActive.customer.name}
                          {quickExactActive.customer.phone
                            ? ` · ${quickExactActive.customer.phone}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 w-full text-xs"
                      onClick={() => selectQuickCustomer(quickExactActive.customer)}
                      disabled={quickBusy}
                    >
                      Usar este cliente
                    </Button>
                  </div>
                ) : quickExactArchived ? (
                  <div className="flex flex-col gap-2 rounded-lg border border-amber-300 bg-amber-50/90 p-2.5 text-xs text-amber-950">
                    <div className="flex items-start gap-2">
                      <AlertTriangle
                        className="mt-0.5 size-4 shrink-0 text-amber-700"
                        aria-hidden
                      />
                      <div>
                        <p className="font-semibold">
                          Existe un cliente archivado con{" "}
                          {duplicateReasonLabel(quickExactArchived.reason)}.
                        </p>
                        <p className="mt-0.5 text-amber-900">
                          {quickExactArchived.customer.name}
                          {quickExactArchived.customer.phone
                            ? ` · ${quickExactArchived.customer.phone}`
                            : ""}
                        </p>
                      </div>
                    </div>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-7 w-full border-amber-300 bg-background text-xs text-amber-950 hover:bg-amber-100"
                      onClick={() =>
                        setCustomerActive.mutate(
                          { id: quickExactArchived.customer.id, active: true },
                          { onSuccess: (reactivated) => selectQuickCustomer(reactivated) },
                        )
                      }
                      disabled={quickBusy}
                    >
                      <RotateCcw data-icon="inline-start" />
                      Reactivar y seleccionar
                    </Button>
                  </div>
                ) : quickDuplicates.similarActive.length > 0 ? (
                  <div className="flex flex-col gap-1.5 rounded-lg border bg-background p-2.5 text-xs">
                    <p className="font-medium text-muted-foreground">
                      Posibles clientes ya registrados:
                    </p>
                    <ul className="divide-y rounded-md border">
                      {quickDuplicates.similarActive.map((match) => (
                        <li
                          key={match.id}
                          className="flex items-center justify-between gap-2 px-2 py-1.5"
                        >
                          <div className="min-w-0">
                            <p className="truncate font-medium text-foreground">{match.name}</p>
                            {match.phone ? (
                              <p className="text-[11px] text-muted-foreground tabular-nums">
                                {match.phone}
                              </p>
                            ) : null}
                          </div>
                          <Button
                            type="button"
                            variant="ghost"
                            size="xs"
                            onClick={() => selectQuickCustomer(match)}
                            disabled={quickBusy}
                          >
                            Usar
                          </Button>
                        </li>
                      ))}
                    </ul>
                  </div>
                ) : null}

                {quickCustomerError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {quickCustomerError}
                  </p>
                ) : null}

                {createCustomer.isError || setCustomerActive.isError ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errorMessage(createCustomer.error ?? setCustomerActive.error)}
                  </p>
                ) : null}

                <Button
                  type="button"
                  size="sm"
                  className="h-8 w-full"
                  onClick={handleSaveQuickCustomer}
                  disabled={quickBusy || quickBlockedByDuplicate}
                >
                  <UserPlus data-icon="inline-start" />
                  {createCustomer.isPending ? "Guardando cliente…" : "Guardar y seleccionar"}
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
                    id="order-customer-search"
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
                    <div className="flex flex-col items-start gap-2 p-3">
                      <p className="text-xs text-muted-foreground">
                        {customerSearch.trim()
                          ? "No se encontraron clientes con esa búsqueda."
                          : "Aún no hay clientes activos."}
                      </p>
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={handleOpenQuickCustomer}
                        disabled={busy}
                      >
                        <UserPlus data-icon="inline-start" />
                        Agregar cliente nuevo
                      </Button>
                    </div>
                  ) : (
                    <ul className="divide-y" role="listbox" aria-label="Clientes disponibles">
                      {activeCustomers.map((customer) => (
                        <li key={customer.id}>
                          <button
                            type="button"
                            onClick={() => {
                              setSelectedCustomer(customer);
                              setErrors((prev) => ({ ...prev, customerId: undefined }));
                            }}
                            className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-sm transition-colors hover:bg-muted/50"
                          >
                            <span className="truncate font-medium">{customer.name}</span>
                            <div className="flex shrink-0 items-center gap-2">
                              {customer.pendingBalanceCents > 0 ? (
                                <span className="rounded-full bg-amber-100 px-2 py-0.5 text-[11px] font-medium text-amber-900 tabular-nums">
                                  Debe {formatCents(customer.pendingBalanceCents)}
                                </span>
                              ) : null}
                              {customer.phone ? (
                                <span className="text-xs text-muted-foreground tabular-nums">
                                  {customer.phone}
                                </span>
                              ) : null}
                            </div>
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
            <Label htmlFor="order-service-select">Servicios</Label>
            {servicesQuery.isPending ? (
              <p className="text-xs text-muted-foreground">Cargando servicios…</p>
            ) : activeServices.length === 0 ? (
              <p className="rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
                No hay servicios activos. Configura servicios primero en la sección Servicios.
              </p>
            ) : (
              <div className="flex flex-col gap-2 rounded-lg border bg-muted/20 p-3">
                <select
                  id="order-service-select"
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
                  {activeServices.map((svc) => (
                    <option key={svc.id} value={svc.id}>
                      {svc.name} — {formatCents(svc.priceCents)} /{" "}
                      {PRICING_UNIT_SHORT[svc.pricingType]}
                    </option>
                  ))}
                </select>

                <div className="flex items-end gap-2">
                  <div className="flex flex-1 flex-col gap-1">
                    <Label htmlFor="order-item-quantity" className="text-xs text-muted-foreground">
                      {currentService?.pricingType === "kg" ? "Peso (kg)" : "Cantidad (piezas)"}
                    </Label>
                    <Input
                      id="order-item-quantity"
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
                        <p className="truncate text-sm font-medium">{item.service.name}</p>
                        <p className="text-xs text-muted-foreground tabular-nums">
                          {formatOrderItemQuantity(item.service.pricingType, item.quantityOrGrams)}{" "}
                          × {formatCents(item.service.priceCents)} /{" "}
                          {PRICING_UNIT_SHORT[item.service.pricingType]}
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
                          aria-label={`Quitar ${item.service.name}`}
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
                <Label htmlFor="order-due-at">Fecha de entrega (opcional)</Label>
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
                id="order-due-at"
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
              <Label htmlFor="order-notes">Notas (opcional)</Label>
              <Textarea
                id="order-notes"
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

          {/* Initial payment */}
          <div className="flex flex-col gap-2.5">
            <Label>Pago inicial</Label>
            <div className="grid grid-cols-3 gap-1 rounded-lg border bg-muted/40 p-0.5">
              {PAYMENT_MODES.map((mode) => (
                <button
                  key={mode.value}
                  type="button"
                  onClick={() => {
                    setPaymentMode(mode.value);
                    setErrors((prev) => ({ ...prev, paymentAmount: undefined }));
                  }}
                  disabled={busy}
                  className={cn(
                    "h-8 rounded-md px-2 text-xs font-medium transition-colors",
                    paymentMode === mode.value
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {mode.label}
                </button>
              ))}
            </div>

            {paymentMode !== "none" ? (
              <div className="flex flex-col gap-2.5 rounded-lg border bg-muted/20 p-3">
                <div className="flex flex-col gap-1.5">
                  <span className="text-xs font-medium text-muted-foreground">Método de pago</span>
                  <div className="grid grid-cols-3 gap-1.5">
                    {PAYMENT_METHODS.map((method) => (
                      <button
                        key={method}
                        type="button"
                        onClick={() => setPaymentMethod(method)}
                        disabled={busy}
                        className={cn(
                          "h-8 rounded-md border text-xs font-medium transition-colors",
                          paymentMethod === method
                            ? "border-primary bg-primary/10 text-primary"
                            : "border-border bg-background text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {PAYMENT_METHOD_LABELS[method]}
                      </button>
                    ))}
                  </div>
                </div>

                {paymentMode === "deposit" ? (
                  <div className="flex flex-col gap-1">
                    <Label htmlFor="order-deposit-amount" className="text-xs text-muted-foreground">
                      Monto del anticipo (MXN)
                    </Label>
                    <Input
                      id="order-deposit-amount"
                      type="text"
                      inputMode="decimal"
                      placeholder="Ej. 50.00"
                      value={paymentAmount}
                      onChange={(event) => {
                        setPaymentAmount(event.target.value);
                        setErrors((prev) => ({ ...prev, paymentAmount: undefined }));
                      }}
                      className="h-9 tabular-nums"
                      disabled={busy}
                    />
                    {errors.paymentAmount ? (
                      <p role="alert" className="text-xs text-destructive">
                        {errors.paymentAmount}
                      </p>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </div>

          {createOrder.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(createOrder.error)}
            </p>
          ) : null}
        </div>

        {/* Summary & actions footer */}
        <div className="flex shrink-0 flex-col gap-3 border-t bg-muted/20 px-5 py-4">
          <div className="flex flex-col gap-1 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total</span>
              <span className="text-base font-semibold tabular-nums">
                {formatCents(totalCents)}
              </span>
            </div>
            {paymentMode !== "none" && totalCents > 0 ? (
              <>
                <div className="flex items-center justify-between text-xs text-muted-foreground">
                  <span>{paymentMode === "full" ? "Pago completo" : "Anticipo"}</span>
                  <span className="tabular-nums">{formatCents(previewPaymentCents)}</span>
                </div>
                <div className="flex items-center justify-between text-xs font-medium">
                  <span>Saldo pendiente</span>
                  <span className="tabular-nums">{formatCents(previewBalanceCents)}</span>
                </div>
              </>
            ) : null}
          </div>

          <div className="flex items-center gap-2">
            <Button type="submit" size="lg" className="h-10 flex-1" disabled={busy}>
              {busy ? "Creando…" : "Crear orden"}
            </Button>
            <Button type="button" variant="outline" size="lg" className="h-10" onClick={onClose}>
              Cancelar
            </Button>
          </div>
        </div>
      </form>
    </aside>
  );
}
