import { Check, DoorOpen, Package, Printer, RefreshCw, Save, Settings } from "lucide-react";
import { type SubmitEvent, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { BackupSettingsCard } from "@/features/backup/components/BackupSettingsCard";
import { useInventory, useUpdateUnclaimedThreshold } from "@/features/inventory/api";
import { unclaimedThresholdFormSchema } from "@/features/inventory/schemas";
import { UpdateSettingsCard } from "@/features/updates/components/UpdateSettingsCard";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";

import {
  useOpenCashDrawer,
  usePrinterConfig,
  usePrintTestTicket,
  useSystemPrinters,
  useUpdatePrinterConfig,
} from "../api";
import { ScaleSettingsCard } from "./ScaleSettingsCard";
import {
  BUSINESS_ADDRESS_MAX,
  BUSINESS_NAME_MAX,
  BUSINESS_PHONE_MAX,
  NETWORK_HOST_MAX,
  type PaperWidthMm,
  PRINTER_DRIVER_DESCRIPTIONS,
  PRINTER_DRIVER_LABELS,
  PRINTER_NAME_MAX,
  type PrinterConfig,
  printerConfigFormSchema,
  type PrinterDriver,
  TICKET_FOOTER_MAX,
} from "../schemas";

const DRIVERS: readonly PrinterDriver[] = ["mock", "windows_raw", "network"];
const PAPER_WIDTHS: readonly PaperWidthMm[] = [80, 58];

interface FormErrors {
  businessName?: string;
  businessPhone?: string;
  businessAddress?: string;
  ticketFooter?: string;
  windowsPrinterName?: string;
  networkHost?: string;
  networkPort?: string;
}

export function HardwareSettingsScreen({ canEdit }: { canEdit: boolean }) {
  const configQuery = usePrinterConfig();

  return (
    <section className="flex min-w-0 flex-1 flex-col">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b bg-background px-6 py-4">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl font-semibold tracking-tight">Configuración</h1>
          <Badge variant="secondary">Hardware, respaldos y app</Badge>
        </div>
      </header>

      <div className="flex-1 overflow-auto p-6">
        {configQuery.isPending ? (
          <SettingsSkeleton />
        ) : configQuery.isError ? (
          <div
            role="alert"
            className="rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive"
          >
            {errorMessage(configQuery.error)}
          </div>
        ) : (
          <div className="mx-auto flex max-w-4xl flex-col gap-6">
            <UpdateSettingsCard />
            <PrinterSettingsForm initial={configQuery.data} canEdit={canEdit} />
            <ScaleSettingsCard canEdit={canEdit} />
            <BackupSettingsCard canEdit={canEdit} />
            <UnclaimedPolicyCard canEdit={canEdit} />
          </div>
        )}
      </div>
    </section>
  );
}

function PrinterSettingsForm({ initial, canEdit }: { initial: PrinterConfig; canEdit: boolean }) {
  const saveConfig = useUpdatePrinterConfig();
  const printTest = usePrintTestTicket();
  const openDrawer = useOpenCashDrawer();

  const [driver, setDriver] = useState<PrinterDriver>(initial.driver);
  const [windowsPrinterName, setWindowsPrinterName] = useState(initial.windowsPrinterName);
  const [networkHost, setNetworkHost] = useState(initial.networkHost);
  const [networkPort, setNetworkPort] = useState(String(initial.networkPort));
  const [paperWidthMm, setPaperWidthMm] = useState<PaperWidthMm>(initial.paperWidthMm);
  const [drawerOpenOnCash, setDrawerOpenOnCash] = useState(initial.drawerOpenOnCash);

  const [businessName, setBusinessName] = useState(initial.businessName);
  const [businessPhone, setBusinessPhone] = useState(initial.businessPhone);
  const [businessAddress, setBusinessAddress] = useState(initial.businessAddress);
  const [ticketFooter, setTicketFooter] = useState(initial.ticketFooter);

  const [errors, setErrors] = useState<FormErrors>({});
  const [savedBanner, setSavedBanner] = useState(false);

  const systemPrinters = useSystemPrinters(canEdit && driver === "windows_raw");
  const installedPrinters = systemPrinters.data ?? [];

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit) return;

    const parsed = printerConfigFormSchema.safeParse({
      businessName,
      businessPhone,
      businessAddress,
      ticketFooter,
      driver,
      windowsPrinterName,
      networkHost,
      networkPort,
      paperWidthMm,
      drawerOpenOnCash,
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
      onSuccess: () => setSavedBanner(true),
    });
  };

  const busy = saveConfig.isPending;

  return (
    <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-6">
      {!canEdit ? (
        <p className="rounded-xl border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Configuración en modo consulta. Solo un administrador puede modificar la impresora, el
          cajón y los datos del ticket.
        </p>
      ) : null}

      {/* Printer driver & connection */}
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2">
          <Printer className="size-4 text-primary" aria-hidden />
          <h2 className="text-base font-semibold tracking-tight">Impresora térmica (ESC/POS)</h2>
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
                  setErrors((prev) => ({
                    ...prev,
                    windowsPrinterName: undefined,
                    networkHost: undefined,
                    networkPort: undefined,
                  }));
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
                  {PRINTER_DRIVER_LABELS[item]}
                </span>
                <span className="text-xs leading-snug text-muted-foreground">
                  {PRINTER_DRIVER_DESCRIPTIONS[item]}
                </span>
              </button>
            );
          })}
        </div>

        {driver === "windows_raw" ? (
          <div className="flex flex-col gap-2 rounded-xl border bg-muted/20 p-4">
            <div className="flex items-center justify-between gap-2">
              <Label htmlFor="windows-printer-name">Nombre de impresora en Windows</Label>
              {canEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    void systemPrinters.refetch();
                  }}
                  disabled={systemPrinters.isFetching}
                >
                  <RefreshCw
                    data-icon="inline-start"
                    className={cn(systemPrinters.isFetching && "animate-spin")}
                  />
                  Detectar impresoras
                </Button>
              ) : null}
            </div>

            <Input
              id="windows-printer-name"
              maxLength={PRINTER_NAME_MAX}
              placeholder="Ej. EPSON TM-T20III Receipt"
              value={windowsPrinterName}
              onChange={(event) => {
                setWindowsPrinterName(event.target.value);
                setSavedBanner(false);
                setErrors((prev) => ({ ...prev, windowsPrinterName: undefined }));
              }}
              disabled={!canEdit || busy}
            />

            {installedPrinters.length > 0 && canEdit ? (
              <div className="flex flex-wrap gap-1.5 pt-1">
                {installedPrinters.map((name) => (
                  <button
                    key={name}
                    type="button"
                    onClick={() => {
                      setWindowsPrinterName(name);
                      setSavedBanner(false);
                      setErrors((prev) => ({ ...prev, windowsPrinterName: undefined }));
                    }}
                    className={cn(
                      "rounded-md border px-2.5 py-1 text-xs font-medium transition-colors",
                      windowsPrinterName === name
                        ? "border-primary bg-primary/10 text-primary"
                        : "border-border bg-background text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {name}
                  </button>
                ))}
              </div>
            ) : null}

            {errors.windowsPrinterName ? (
              <p role="alert" className="text-sm text-destructive">
                {errors.windowsPrinterName}
              </p>
            ) : null}
          </div>
        ) : null}

        {driver === "network" ? (
          <div className="grid grid-cols-1 gap-3 rounded-xl border bg-muted/20 p-4 sm:grid-cols-3">
            <div className="flex flex-col gap-1.5 sm:col-span-2">
              <Label htmlFor="network-printer-host">Dirección IP o host</Label>
              <Input
                id="network-printer-host"
                maxLength={NETWORK_HOST_MAX}
                placeholder="Ej. 192.168.1.50"
                value={networkHost}
                onChange={(event) => {
                  setNetworkHost(event.target.value);
                  setSavedBanner(false);
                  setErrors((prev) => ({ ...prev, networkHost: undefined }));
                }}
                disabled={!canEdit || busy}
              />
              {errors.networkHost ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.networkHost}
                </p>
              ) : null}
            </div>

            <div className="flex flex-col gap-1.5">
              <Label htmlFor="network-printer-port">Puerto TCP</Label>
              <Input
                id="network-printer-port"
                inputMode="numeric"
                placeholder="9100"
                value={networkPort}
                onChange={(event) => {
                  setNetworkPort(event.target.value);
                  setSavedBanner(false);
                  setErrors((prev) => ({ ...prev, networkPort: undefined }));
                }}
                className="tabular-nums"
                disabled={!canEdit || busy}
              />
              {errors.networkPort ? (
                <p role="alert" className="text-sm text-destructive">
                  {errors.networkPort}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-4 border-t pt-4">
          <div className="flex flex-col gap-1.5">
            <Label>Ancho del rollo de papel</Label>
            <div className="flex items-center gap-1 rounded-lg border bg-muted/40 p-0.5">
              {PAPER_WIDTHS.map((width) => (
                <button
                  key={width}
                  type="button"
                  disabled={!canEdit || busy}
                  onClick={() => {
                    setPaperWidthMm(width);
                    setSavedBanner(false);
                  }}
                  className={cn(
                    "h-8 rounded-md px-3 text-sm font-medium tabular-nums transition-colors",
                    paperWidthMm === width
                      ? "bg-card text-foreground shadow-xs"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {width} mm ({width === 80 ? "48 col" : "32 col"})
                </button>
              ))}
            </div>
          </div>

          <label className="flex cursor-pointer items-center gap-2.5 text-sm select-none">
            <input
              type="checkbox"
              checked={drawerOpenOnCash}
              onChange={(event) => {
                setDrawerOpenOnCash(event.target.checked);
                setSavedBanner(false);
              }}
              disabled={!canEdit || busy}
              className="size-4 rounded border-input accent-primary"
            />
            <span>Abrir cajón automáticamente al cobrar en efectivo</span>
          </label>
        </div>
      </div>

      {/* Receipt header/footer */}
      <div className="flex flex-col gap-4 rounded-xl border bg-card p-5">
        <div className="flex items-center gap-2">
          <Settings className="size-4 text-primary" aria-hidden />
          <h2 className="text-base font-semibold tracking-tight">Datos del negocio en el ticket</h2>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="business-name">Nombre del negocio</Label>
            <Input
              id="business-name"
              maxLength={BUSINESS_NAME_MAX}
              value={businessName}
              onChange={(event) => {
                setBusinessName(event.target.value);
                setSavedBanner(false);
                setErrors((prev) => ({ ...prev, businessName: undefined }));
              }}
              disabled={!canEdit || busy}
            />
            {errors.businessName ? (
              <p role="alert" className="text-sm text-destructive">
                {errors.businessName}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label htmlFor="business-phone">Teléfono (opcional)</Label>
            <Input
              id="business-phone"
              maxLength={BUSINESS_PHONE_MAX}
              placeholder="Ej. 55 1234 5678"
              value={businessPhone}
              onChange={(event) => {
                setBusinessPhone(event.target.value);
                setSavedBanner(false);
              }}
              disabled={!canEdit || busy}
            />
          </div>

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="business-address">Dirección (opcional)</Label>
            <Input
              id="business-address"
              maxLength={BUSINESS_ADDRESS_MAX}
              placeholder="Calle, número y colonia"
              value={businessAddress}
              onChange={(event) => {
                setBusinessAddress(event.target.value);
                setSavedBanner(false);
              }}
              disabled={!canEdit || busy}
            />
          </div>

          <div className="flex flex-col gap-1.5 sm:col-span-2">
            <Label htmlFor="ticket-footer">Pie de ticket</Label>
            <Input
              id="ticket-footer"
              maxLength={TICKET_FOOTER_MAX}
              placeholder="Ej. Gracias por su preferencia"
              value={ticketFooter}
              onChange={(event) => {
                setTicketFooter(event.target.value);
                setSavedBanner(false);
              }}
              disabled={!canEdit || busy}
            />
          </div>
        </div>
      </div>

      {saveConfig.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(saveConfig.error)}
        </p>
      ) : null}

      {printTest.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(printTest.error)}
        </p>
      ) : null}

      {openDrawer.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(openDrawer.error)}
        </p>
      ) : null}

      {savedBanner ? (
        <div
          role="status"
          className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50/70 px-4 py-2.5 text-sm font-medium text-emerald-900"
        >
          <Check className="size-4 shrink-0" aria-hidden />
          Configuración guardada correctamente.
        </div>
      ) : null}

      {canEdit ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/20 p-4">
          <div className="flex flex-wrap items-center gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => printTest.mutate()}
              disabled={printTest.isPending || busy}
            >
              <Printer data-icon="inline-start" />
              {printTest.isPending ? "Imprimiendo…" : "Imprimir ticket de prueba"}
            </Button>

            <Button
              type="button"
              variant="outline"
              onClick={() => openDrawer.mutate(undefined)}
              disabled={openDrawer.isPending || busy}
            >
              <DoorOpen data-icon="inline-start" />
              {openDrawer.isPending ? "Abriendo…" : "Probar cajón"}
            </Button>
          </div>

          <Button type="submit" size="lg" className="h-10" disabled={busy}>
            <Save data-icon="inline-start" />
            {busy ? "Guardando…" : "Guardar configuración"}
          </Button>
        </div>
      ) : null}
    </form>
  );
}

function UnclaimedPolicyCard({ canEdit }: { canEdit: boolean }) {
  const inventoryQuery = useInventory("");
  const updateThreshold = useUpdateUnclaimedThreshold();
  const currentDays = inventoryQuery.data?.thresholdDays;

  const [daysInput, setDaysInput] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);

  const displayValue = daysInput ?? (currentDays !== undefined ? String(currentDays) : "30");

  const handleSave = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!canEdit) return;
    const parsed = unclaimedThresholdFormSchema.safeParse(displayValue);
    if (!parsed.success) {
      setError(parsed.error.issues[0]?.message ?? "Valor inválido.");
      setSaved(false);
      return;
    }
    setError(null);
    updateThreshold.mutate(parsed.data, {
      onSuccess: (next) => {
        setDaysInput(String(next));
        setSaved(true);
      },
    });
  };

  return (
    <form
      onSubmit={handleSave}
      noValidate
      className="flex flex-col gap-4 rounded-xl border bg-card p-5"
    >
      <div className="flex items-center gap-2">
        <Package className="size-4 text-primary" aria-hidden />
        <h2 className="text-base font-semibold tracking-tight">Resguardo de prendas sin recoger</h2>
      </div>

      <p className="text-sm text-muted-foreground">
        Define cuántos días puede permanecer una orden <strong>Lista</strong> sin recoger antes de
        marcarse como <strong>Rezagada</strong> en Inventario.
      </p>

      <div className="flex flex-wrap items-end gap-3">
        <div className="flex w-48 flex-col gap-1.5">
          <Label htmlFor="unclaimed-threshold-days">Días límite de resguardo</Label>
          <Input
            id="unclaimed-threshold-days"
            inputMode="numeric"
            value={displayValue}
            onChange={(event) => {
              setDaysInput(event.target.value);
              setError(null);
              setSaved(false);
            }}
            className="h-9 tabular-nums"
            disabled={!canEdit || updateThreshold.isPending}
          />
        </div>

        {canEdit ? (
          <Button
            type="submit"
            variant="outline"
            className="h-9"
            disabled={updateThreshold.isPending}
          >
            <Save data-icon="inline-start" />
            {updateThreshold.isPending ? "Guardando…" : "Guardar plazo"}
          </Button>
        ) : null}
      </div>

      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : null}

      {updateThreshold.isError ? (
        <p role="alert" className="text-sm text-destructive">
          {errorMessage(updateThreshold.error)}
        </p>
      ) : null}

      {saved ? (
        <p role="status" className="flex items-center gap-1.5 text-sm font-medium text-emerald-700">
          <Check className="size-4" aria-hidden />
          Plazo de resguardo actualizado.
        </p>
      ) : null}
    </form>
  );
}

function SettingsSkeleton() {
  return (
    <div className="mx-auto flex max-w-4xl flex-col gap-6" aria-busy>
      <Skeleton className="h-56 w-full rounded-xl" />
      <Skeleton className="h-48 w-full rounded-xl" />
    </div>
  );
}
