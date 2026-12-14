import {
  AlertTriangle,
  ArchiveRestore,
  Check,
  MapPin,
  PackageX,
  Phone,
  Save,
  Tag,
  X,
} from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { usePrintOrderTicket } from "@/features/hardware/api";
import { formatLocalDateTime } from "@/lib/dates";
import { errorMessage } from "@/lib/errors";
import { formatCents } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useDisposeUnclaimedOrder, useRestoreUnclaimedOrder, useUpdateOrderStorage } from "../api";
import {
  ABANDONMENT_LABELS,
  type AbandonmentDisposition,
  AGING_LABELS,
  CONTACT_NOTES_MAX,
  DISPOSED_REASON_MAX,
  DISPOSITION_LABELS,
  disposeStorageFormSchema,
  type InventoryItem,
  LOCATION_MAX,
  updateStorageFormSchema,
} from "../schemas";

const ABANDONMENT_OPTIONS: readonly AbandonmentDisposition[] = [
  "donated",
  "liquidated",
  "discarded",
];

interface StorageDetailPanelProps {
  item: InventoryItem;
  thresholdDays: number;
  canDispose: boolean;
  onClose: () => void;
}

export function StorageDetailPanel({
  item,
  thresholdDays,
  canDispose,
  onClose,
}: StorageDetailPanelProps) {
  const updateStorage = useUpdateOrderStorage();
  const disposeOrder = useDisposeUnclaimedOrder();
  const restoreOrder = useRestoreUnclaimedOrder();
  const printTicket = usePrintOrderTicket();

  const [location, setLocation] = useState(item.location);
  const [contactNotes, setContactNotes] = useState(item.contactNotes);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState(false);

  const [disposition, setDisposition] = useState<AbandonmentDisposition>("donated");
  const [reason, setReason] = useState("");
  const [disposeError, setDisposeError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSaveStorage = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = updateStorageFormSchema.safeParse({ location, contactNotes });
    if (!parsed.success) {
      setStorageError(parsed.error.issues[0]?.message ?? "Revisa los datos capturados.");
      return;
    }
    setStorageError(null);
    updateStorage.mutate(
      { orderId: item.orderId, input: parsed.data },
      {
        onSuccess: () => setSavedOk(true),
      },
    );
  };

  const handleDispose = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = disposeStorageFormSchema.safeParse({ disposition, reason });
    if (!parsed.success) {
      setDisposeError(parsed.error.issues[0]?.message ?? "Motivo inválido.");
      return;
    }
    setDisposeError(null);
    disposeOrder.mutate(
      { orderId: item.orderId, input: parsed.data },
      {
        onSuccess: () => setReason(""),
      },
    );
  };

  const isDisposed = item.disposition !== "stored";

  return (
    <aside
      aria-label="Detalle de resguardo"
      className="flex min-h-0 w-[28rem] max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      <div className="flex shrink-0 items-center justify-between gap-2 border-b px-5 py-4">
        <div className="flex items-center gap-2">
          <h2 className="text-base font-semibold tracking-tight tabular-nums">{item.folio}</h2>
          <Badge
            variant="outline"
            className={cn(
              item.aging === "overdue"
                ? "border-destructive/40 bg-destructive/10 text-destructive"
                : item.aging === "warning"
                  ? "border-amber-300 bg-amber-50 text-amber-800"
                  : item.aging === "disposed"
                    ? "border-border bg-muted text-muted-foreground"
                    : "border-emerald-200 bg-emerald-50 text-emerald-800",
            )}
          >
            {AGING_LABELS[item.aging]}
          </Badge>
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
          <X />
        </Button>
      </div>

      <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
        {/* Customer & waiting summary */}
        <section className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-3.5 text-sm">
          <div className="flex items-start justify-between gap-2">
            <div>
              <p className="font-medium text-foreground">{item.customerName}</p>
              {item.customerPhone ? (
                <p className="mt-0.5 flex items-center gap-1 text-xs font-medium text-primary tabular-nums">
                  <Phone className="size-3" aria-hidden />
                  {item.customerPhone}
                </p>
              ) : null}
            </div>
            <div className="text-right tabular-nums">
              <p className="text-xs text-muted-foreground">Sin recoger</p>
              <p
                className={cn(
                  "text-sm font-semibold",
                  item.aging === "overdue"
                    ? "text-destructive"
                    : item.aging === "warning"
                      ? "text-amber-700"
                      : "text-foreground",
                )}
              >
                {item.daysWaiting} {item.daysWaiting === 1 ? "día" : "días"}
              </p>
            </div>
          </div>

          <p className="text-xs text-muted-foreground">
            Lista desde: {formatLocalDateTime(item.readyAt)}
          </p>
          <p className="border-t pt-2 text-xs text-foreground/90">{item.itemSummary}</p>

          <div className="flex items-center justify-between border-t pt-2 text-xs tabular-nums">
            <span className="text-muted-foreground">Total: {formatCents(item.totalCents)}</span>
            {item.balanceCents > 0 ? (
              <span className="font-semibold text-amber-700">
                Saldo pendiente: {formatCents(item.balanceCents)}
              </span>
            ) : (
              <span className="font-medium text-emerald-700">Pagada</span>
            )}
          </div>
        </section>

        {/* Quick reprint bag tag */}
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="h-9 w-full"
          disabled={printTicket.isPending}
          onClick={() => printTicket.mutate({ orderId: item.orderId, kind: "bag", reprint: true })}
        >
          <Tag data-icon="inline-start" />
          Reimprimir etiqueta de bolsa
        </Button>

        {/* Shelf location & follow-up notes */}
        <form
          onSubmit={handleSaveStorage}
          noValidate
          className="flex flex-col gap-3 rounded-xl border bg-background p-4"
        >
          <div className="flex items-center gap-1.5 text-sm font-medium">
            <MapPin className="size-4 text-primary" aria-hidden />
            Ubicación y seguimiento
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="storage-location" className="text-xs text-muted-foreground">
              Anaquel, estante o colgador
            </Label>
            <Input
              id="storage-location"
              maxLength={LOCATION_MAX}
              placeholder="Ej. Anaquel A-2, Bodega, Colgador 8"
              value={location}
              onChange={(event) => {
                setLocation(event.target.value);
                setSavedOk(false);
                setStorageError(null);
              }}
              disabled={updateStorage.isPending}
            />
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="storage-notes" className="text-xs text-muted-foreground">
              Notas de aviso al cliente
            </Label>
            <Textarea
              id="storage-notes"
              maxLength={CONTACT_NOTES_MAX}
              rows={3}
              placeholder="Ej. Se envió WhatsApp el 12/06, confirmó pasar el sábado…"
              value={contactNotes}
              onChange={(event) => {
                setContactNotes(event.target.value);
                setSavedOk(false);
                setStorageError(null);
              }}
              disabled={updateStorage.isPending}
            />
          </div>

          {storageError ? (
            <p role="alert" className="text-xs text-destructive">
              {storageError}
            </p>
          ) : null}

          {updateStorage.isError ? (
            <p role="alert" className="text-xs text-destructive">
              {errorMessage(updateStorage.error)}
            </p>
          ) : null}

          {savedOk ? (
            <p
              role="status"
              className="flex items-center gap-1.5 text-xs font-medium text-emerald-700"
            >
              <Check className="size-3.5" aria-hidden />
              Resguardo actualizado.
            </p>
          ) : null}

          <Button type="submit" size="sm" className="h-9" disabled={updateStorage.isPending}>
            <Save data-icon="inline-start" />
            {updateStorage.isPending ? "Guardando…" : "Guardar resguardo"}
          </Button>
        </form>

        {/* Abandonment disposal / restore */}
        {isDisposed ? (
          <section className="flex flex-col gap-3 rounded-xl border border-border bg-muted/30 p-4 text-sm">
            <div className="flex items-center justify-between gap-2">
              <span className="font-medium text-foreground">Baja por abandono</span>
              <Badge variant="secondary">{DISPOSITION_LABELS[item.disposition]}</Badge>
            </div>
            {item.disposedAt ? (
              <p className="text-xs text-muted-foreground">
                Registrada: {formatLocalDateTime(item.disposedAt)}
                {item.disposedByName ? ` · ${item.disposedByName}` : ""}
              </p>
            ) : null}
            {item.disposedReason ? (
              <p className="text-xs text-foreground/90">{item.disposedReason}</p>
            ) : null}

            {restoreOrder.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {errorMessage(restoreOrder.error)}
              </p>
            ) : null}

            {canDispose ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9"
                disabled={restoreOrder.isPending}
                onClick={() => restoreOrder.mutate(item.orderId)}
              >
                <ArchiveRestore data-icon="inline-start" />
                {restoreOrder.isPending ? "Restaurando…" : "Regresar a resguardo"}
              </Button>
            ) : null}
          </section>
        ) : canDispose ? (
          <form
            onSubmit={handleDispose}
            noValidate
            className="flex flex-col gap-3 rounded-xl border border-amber-200/80 bg-amber-50/40 p-4"
          >
            <div className="flex items-center gap-1.5 text-sm font-medium text-foreground">
              <PackageX className="size-4 text-amber-700" aria-hidden />
              Dar de baja por abandono
            </div>
            <p className="text-xs text-muted-foreground">
              Usa esta opción cuando la prenda superó el plazo de resguardo ({thresholdDays} días) y
              no fue recogida por el cliente.
            </p>

            {item.daysWaiting < thresholdDays ? (
              <p className="flex items-center gap-1.5 rounded-lg bg-amber-100/70 px-2.5 py-1.5 text-xs text-amber-900">
                <AlertTriangle className="size-3.5 shrink-0" aria-hidden />
                Esta orden aún lleva {item.daysWaiting} de {thresholdDays} días de resguardo.
              </p>
            ) : null}

            <div className="grid grid-cols-3 gap-1.5">
              {ABANDONMENT_OPTIONS.map((opt) => (
                <button
                  key={opt}
                  type="button"
                  disabled={disposeOrder.isPending}
                  onClick={() => setDisposition(opt)}
                  className={cn(
                    "h-8 rounded-md border text-xs font-medium transition-colors",
                    disposition === opt
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {ABANDONMENT_LABELS[opt]}
                </button>
              ))}
            </div>

            <div className="flex flex-col gap-1">
              <Label htmlFor="dispose-reason" className="text-xs text-muted-foreground">
                Motivo / observaciones (opcional)
              </Label>
              <Textarea
                id="dispose-reason"
                maxLength={DISPOSED_REASON_MAX}
                rows={2}
                placeholder="Ej. Sin respuesta tras 3 avisos por teléfono…"
                value={reason}
                onChange={(event) => {
                  setReason(event.target.value);
                  setDisposeError(null);
                }}
                disabled={disposeOrder.isPending}
              />
            </div>

            {disposeError ? (
              <p role="alert" className="text-xs text-destructive">
                {disposeError}
              </p>
            ) : null}

            {disposeOrder.isError ? (
              <p role="alert" className="text-xs text-destructive">
                {errorMessage(disposeOrder.error)}
              </p>
            ) : null}

            <Button
              type="submit"
              variant="destructive"
              size="sm"
              className="h-9"
              disabled={disposeOrder.isPending}
            >
              <PackageX data-icon="inline-start" />
              {disposeOrder.isPending ? "Registrando baja…" : "Registrar baja por abandono"}
            </Button>
          </form>
        ) : (
          <p className="rounded-xl border border-dashed px-3.5 py-3 text-xs text-muted-foreground">
            Solo un administrador puede dar de baja prendas por abandono.
          </p>
        )}
      </div>
    </aside>
  );
}
