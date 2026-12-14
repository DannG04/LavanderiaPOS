import { Printer, Tag, X } from "lucide-react";
import { type SubmitEvent, useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";
import { IpcError } from "@/lib/ipc";
import { cn } from "@/lib/utils";

import { useReprintOrderTicketByFolio } from "../api";
import { type OrderTicketKind, reprintFolioFormSchema } from "../schemas";

interface ReprintByFolioDialogProps {
  open: boolean;
  onClose: () => void;
}

export function ReprintByFolioDialog({ open, onClose }: ReprintByFolioDialogProps) {
  if (!open) return null;
  return <ReprintByFolioDialogContent onClose={onClose} />;
}

function ReprintByFolioDialogContent({ onClose }: { onClose: () => void }) {
  const reprint = useReprintOrderTicketByFolio();
  const [folio, setFolio] = useState("");
  const [kind, setKind] = useState<OrderTicketKind>("customer");
  const [fieldError, setFieldError] = useState<string | null>(null);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = reprintFolioFormSchema.safeParse({ folio, kind });
    if (!parsed.success) {
      setFieldError(parsed.error.issues[0]?.message ?? "Folio inválido.");
      return;
    }

    setFieldError(null);
    reprint.mutate(parsed.data, {
      onSuccess: () => onClose(),
    });
  };

  const apiError = reprint.isError
    ? reprint.error instanceof IpcError && reprint.error.kind === "not_found"
      ? "No se encontró la orden"
      : errorMessage(reprint.error)
    : null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="reprint-folio-title"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Printer className="size-4" aria-hidden />
            </span>
            <div>
              <h2 id="reprint-folio-title" className="text-base font-semibold tracking-tight">
                Reimprimir por folio
              </h2>
              <p className="text-xs text-muted-foreground">
                Escribe el folio completo (ej. ORD-0001) o solo el número.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Cerrar reimpresión"
          >
            <X />
          </Button>
        </div>

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4 p-5">
          <div className="flex flex-col gap-1.5">
            <Label htmlFor="reprint-folio-input">Folio de la orden</Label>
            <Input
              id="reprint-folio-input"
              autoFocus
              placeholder="Ej. ORD-0001 o 1"
              value={folio}
              onChange={(event) => {
                setFolio(event.target.value);
                setFieldError(null);
                if (reprint.isError) reprint.reset();
              }}
              className="h-10 uppercase tabular-nums"
              disabled={reprint.isPending}
            />
            {fieldError ? (
              <p role="alert" className="text-sm text-destructive">
                {fieldError}
              </p>
            ) : null}
          </div>

          <div className="flex flex-col gap-1.5">
            <Label>Tipo de ticket</Label>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setKind("customer")}
                disabled={reprint.isPending}
                className={cn(
                  "flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                  kind === "customer"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Printer className="size-4" aria-hidden />
                Ticket cliente
              </button>
              <button
                type="button"
                onClick={() => setKind("bag")}
                disabled={reprint.isPending}
                className={cn(
                  "flex h-10 items-center justify-center gap-2 rounded-lg border text-sm font-medium transition-colors",
                  kind === "bag"
                    ? "border-primary bg-primary/10 text-primary"
                    : "border-border bg-background text-muted-foreground hover:text-foreground",
                )}
              >
                <Tag className="size-4" aria-hidden />
                Etiqueta bolsa
              </button>
            </div>
          </div>

          {apiError ? (
            <p
              role="alert"
              className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive"
            >
              {apiError}
            </p>
          ) : null}

          <div className="flex items-center justify-end gap-2 pt-1">
            <Button type="button" variant="outline" onClick={onClose} disabled={reprint.isPending}>
              Cancelar
            </Button>
            <Button type="submit" disabled={reprint.isPending}>
              <Printer data-icon="inline-start" />
              {reprint.isPending ? "Reimprimiendo…" : "Reimprimir"}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
