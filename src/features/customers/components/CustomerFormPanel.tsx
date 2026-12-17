import { AlertTriangle, Archive, RotateCcw, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { errorMessage } from "@/lib/errors";

import { useCreateCustomer, useCustomers, useSetCustomerActive, useUpdateCustomer } from "../api";
import { duplicateReasonLabel, findCustomerDuplicates } from "../duplicates";
import {
  CUSTOMER_NAME_MAX,
  CUSTOMER_NOTES_MAX,
  CUSTOMER_PHONE_MAX,
  type Customer,
  type CustomerFormInput,
  customerFormSchema,
} from "../schemas";

type FieldErrors = Partial<Record<keyof CustomerFormInput, string>>;

interface CustomerFormPanelProps {
  customer: Customer | null;
  onClose: () => void;
  onSaved: (customer: Customer) => void;
  onSelectExisting?: (customer: Customer) => void;
}

export function CustomerFormPanel({
  customer,
  onClose,
  onSaved,
  onSelectExisting,
}: CustomerFormPanelProps) {
  const createCustomer = useCreateCustomer();
  const updateCustomer = useUpdateCustomer();
  const setCustomerActive = useSetCustomerActive();
  const allCustomersQuery = useCustomers("", true);

  const [values, setValues] = useState<CustomerFormInput>({
    name: customer?.name ?? "",
    phone: customer?.phone ?? "",
    notes: customer?.notes ?? "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const busy = createCustomer.isPending || updateCustomer.isPending || setCustomerActive.isPending;
  const mutationError = createCustomer.error ?? updateCustomer.error ?? setCustomerActive.error;
  const duplicates = findCustomerDuplicates(allCustomersQuery.data ?? [], values, customer?.id);
  const exactActive = duplicates.exactActive;
  const exactArchived = duplicates.exactArchived;
  const blockedByDuplicate = exactActive !== null;

  const updateField = (field: keyof CustomerFormInput) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
    createCustomer.reset();
    updateCustomer.reset();
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (blockedByDuplicate) return;
    const parsed = customerFormSchema.safeParse(values);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && key in values) {
          next[key as keyof CustomerFormInput] ??= issue.message;
        }
      }
      setErrors(next);
      return;
    }

    if (customer) {
      updateCustomer.mutate(
        { id: customer.id, input: parsed.data },
        { onSuccess: (saved) => onSaved(saved) },
      );
    } else {
      createCustomer.mutate(parsed.data, { onSuccess: (saved) => onSaved(saved) });
    }
  };

  const handleToggleActive = () => {
    if (!customer) return;
    setCustomerActive.mutate(
      { id: customer.id, active: !customer.active },
      { onSuccess: (saved) => onSaved(saved) },
    );
  };

  return (
    <aside
      aria-label={customer ? "Editar cliente" : "Nuevo cliente"}
      className="flex min-h-0 w-96 max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      <div className="flex shrink-0 items-center justify-between border-b px-5 py-4">
        <h2 className="text-base font-semibold tracking-tight">
          {customer ? "Editar cliente" : "Nuevo cliente"}
        </h2>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
          <X />
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="customer-name">Nombre</Label>
            <Input
              id="customer-name"
              name="name"
              maxLength={CUSTOMER_NAME_MAX}
              placeholder="Ej. María López"
              value={values.name}
              onChange={(event) => updateField("name")(event.target.value)}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "customer-name-error" : undefined}
              className="h-10"
              autoFocus
              disabled={busy}
            />
            {errors.name ? (
              <p id="customer-name-error" role="alert" className="text-sm text-destructive">
                {errors.name}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="customer-phone">Teléfono</Label>
            <Input
              id="customer-phone"
              name="phone"
              type="tel"
              maxLength={CUSTOMER_PHONE_MAX}
              placeholder="Ej. 55 1234 5678"
              value={values.phone}
              onChange={(event) => updateField("phone")(event.target.value)}
              aria-invalid={errors.phone ? true : undefined}
              aria-describedby={errors.phone ? "customer-phone-error" : undefined}
              className="h-10 tabular-nums"
              disabled={busy}
            />
            {errors.phone ? (
              <p id="customer-phone-error" role="alert" className="text-sm text-destructive">
                {errors.phone}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-2">
            <Label htmlFor="customer-notes">Notas</Label>
            <Textarea
              id="customer-notes"
              name="notes"
              maxLength={CUSTOMER_NOTES_MAX}
              placeholder="Preferencias de lavado, alergias, entrega…"
              rows={4}
              value={values.notes}
              onChange={(event) => updateField("notes")(event.target.value)}
              aria-invalid={errors.notes ? true : undefined}
              aria-describedby={errors.notes ? "customer-notes-error" : undefined}
              disabled={busy}
            />
            {errors.notes ? (
              <p id="customer-notes-error" role="alert" className="text-sm text-destructive">
                {errors.notes}
              </p>
            ) : null}
          </div>

          {exactActive ? (
            <div
              role="alert"
              className="flex flex-col gap-2.5 rounded-xl border border-destructive/40 bg-destructive/5 p-3.5 text-xs"
            >
              <div className="flex items-start gap-2 text-destructive">
                <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
                <div>
                  <p className="font-semibold">
                    Ya existe un cliente activo con {duplicateReasonLabel(exactActive.reason)}.
                  </p>
                  <p className="mt-0.5 text-foreground">
                    {exactActive.customer.name}
                    {exactActive.customer.phone ? ` · ${exactActive.customer.phone}` : ""}
                  </p>
                </div>
              </div>
              {!customer && onSelectExisting ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 w-full bg-background"
                  onClick={() => onSelectExisting(exactActive.customer)}
                  disabled={busy}
                >
                  Editar cliente existente
                </Button>
              ) : null}
            </div>
          ) : !customer && exactArchived ? (
            <div className="flex flex-col gap-2.5 rounded-xl border border-amber-300 bg-amber-50/80 p-3.5 text-xs text-amber-950">
              <div className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-700" aria-hidden />
                <div>
                  <p className="font-semibold">
                    Existe un cliente archivado con {duplicateReasonLabel(exactArchived.reason)}.
                  </p>
                  <p className="mt-0.5 text-amber-900">
                    {exactArchived.customer.name}
                    {exactArchived.customer.phone ? ` · ${exactArchived.customer.phone}` : ""}
                  </p>
                </div>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 w-full border-amber-300 bg-background text-amber-950 hover:bg-amber-100"
                onClick={() =>
                  setCustomerActive.mutate(
                    { id: exactArchived.customer.id, active: true },
                    { onSuccess: (reactivated) => onSaved(reactivated) },
                  )
                }
                disabled={busy}
              >
                <RotateCcw data-icon="inline-start" />
                Reactivar cliente
              </Button>
            </div>
          ) : !customer && duplicates.similarActive.length > 0 ? (
            <div className="flex flex-col gap-2 rounded-xl border bg-muted/30 p-3 text-xs">
              <p className="font-medium text-muted-foreground">Posibles clientes ya registrados:</p>
              <ul className="divide-y rounded-lg border bg-background">
                {duplicates.similarActive.map((match) => (
                  <li
                    key={match.id}
                    className="flex items-center justify-between gap-2 px-2.5 py-1.5"
                  >
                    <div className="min-w-0">
                      <p className="truncate font-medium text-foreground">{match.name}</p>
                      {match.phone ? (
                        <p className="text-[11px] text-muted-foreground tabular-nums">
                          {match.phone}
                        </p>
                      ) : null}
                    </div>
                    {onSelectExisting ? (
                      <Button
                        type="button"
                        variant="ghost"
                        size="xs"
                        onClick={() => onSelectExisting(match)}
                        disabled={busy}
                      >
                        Ver
                      </Button>
                    ) : null}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {mutationError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(mutationError)}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t bg-muted/20 px-5 py-4">
          <div className="flex items-center gap-2">
            <Button
              type="submit"
              size="lg"
              className="h-10 flex-1"
              disabled={busy || blockedByDuplicate}
            >
              {busy ? "Guardando…" : customer ? "Guardar cambios" : "Guardar cliente"}
            </Button>
            <Button type="button" variant="outline" size="lg" className="h-10" onClick={onClose}>
              Cancelar
            </Button>
          </div>

          {customer ? (
            <Button
              type="button"
              variant={customer.active ? "destructive" : "secondary"}
              className="h-9 w-full"
              onClick={handleToggleActive}
              disabled={busy}
            >
              {customer.active ? (
                <>
                  <Archive data-icon="inline-start" />
                  Archivar cliente
                </>
              ) : (
                <>
                  <RotateCcw data-icon="inline-start" />
                  Reactivar cliente
                </>
              )}
            </Button>
          ) : null}
        </div>
      </form>
    </aside>
  );
}
