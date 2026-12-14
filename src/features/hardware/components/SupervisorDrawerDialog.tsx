import { ShieldCheck, X } from "lucide-react";
import { useEffect, useState } from "react";

import { Button } from "@/components/ui/button";
import { useLoginUsers } from "@/features/auth/api";
import { PinPad } from "@/features/auth/components/PinPad";
import { errorMessage } from "@/lib/errors";
import { IpcError } from "@/lib/ipc";
import { cn } from "@/lib/utils";
import { useHardwareUiActions, useSupervisorDrawerOpen } from "@/stores/hardwareUi";

import { useOpenCashDrawer } from "../api";

/**
 * Supervisor PIN authorization modal shown when a cashier requests manual cash drawer opening.
 */
export function SupervisorDrawerDialog() {
  const open = useSupervisorDrawerOpen();
  const { closeSupervisorDrawer } = useHardwareUiActions();

  if (!open) return null;

  return <SupervisorDrawerDialogContent onClose={closeSupervisorDrawer} />;
}

function SupervisorDrawerDialogContent({ onClose }: { onClose: () => void }) {
  const usersQuery = useLoginUsers();
  const openDrawer = useOpenCashDrawer();

  const admins = (usersQuery.data ?? []).filter((user) => user.role === "admin");
  const [selectedAdminId, setSelectedAdminId] = useState<number | null>(null);
  const [pin, setPin] = useState("");
  const [invalidShake, setInvalidShake] = useState(false);

  const effectiveAdmin = admins.find((admin) => admin.id === selectedAdminId) ?? admins[0] ?? null;

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onClose]);

  const handleSubmit = (submittedPin: string) => {
    if (!effectiveAdmin) return;
    openDrawer.mutate(
      { supervisorId: effectiveAdmin.id, supervisorPin: submittedPin },
      {
        onSuccess: () => {
          setPin("");
          onClose();
        },
        onError: (err) => {
          if (err instanceof IpcError && err.kind === "invalid_credentials") {
            setPin("");
            setInvalidShake(true);
            window.setTimeout(() => setInvalidShake(false), 350);
          }
        },
      },
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-foreground/40 p-4 backdrop-blur-[1px]"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="supervisor-drawer-title"
        onClick={(event) => event.stopPropagation()}
        className="flex w-full max-w-md flex-col overflow-hidden rounded-2xl border bg-card shadow-xl"
      >
        <div className="flex items-center justify-between gap-3 border-b px-5 py-4">
          <div className="flex items-center gap-2.5">
            <span className="flex size-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <ShieldCheck className="size-4" aria-hidden />
            </span>
            <div>
              <h2 id="supervisor-drawer-title" className="text-base font-semibold tracking-tight">
                Autorización de supervisor
              </h2>
              <p className="text-xs text-muted-foreground">
                Ingresa el PIN de un administrador para abrir el cajón.
              </p>
            </div>
          </div>
          <Button
            type="button"
            variant="ghost"
            size="icon-sm"
            onClick={onClose}
            aria-label="Cerrar autorización"
          >
            <X />
          </Button>
        </div>

        <div className="flex flex-col items-center gap-5 p-5">
          {usersQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Cargando supervisores…</p>
          ) : admins.length === 0 ? (
            <p role="alert" className="text-sm text-destructive">
              No hay administradores activos disponibles.
            </p>
          ) : (
            <>
              {admins.length > 1 ? (
                <div className="flex flex-wrap justify-center gap-2">
                  {admins.map((admin) => (
                    <button
                      key={admin.id}
                      type="button"
                      onClick={() => {
                        setSelectedAdminId(admin.id);
                        setPin("");
                        openDrawer.reset();
                      }}
                      className={cn(
                        "rounded-lg border px-3 py-1.5 text-sm font-medium transition-colors",
                        effectiveAdmin?.id === admin.id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-border bg-background text-muted-foreground hover:text-foreground",
                      )}
                    >
                      {admin.name}
                    </button>
                  ))}
                </div>
              ) : effectiveAdmin ? (
                <p className="text-sm font-medium text-foreground">
                  Supervisor: {effectiveAdmin.name}
                </p>
              ) : null}

              <PinPad
                value={pin}
                onChange={(next) => {
                  setPin(next);
                  if (openDrawer.isError) openDrawer.reset();
                }}
                onSubmit={handleSubmit}
                label={`PIN de ${effectiveAdmin?.name ?? "supervisor"}`}
                submitLabel="Abrir"
                disabled={openDrawer.isPending || !effectiveAdmin}
                invalid={invalidShake}
              />
            </>
          )}

          {openDrawer.isError ? (
            <p role="alert" className="text-center text-sm text-destructive">
              {errorMessage(openDrawer.error)}
            </p>
          ) : null}
        </div>
      </div>
    </div>
  );
}
