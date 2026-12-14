import { Archive, RotateCcw, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { formatCentsInput } from "@/lib/money";
import { cn } from "@/lib/utils";

import { useCreateService, useSetServiceActive, useUpdateService } from "../api";
import {
  PRICING_TYPE_LABELS,
  type PricingType,
  SERVICE_NAME_MAX,
  type Service,
  type ServiceFormInput,
  serviceFormSchema,
} from "../schemas";

type FieldErrors = Partial<Record<keyof ServiceFormInput, string>>;

const PRICING_TYPES: readonly PricingType[] = ["kg", "piece"];

interface ServiceFormPanelProps {
  service: Service | null;
  onClose: () => void;
  onSaved: (service: Service) => void;
}

export function ServiceFormPanel({ service, onClose, onSaved }: ServiceFormPanelProps) {
  const createService = useCreateService();
  const updateService = useUpdateService();
  const setServiceActive = useSetServiceActive();

  const [values, setValues] = useState<ServiceFormInput>({
    name: service?.name ?? "",
    pricingType: service?.pricingType ?? "kg",
    price: service ? formatCentsInput(service.priceCents) : "",
  });
  const [errors, setErrors] = useState<FieldErrors>({});

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const busy = createService.isPending || updateService.isPending || setServiceActive.isPending;
  const mutationError = createService.error ?? updateService.error ?? setServiceActive.error;

  const updateField =
    <K extends keyof ServiceFormInput>(field: K) =>
    (value: ServiceFormInput[K]) => {
      setValues((prev) => ({ ...prev, [field]: value }));
      setErrors((prev) => ({ ...prev, [field]: undefined }));
    };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = serviceFormSchema.safeParse(values);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const key = issue.path[0];
        if (typeof key === "string" && key in values) {
          next[key as keyof ServiceFormInput] ??= issue.message;
        }
      }
      setErrors(next);
      return;
    }

    if (service) {
      updateService.mutate(
        { id: service.id, input: parsed.data },
        { onSuccess: (saved) => onSaved(saved) },
      );
    } else {
      createService.mutate(parsed.data, { onSuccess: (saved) => onSaved(saved) });
    }
  };

  const handleToggleActive = () => {
    if (!service) return;
    setServiceActive.mutate(
      { id: service.id, active: !service.active },
      { onSuccess: (saved) => onSaved(saved) },
    );
  };

  return (
    <aside
      aria-label={service ? "Editar servicio" : "Nuevo servicio"}
      className="flex min-h-0 w-96 max-w-full shrink-0 flex-col overflow-hidden border-l bg-card"
    >
      <div className="flex shrink-0 items-center justify-between border-b px-5 py-4">
        <h2 className="text-base font-semibold tracking-tight">
          {service ? "Editar servicio" : "Nuevo servicio"}
        </h2>
        <Button variant="ghost" size="icon-sm" onClick={onClose} aria-label="Cerrar panel">
          <X />
        </Button>
      </div>

      <form onSubmit={handleSubmit} noValidate className="flex min-h-0 flex-1 flex-col">
        <div className="min-h-0 flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex flex-col gap-2">
            <Label htmlFor="service-name">Nombre del servicio</Label>
            <Input
              id="service-name"
              name="name"
              maxLength={SERVICE_NAME_MAX}
              placeholder="Ej. Lavado y secado"
              value={values.name}
              onChange={(event) => updateField("name")(event.target.value)}
              aria-invalid={errors.name ? true : undefined}
              aria-describedby={errors.name ? "service-name-error" : undefined}
              className="h-10"
              autoFocus
              disabled={busy}
            />
            {errors.name ? (
              <p id="service-name-error" role="alert" className="text-sm text-destructive">
                {errors.name}
              </p>
            ) : null}
          </div>

          <fieldset className="flex flex-col gap-2">
            <legend className="text-sm leading-none font-medium">Tipo de cobro</legend>
            <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label="Tipo de cobro">
              {PRICING_TYPES.map((type) => {
                const checked = values.pricingType === type;
                return (
                  <button
                    key={type}
                    type="button"
                    role="radio"
                    aria-checked={checked}
                    disabled={busy}
                    onClick={() => updateField("pricingType")(type)}
                    className={cn(
                      "h-10 rounded-lg border text-sm font-medium transition-colors duration-150 outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                      checked
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-input bg-background text-muted-foreground hover:bg-muted hover:text-foreground",
                    )}
                  >
                    {PRICING_TYPE_LABELS[type]}
                  </button>
                );
              })}
            </div>
          </fieldset>

          <div className="flex flex-col gap-2">
            <Label htmlFor="service-price">
              Precio ({values.pricingType === "kg" ? "MXN por kilo" : "MXN por pieza"})
            </Label>
            <div className="relative">
              <span
                aria-hidden
                className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-sm text-muted-foreground"
              >
                $
              </span>
              <Input
                id="service-price"
                name="price"
                inputMode="decimal"
                placeholder="0.00"
                value={values.price}
                onChange={(event) => updateField("price")(event.target.value)}
                aria-invalid={errors.price ? true : undefined}
                aria-describedby={errors.price ? "service-price-error" : undefined}
                className="h-10 pl-7 tabular-nums"
                disabled={busy}
              />
            </div>
            {errors.price ? (
              <p id="service-price-error" role="alert" className="text-sm text-destructive">
                {errors.price}
              </p>
            ) : null}
          </div>

          {mutationError ? (
            <p role="alert" className="text-sm text-destructive">
              {errorMessage(mutationError)}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 flex-col gap-3 border-t bg-muted/20 px-5 py-4">
          <div className="flex items-center gap-2">
            <Button type="submit" size="lg" className="h-10 flex-1" disabled={busy}>
              {busy ? "Guardando…" : service ? "Guardar cambios" : "Guardar servicio"}
            </Button>
            <Button type="button" variant="outline" size="lg" className="h-10" onClick={onClose}>
              Cancelar
            </Button>
          </div>

          {service ? (
            <Button
              type="button"
              variant={service.active ? "destructive" : "secondary"}
              className="h-9 w-full"
              onClick={handleToggleActive}
              disabled={busy}
            >
              {service.active ? (
                <>
                  <Archive data-icon="inline-start" />
                  Archivar servicio
                </>
              ) : (
                <>
                  <RotateCcw data-icon="inline-start" />
                  Reactivar servicio
                </>
              )}
            </Button>
          ) : null}
        </div>
      </form>
    </aside>
  );
}
