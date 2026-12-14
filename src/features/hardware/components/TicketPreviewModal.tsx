import { Check, Copy, Printer, X } from "lucide-react";
import { useEffect, useState } from "react";

import emblemLuzEstela from "@/assets/emblem-luz-estela.png";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { useHardwareUiActions, useTicketPreview } from "@/stores/hardwareUi";

import { TICKET_KIND_LABELS } from "../schemas";

/**
 * Thermal receipt preview modal displayed when printing with the `Mock` driver.
 */
export function TicketPreviewModal() {
  const preview = useTicketPreview();
  const { closePreview } = useHardwareUiActions();
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!preview) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") closePreview();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [preview, closePreview]);

  if (!preview) return null;

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(preview.preview);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard may be unavailable in restricted environments.
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
      onClick={closePreview}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="ticket-preview-title"
        onClick={(event) => event.stopPropagation()}
        className="flex max-h-[90svh] w-full max-w-lg flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Printer className="size-4" aria-hidden />
            </span>
            <div>
              <h2 id="ticket-preview-title" className="text-base font-semibold tracking-tight">
                Vista previa — {TICKET_KIND_LABELS[preview.kind]}
              </h2>
              <div className="mt-0.5 flex flex-wrap items-center gap-1.5">
                <Badge variant="secondary" className="text-[11px]">
                  Impresora simulada ({preview.paperWidthMm} mm)
                </Badge>
                {preview.folio ? (
                  <Badge variant="outline" className="text-[11px] tabular-nums">
                    {preview.folio}
                  </Badge>
                ) : null}
                {preview.reprint ? (
                  <Badge
                    variant="outline"
                    className="border-amber-300 bg-amber-50 text-[11px] text-amber-800"
                  >
                    Reimpresión
                  </Badge>
                ) : null}
              </div>
            </div>
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={closePreview}
            aria-label="Cerrar vista previa"
          >
            <X />
          </Button>
        </div>

        <div className="flex flex-1 justify-center overflow-auto bg-muted/40 p-5">
          <div
            className={cn(
              "h-fit rounded-lg border border-dashed border-border bg-white px-4 py-5 text-neutral-900 shadow-sm",
              preview.paperWidthMm === 58 ? "w-full max-w-[20rem]" : "w-full max-w-[27rem]",
            )}
          >
            <div className="mb-3 flex justify-center">
              <img
                src={emblemLuzEstela}
                alt="Logo Lavandería Luz Estela"
                className={cn(
                  "object-contain contrast-125 grayscale select-none",
                  preview.paperWidthMm === 58 ? "size-20" : "size-24",
                )}
              />
            </div>
            <pre className="overflow-x-auto font-mono text-xs leading-relaxed whitespace-pre">
              {preview.preview}
            </pre>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t bg-muted/20 px-5 py-3.5">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => {
              void handleCopy();
            }}
          >
            {copied ? <Check data-icon="inline-start" /> : <Copy data-icon="inline-start" />}
            {copied ? "Copiado" : "Copiar texto"}
          </Button>
          <Button type="button" size="sm" onClick={closePreview}>
            Cerrar
          </Button>
        </div>
      </div>
    </div>
  );
}
