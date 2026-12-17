import {
  AlertTriangle,
  ArrowRight,
  Check,
  CreditCard,
  Pencil,
  Printer,
  Tag,
  X,
} from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { useCashRegisterState } from "@/features/cash/api";
import { usePrintOrderTicket } from "@/features/hardware/api";
import { PRICING_UNIT_SHORT } from "@/features/services/schemas";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { IpcError } from "@/lib/ipc";
import { formatCents, formatCentsInput } from "@/lib/money";
import { cn } from "@/lib/utils";
import { useCashUiActions } from "@/stores/cashUi";

import { useAddOrderPayment, useOrderDetail, useUpdateOrderStatus } from "../api";
import {
  createPaymentFormSchema,
  formatOrderItemQuantity,
  isOrderEditable,
  NEXT_ORDER_STATUS,
  NEXT_STATUS_ACTION_LABELS,
  ORDER_STATUS_LABELS,
  ORDER_STATUS_SEQUENCE,
  type OrderDetail,
  PAYMENT_METHOD_LABELS,
  type PaymentMethod,
  type PaymentPayload,
} from "../schemas";
import { EditOrderForm } from "./EditOrderForm";
import { OrderStatusBadge } from "./OrderStatusBadge";

const PAYMENT_METHODS: readonly PaymentMethod[] = ["cash", "card", "transfer"];

interface OrderDetailPanelProps {
  orderId: number;
  onClose: () => void;
}

export function OrderDetailPanel({ orderId, onClose }: OrderDetailPanelProps) {
  const detailQuery = useOrderDetail(orderId);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        if (editing) {
          setEditing(false);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [editing, onClose]);

  const canEdit = detailQuery.isSuccess && isOrderEditable(detailQuery.data.status);

  return (
    <aside
      aria-label="Detalle de orden"
      className="flex min-h-0 w-[28rem] max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      {detailQuery.isPending ? (
        <DetailSkeleton onClose={onClose} />
      ) : detailQuery.isError ? (
        <div className="flex flex-1 flex-col">
          <div className="flex items-center justify-between border-b px-5 py-4">
            <h2 className="text-base font-semibold tracking-tight">Detalle de orden</h2>
            <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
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
      ) : editing && canEdit ? (
        <EditOrderForm
          order={detailQuery.data}
          onCancel={() => setEditing(false)}
          onSaved={() => setEditing(false)}
        />
      ) : (
        <OrderDetailContent
          order={detailQuery.data}
          onEdit={canEdit ? () => setEditing(true) : null}
          onClose={onClose}
        />
      )}
    </aside>
  );
}

function OrderDetailContent({
  order,
  onEdit,
  onClose,
}: {
  order: OrderDetail;
  onEdit: (() => void) | null;
  onClose: () => void;
}) {
  const updateStatus = useUpdateOrderStatus();
  const addPayment = useAddOrderPayment();
  const printTicket = usePrintOrderTicket();
  const cashStateQuery = useCashRegisterState();
  const { requestOpenCashRegister } = useCashUiActions();

  const [method, setMethod] = useState<PaymentMethod>("cash");
  const [amountInput, setAmountInput] = useState(() =>
    order.balanceCents > 0 ? formatCentsInput(order.balanceCents) : "",
  );
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [confirmCreditDelivery, setConfirmCreditDelivery] = useState(false);

  const currentStepIndex = ORDER_STATUS_SEQUENCE.indexOf(order.status);
  const nextStatus = NEXT_ORDER_STATUS[order.status];
  const needsCreditDelivery = nextStatus === "delivered" && order.balanceCents > 0;

  const handleAdvanceStatus = () => {
    if (!nextStatus) return;
    if (needsCreditDelivery) {
      setConfirmCreditDelivery(true);
      return;
    }
    updateStatus.mutate({ id: order.id, status: nextStatus });
  };

  const handleConfirmCreditDelivery = () => {
    updateStatus.mutate(
      { id: order.id, status: "delivered", allowUnpaid: true },
      {
        onSuccess: () => setConfirmCreditDelivery(false),
      },
    );
  };

  const handleAddPayment = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const schema = createPaymentFormSchema(order.balanceCents);
    const parsed = schema.safeParse({ method, amount: amountInput });
    if (!parsed.success) {
      setPaymentError(parsed.error.issues[0]?.message ?? "Monto inválido.");
      return;
    }

    setPaymentError(null);

    const submitPayment = (payload: PaymentPayload) => {
      addPayment.mutate(
        { id: order.id, input: payload },
        {
          onSuccess: (updated) => {
            setAmountInput(updated.balanceCents > 0 ? formatCentsInput(updated.balanceCents) : "");
            setPaymentError(null);
          },
          onError: (err) => {
            if (err instanceof IpcError && err.kind === "cash_register_closed") {
              addPayment.reset();
              requestOpenCashRegister({
                reason: "Abre la caja con el fondo inicial para registrar este pago.",
                onOpened: () => submitPayment(payload),
              });
            }
          },
        },
      );
    };

    if (cashStateQuery.data?.isOpen === false) {
      requestOpenCashRegister({
        reason: "Abre la caja con el fondo inicial para registrar este pago.",
        onOpened: () => submitPayment(parsed.data),
      });
      return;
    }

    submitPayment(parsed.data);
  };

  return (
    <>
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2.5">
          <h2 className="text-base font-semibold tracking-tight tabular-nums">{order.folio}</h2>
          <OrderStatusBadge status={order.status} />
        </div>
        <div className="flex items-center gap-1">
          {onEdit ? (
            <Button type="button" variant="outline" size="sm" className="h-8" onClick={onEdit}>
              <Pencil data-icon="inline-start" />
              Modificar
            </Button>
          ) : null}
          <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
            <X />
          </Button>
        </div>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        {/* Status progression */}
        <section className="flex flex-col gap-3">
          <ol className="grid grid-cols-4 gap-1" aria-label="Progreso de la orden">
            {ORDER_STATUS_SEQUENCE.map((step, index) => {
              const completed = index < currentStepIndex;
              const current = index === currentStepIndex;
              return (
                <li
                  key={step}
                  className={cn(
                    "flex flex-col items-center gap-1 rounded-lg border px-1.5 py-2 text-center text-[11px] font-medium",
                    current
                      ? "border-primary bg-primary/8 text-primary"
                      : completed
                        ? "border-border bg-muted/40 text-foreground"
                        : "border-transparent bg-muted/20 text-muted-foreground",
                  )}
                >
                  <span className="truncate">{ORDER_STATUS_LABELS[step]}</span>
                </li>
              );
            })}
          </ol>

          {nextStatus ? (
            <div className="flex flex-col gap-2">
              {needsCreditDelivery && confirmCreditDelivery ? (
                <div
                  role="alertdialog"
                  aria-label="Confirmar entrega con adeudo"
                  className="flex flex-col gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 text-amber-950"
                >
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
                    <div className="text-xs leading-relaxed">
                      <p className="font-semibold">Entregar orden con adeudo pendiente</p>
                      <p className="mt-0.5 text-amber-900">
                        Quedará un saldo por cobrar de{" "}
                        <strong className="tabular-nums">{formatCents(order.balanceCents)}</strong>.
                        Podrás registrar el pago después desde esta orden o en la sección de
                        adeudos.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Button
                      type="button"
                      size="sm"
                      className="h-8 flex-1 bg-amber-700 text-white hover:bg-amber-800"
                      onClick={handleConfirmCreditDelivery}
                      disabled={updateStatus.isPending}
                    >
                      {updateStatus.isPending ? "Entregando…" : "Confirmar entrega con adeudo"}
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 bg-background"
                      onClick={() => setConfirmCreditDelivery(false)}
                      disabled={updateStatus.isPending}
                    >
                      Cancelar
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  <Button
                    type="button"
                    variant={needsCreditDelivery ? "outline" : "default"}
                    size="lg"
                    className={cn(
                      "h-10 w-full",
                      needsCreditDelivery &&
                        "border-amber-300 bg-amber-50/70 text-amber-950 hover:bg-amber-100/80",
                    )}
                    onClick={handleAdvanceStatus}
                    disabled={updateStatus.isPending}
                  >
                    {updateStatus.isPending
                      ? "Actualizando…"
                      : needsCreditDelivery
                        ? "Entregar con adeudo (fiado)"
                        : NEXT_STATUS_ACTION_LABELS[
                            order.status as Exclude<typeof order.status, "delivered">
                          ]}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                  {needsCreditDelivery ? (
                    <p className="text-xs text-muted-foreground">
                      Saldo pendiente de{" "}
                      <span className="font-medium text-amber-800 tabular-nums">
                        {formatCents(order.balanceCents)}
                      </span>
                      . Cobra abajo antes de entregar o entrégala a crédito para cobrar después.
                    </p>
                  ) : null}
                </>
              )}
            </div>
          ) : order.balanceCents > 0 ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-300 bg-amber-50/80 px-3 py-2.5 text-xs text-amber-950">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
              <div>
                <p className="font-semibold">
                  Entregada con adeudo pendiente ({formatCents(order.balanceCents)})
                </p>
                <p className="mt-0.5 text-amber-900">
                  Registra un abono o liquida el saldo en la sección de pagos cuando el cliente
                  pague.
                </p>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2 rounded-lg border border-sky-200 bg-sky-50/70 px-3 py-2 text-xs font-medium text-sky-900">
              <Check className="size-4 shrink-0" aria-hidden />
              Orden entregada y completada.
            </div>
          )}

          {updateStatus.isError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(updateStatus.error)}
            </p>
          ) : null}
        </section>

        {/* Ticket printing */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Impresión</h3>
          <div className="grid grid-cols-2 gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              disabled={printTicket.isPending}
              onClick={() =>
                printTicket.mutate({ orderId: order.id, kind: "customer", reprint: false })
              }
            >
              <Printer data-icon="inline-start" />
              Ticket cliente
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-9"
              disabled={printTicket.isPending}
              onClick={() => printTicket.mutate({ orderId: order.id, kind: "bag", reprint: false })}
            >
              <Tag data-icon="inline-start" />
              Etiqueta bolsa
            </Button>
          </div>
          {printTicket.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(printTicket.error)}
            </p>
          ) : null}
        </section>

        {/* Customer & metadata */}
        <section className="flex flex-col gap-1.5 rounded-xl border bg-muted/20 p-3.5 text-sm">
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-medium text-foreground">{order.customerName}</span>
            {order.customerPhone ? (
              <span className="text-xs text-muted-foreground tabular-nums">
                {order.customerPhone}
              </span>
            ) : null}
          </div>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground">
            <span>Recibida: {formatLocalDateTime(order.createdAt)}</span>
            {order.dueAt ? <span>Entrega: {formatLocalDateTime(order.dueAt)}</span> : null}
            <span>Atendió: {order.createdByName}</span>
          </div>
          {order.notes ? (
            <p className="mt-1 border-t pt-2 text-xs text-foreground/90">{order.notes}</p>
          ) : null}
        </section>

        {/* Line items */}
        <section className="flex flex-col gap-2">
          <h3 className="text-xs font-medium text-muted-foreground">Servicios</h3>
          <ul className="divide-y rounded-xl border bg-background">
            {order.items.map((item) => (
              <li key={item.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{item.serviceName}</p>
                  <p className="text-xs text-muted-foreground tabular-nums">
                    {formatOrderItemQuantity(item.pricingType, item.quantityOrGrams)} ×{" "}
                    {formatCents(item.unitPriceCents)} / {PRICING_UNIT_SHORT[item.pricingType]}
                  </p>
                </div>
                <span className="shrink-0 text-sm font-medium tabular-nums">
                  {formatCents(item.subtotalCents)}
                </span>
              </li>
            ))}
          </ul>

          <div className="flex flex-col gap-1 rounded-xl border bg-muted/20 px-3.5 py-2.5 text-sm">
            <div className="flex items-center justify-between">
              <span className="text-muted-foreground">Total</span>
              <span className="font-semibold tabular-nums">{formatCents(order.totalCents)}</span>
            </div>
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>Pagado</span>
              <span className="tabular-nums">{formatCents(order.paidCents)}</span>
            </div>
            <div className="flex items-center justify-between border-t pt-1.5 text-sm font-semibold">
              <span>Saldo pendiente</span>
              <span
                className={cn(
                  "tabular-nums",
                  order.balanceCents > 0 ? "text-amber-700" : "text-emerald-700",
                )}
              >
                {formatCents(order.balanceCents)}
              </span>
            </div>
          </div>
        </section>

        {/* Payments */}
        <section className="flex flex-col gap-2.5">
          <h3 className="text-xs font-medium text-muted-foreground">Pagos</h3>
          {order.payments.length === 0 ? (
            <p className="rounded-xl border border-dashed px-3.5 py-3 text-xs text-muted-foreground">
              Sin pagos registrados.
            </p>
          ) : (
            <ul className="divide-y rounded-xl border bg-background">
              {order.payments.map((payment) => (
                <li
                  key={payment.id}
                  className="flex items-center justify-between gap-2 px-3.5 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="text-sm font-medium">{PAYMENT_METHOD_LABELS[payment.method]}</p>
                    <p className="text-xs text-muted-foreground">
                      {formatLocalDateTime(payment.createdAt)} · {payment.createdByName}
                    </p>
                  </div>
                  <span className="shrink-0 text-sm font-medium tabular-nums">
                    {formatCents(payment.amountCents)}
                  </span>
                </li>
              ))}
            </ul>
          )}

          {order.balanceCents > 0 ? (
            <form
              onSubmit={handleAddPayment}
              noValidate
              className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-3.5"
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium">Registrar pago</span>
                <button
                  type="button"
                  onClick={() => {
                    setAmountInput(formatCentsInput(order.balanceCents));
                    setPaymentError(null);
                  }}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  Liquidar saldo
                </button>
              </div>

              <div className="grid grid-cols-3 gap-1.5">
                {PAYMENT_METHODS.map((pm) => (
                  <button
                    key={pm}
                    type="button"
                    onClick={() => setMethod(pm)}
                    disabled={addPayment.isPending}
                    className={cn(
                      "h-8 rounded-md border text-xs font-medium transition-colors",
                      method === pm
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {PAYMENT_METHOD_LABELS[pm]}
                  </button>
                ))}
              </div>

              <div className="flex flex-col gap-1">
                <Label htmlFor="order-payment-amount" className="text-xs text-muted-foreground">
                  Monto (MXN)
                </Label>
                <Input
                  id="order-payment-amount"
                  type="text"
                  inputMode="decimal"
                  value={amountInput}
                  onChange={(event) => {
                    setAmountInput(event.target.value);
                    setPaymentError(null);
                  }}
                  className="h-9 tabular-nums"
                  disabled={addPayment.isPending}
                />
              </div>

              {paymentError ? (
                <p role="alert" className="text-xs text-destructive">
                  {paymentError}
                </p>
              ) : null}

              {addPayment.isError ? (
                <p role="alert" className="text-xs text-destructive">
                  {errorMessage(addPayment.error)}
                </p>
              ) : null}

              <Button
                type="submit"
                size="sm"
                className="h-9 w-full"
                disabled={addPayment.isPending}
              >
                <CreditCard data-icon="inline-start" />
                {addPayment.isPending ? "Registrando…" : "Registrar pago"}
              </Button>
            </form>
          ) : null}
        </section>
      </div>
    </>
  );
}

function DetailSkeleton({ onClose }: { onClose: () => void }) {
  return (
    <div className="flex flex-1 flex-col" aria-busy>
      <div className="flex items-center justify-between border-b px-5 py-4">
        <Skeleton className="h-5 w-32" />
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
          <X />
        </Button>
      </div>
      <div className="flex flex-col gap-4 p-5">
        <Skeleton className="h-10 w-full rounded-lg" />
        <Skeleton className="h-24 w-full rounded-xl" />
        <Skeleton className="h-32 w-full rounded-xl" />
      </div>
    </div>
  );
}
