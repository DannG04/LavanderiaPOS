import { Check, RefreshCw, Save, Scale } from "lucide-react";
import { type SubmitEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { formatGramsAsKg, gramsToKgInput } from "@/lib/weight";

import { useReadScaleWeight, useScaleConfig, useSerialPorts, useUpdateScaleConfig } from "../api";
import {
  SCALE_BAUD_RATES,
  SCALE_DRIVER_DESCRIPTIONS,
  SCALE_DRIVER_LABELS,
  SCALE_PORT_MAX,
  SCALE_PROTOCOL_LABELS,
  type ScaleConfig,
  scaleConfigFormSchema,
  type ScaleDriver,
  type ScaleProtocol,
} from "../schemas";

const DRIVERS: readonly ScaleDriver[] = ["manual", "mock", "serial"];
const PROTOCOLS: readonly ScaleProtocol[] = ["generic", "torrey", "cas", "rhino"];

interface FormErrors {
  portName?: string;
  baudRate?: string;
  mockKg?: string;
}

export function ScaleSettingsCard({ canEdit }: { canEdit: boolean }) {
  const configQuery = useScaleConfig();

  if (configQuery.isPending) {
    return null;
  }

  if (configQuery.isError) {
    return (
      <div
        role="alert"
        className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
      >
        {errorMessage(configQuery.error)}
      </div>
    );
  }

  return <ScaleSettingsForm initial={configQuery.data} canEdit={canEdit} />;
}

function ScaleSettingsForm({ initial, canEdit }: { initial: ScaleConfig; canEdit: boolean }) {
  const saveConfig = useUpdateScaleConfig();
  const readWeight = useReadScaleWeight();

  const [driver, setDriver] = useState<ScaleDriver>(initial.driver);
  const [portName, setPortName] = useState(initial.portName);
  const [baudRate, setBaudRate] = useState(initial.baudRate);
  const [protocol, setProtocol] = useState<ScaleProtocol>(initial.protocol);
  const [mockKg, setMockKg] = useState(gramsToKgInput(initial.mockGrams));
  const [errors, setErrors] = useState<FormErrors>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const serialPorts = useSerialPorts(canEdit && driver === "serial");
  const detectedPorts = serialPorts.data ?? [];

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit) return;

    const parsed = scaleConfigFormSchema.safeParse({
      driver,
      portName,
      baudRate,
      protocol,
      mockKg,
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
      setSavedBanner(false);
      return;
    }

    setErrors({});
    saveConfig.mutate(parsed.data, {
      onSuccess: (saved) => {
        setMockKg(gramsToKgInput(saved.mockGrams));
        setSavedBanner(true);
      },
    });
  };

  const busy = saveConfig.isPending;

  return (
    <form
      onSubmit={handleSubmit}
      noValidate
      className="flex flex-col gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex items-center gap-2">
        <Scale className="size-4 text-primary" aria-hidden />
        <h2 className="text-base font-semibold tracking-tight">Báscula (puerto serial / manual)</h2>
      </div>

      <div className="grid grid-cols-1 gap-2.5 md:grid-cols-3">
        {DRIVERS.map((item) => {
          const active = driver === item;
          return (
            <button
              key={item}
              type="button"
              disabled={!canEdit || busy}
              onClick={() => {
                setDriver(item);
                setSavedBanner(false);
                setErrors({});
                readWeight.reset();
              }}
              className={cn(
                "flex flex-col items-start gap-1 rounded-xl border p-3.5 text-left transition-colors",
                active
                  ? "border-primary bg-primary/5 text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground",
                (!canEdit || busy) && "cursor-default opacity-80",
              )}
            >
              <span className="text-sm font-semibold text-foreground">
                {SCALE_DRIVER_LABELS[item]}
              </span>
              <span className="text-xs leading-snug text-muted-foreground">
                {SCALE_DRIVER_DESCRIPTIONS[item]}
              </span>
            </button>
          );
        })}
      </div>

      {driver === "serial" ? (
        <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-4">
          <div className="flex items-center justify-between gap-2">
            <Label htmlFor="scale-port-name">Puerto serial (COM)</Label>
            {canEdit ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => {
                  void serialPorts.refetch();
                }}
                disabled={serialPorts.isFetching}
              >
                <RefreshCw
                  data-icon="inline-start"
                  className={cn(serialPorts.isFetching && "animate-spin")}
                />
                Detectar puertos
              </Button>
            ) : null}
          </div>

          <Input
            id="scale-port-name"
            maxLength={SCALE_PORT_MAX}
            placeholder="Ej. COM1 o COM3"
            value={portName}
            onChange={(event) => {
              setPortName(event.target.value);
              setSavedBanner(false);
              setErrors((prev) => ({ ...prev, portName: undefined }));
            }}
            disabled={!canEdit || busy}
          />

          {detectedPorts.length > 0 && canEdit ? (
            <div className="flex flex-wrap gap-1.5">
              {detectedPorts.map((port) => (
                <button
                  key={port.name}
                  type="button"
                  onClick={() => {
                    setPortName(port.name);
                    setSavedBanner(false);
                    setErrors((prev) => ({ ...prev, portName: undefined }));
                  }}
                  className={cn(
                    "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                    portName === port.name
                      ? "border-primary bg-primary/10 text-primary"
                      : "border-border bg-background text-muted-foreground hover:text-foreground",
                  )}
                >
                  {port.name} · {port.description}
                </button>
              ))}
            </div>
          ) : null}

          {errors.portName ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.portName}
            </p>
          ) : null}

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scale-protocol">Protocolo de báscula</Label>
              <select
                id="scale-protocol"
                value={protocol}
                onChange={(event) => {
                  setProtocol(event.target.value as ScaleProtocol);
                  setSavedBanner(false);
                }}
                disabled={!canEdit || busy}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {PROTOCOLS.map((item) => (
                  <option key={item} value={item}>
                    {SCALE_PROTOCOL_LABELS[item]}
                  </option>
                ))}
              </select>
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="scale-baud-rate">Velocidad (baudios)</Label>
              <select
                id="scale-baud-rate"
                value={baudRate}
                onChange={(event) => {
                  setBaudRate(Number(event.target.value));
                  setSavedBanner(false);
                }}
                disabled={!canEdit || busy}
                className="h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm tabular-nums outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
              >
                {SCALE_BAUD_RATES.map((rate) => (
                  <option key={rate} value={rate}>
                    {rate} bps
                  </option>
                ))}
              </select>
            </div>
          </div>
        </div>
      ) : null}

      {driver === "mock" ? (
        <div className="flex flex-col gap-1.5 rounded-xl border bg-muted/20 p-4 sm:max-w-xs">
          <Label htmlFor="scale-mock-kg">Peso simulado de prueba (kg)</Label>
          <Input
            id="scale-mock-kg"
            inputMode="decimal"
            placeholder="Ej. 2.5"
            value={mockKg}
            onChange={(event) => {
              setMockKg(event.target.value);
              setSavedBanner(false);
              setErrors((prev) => ({ ...prev, mockKg: undefined }));
            }}
            className="tabular-nums"
            disabled={!canEdit || busy}
          />
          {errors.mockKg ? (
            <p role="alert" className="text-sm text-destructive">
              {errors.mockKg}
            </p>
          ) : null}
        </div>
      ) : null}

      {saveConfig.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(saveConfig.error)}
        </p>
      ) : null}

      {readWeight.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(readWeight.error)}
        </p>
      ) : null}

      {readWeight.isSuccess ? (
        <div
          role="status"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-primary/25 bg-primary/5 px-4 py-2.5 text-sm"
        >
          <span className="font-semibold text-foreground tabular-nums">
            Lectura: {formatGramsAsKg(readWeight.data.grams)} ({readWeight.data.grams} g)
          </span>
          <span className="font-mono text-xs text-muted-foreground">{readWeight.data.raw}</span>
        </div>
      ) : null}

      {savedBanner ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm font-medium text-emerald-900"
        >
          <Check className="size-4 shrink-0" aria-hidden />
          Configuración de báscula guardada.
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
          <Button
            type="button"
            variant="outline"
            disabled={driver === "manual" || readWeight.isPending || busy}
            onClick={() => readWeight.mutate()}
          >
            <Scale data-icon="inline-start" />
            {readWeight.isPending ? "Leyendo báscula…" : "Probar lectura"}
          </Button>

          <Button type="submit" disabled={busy}>
            <Save data-icon="inline-start" />
            {busy ? "Guardando…" : "Guardar báscula"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}
