import {
  AlertTriangle,
  BarChart3,
  CheckCircle2,
  ClipboardList,
  DoorOpen,
  LogOut,
  Package,
  Settings,
  Sparkles,
  Users,
  Wallet,
  X,
} from "lucide-react";

import emblemLuzEstela from "@/assets/emblem-luz-estela.png";
import { Button } from "@/components/ui/button";
import { useLogout } from "@/features/auth/api";
import { ROLE_LABELS, type User } from "@/features/auth/schemas";
import { useCashRegisterState } from "@/features/cash/api";
import { CashScreen } from "@/features/cash/components/CashScreen";
import { OpenCashRegisterDialog } from "@/features/cash/components/OpenCashRegisterDialog";
import { CustomersScreen } from "@/features/customers/components/CustomersScreen";
import { useOpenCashDrawer } from "@/features/hardware/api";
import { HardwareSettingsScreen } from "@/features/hardware/components/HardwareSettingsScreen";
import { SupervisorDrawerDialog } from "@/features/hardware/components/SupervisorDrawerDialog";
import { TicketPreviewModal } from "@/features/hardware/components/TicketPreviewModal";
import { InventoryScreen } from "@/features/inventory/components/InventoryScreen";
import { OrdersScreen } from "@/features/orders/components/OrdersScreen";
import { ReportsScreen } from "@/features/reports/components/ReportsScreen";
import { ServicesScreen } from "@/features/services/components/ServicesScreen";
import { UpdateBanner } from "@/features/updates/components/UpdateBanner";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { useCashUiActions } from "@/stores/cashUi";
import { useHardwareNotice, useHardwareUiActions } from "@/stores/hardwareUi";
import { type AppSection, useActiveSection, useNavigationActions } from "@/stores/navigation";
import { useAvailableUpdate } from "@/stores/updater";

const NAV_ITEMS: ReadonlyArray<{
  id: AppSection;
  label: string;
  icon: typeof Users;
}> = [
  { id: "orders", label: "Órdenes", icon: ClipboardList },
  { id: "cash", label: "Caja", icon: Wallet },
  { id: "inventory", label: "Inventario", icon: Package },
  { id: "customers", label: "Clientes", icon: Users },
  { id: "services", label: "Servicios", icon: Sparkles },
  { id: "reports", label: "Reportes", icon: BarChart3 },
  { id: "settings", label: "Configuración", icon: Settings },
];

/** Authenticated POS workspace with persistent sidebar navigation. */
export function AppShell({ user }: { user: User }) {
  const activeSection = useActiveSection();
  const { setSection, reset } = useNavigationActions();
  const hardwareNotice = useHardwareNotice();
  const hardwareActions = useHardwareUiActions();
  const cashUiActions = useCashUiActions();
  const cashStateQuery = useCashRegisterState();
  const availableUpdate = useAvailableUpdate();
  const logout = useLogout();
  const openDrawer = useOpenCashDrawer();

  const handleLogout = () => {
    logout.mutate(undefined, {
      onSuccess: () => {
        reset();
        hardwareActions.reset();
        cashUiActions.reset();
      },
    });
  };

  const handleOpenDrawer = () => {
    if (user.role === "admin") {
      openDrawer.mutate(undefined);
    } else {
      hardwareActions.openSupervisorDrawer();
    }
  };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <aside className="flex w-60 shrink-0 flex-col border-r bg-sidebar">
        <div className="flex shrink-0 items-center gap-2.5 border-b border-sidebar-border px-3.5 py-3">
          <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-primary/20 bg-white p-0.5 shadow-xs">
            <img
              src={emblemLuzEstela}
              alt="Lavandería Luz Estela"
              className="size-full object-contain select-none"
            />
          </span>
          <div className="flex min-w-0 flex-col leading-tight">
            <span className="text-sm font-semibold tracking-tight text-sidebar-foreground">
              Lavandería Luz Estela
            </span>
            <span className="text-[11px] font-medium text-primary tabular-nums">
              Tel. 951 248-75-99
            </span>
          </div>
        </div>

        <nav
          aria-label="Secciones"
          className="flex min-h-0 flex-1 flex-col gap-1 overflow-y-auto p-3"
        >
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                aria-current={active ? "page" : undefined}
                onClick={() => setSection(item.id)}
                className={cn(
                  "flex h-10 items-center gap-2.5 rounded-lg px-3 text-sm font-medium transition-colors duration-150 outline-none focus-visible:ring-3 focus-visible:ring-sidebar-ring/50",
                  active
                    ? "bg-sidebar-primary text-sidebar-primary-foreground"
                    : "text-sidebar-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                )}
              >
                <Icon className="size-4 shrink-0" aria-hidden />
                <span className="flex-1 text-left">{item.label}</span>
                {item.id === "cash" && cashStateQuery.data && !cashStateQuery.data.isOpen ? (
                  <span className="rounded-full bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-900">
                    Cerrada
                  </span>
                ) : null}
                {item.id === "settings" && availableUpdate ? (
                  <span className="rounded-full bg-primary/15 px-1.5 py-0.5 text-[10px] font-semibold text-primary">
                    Nueva
                  </span>
                ) : null}
              </button>
            );
          })}
        </nav>

        <div className="flex shrink-0 flex-col gap-2.5 border-t border-sidebar-border p-3">
          <Button
            type="button"
            variant="secondary"
            size="sm"
            className="w-full justify-start"
            onClick={handleOpenDrawer}
            disabled={openDrawer.isPending}
          >
            <DoorOpen data-icon="inline-start" />
            {openDrawer.isPending ? "Abriendo cajón…" : "Abrir cajón"}
          </Button>

          {openDrawer.isError ? (
            <p role="alert" className="px-1 text-xs text-destructive">
              {errorMessage(openDrawer.error)}
            </p>
          ) : null}

          <div className="flex items-center gap-2.5 border-t border-sidebar-border px-1 pt-2.5">
            <span
              aria-hidden
              className="flex size-8 shrink-0 items-center justify-center rounded-full bg-primary/10 text-sm font-semibold text-primary"
            >
              {user.name.trim().charAt(0).toUpperCase()}
            </span>
            <div className="flex min-w-0 flex-col leading-tight">
              <span className="truncate text-sm font-medium text-sidebar-foreground">
                {user.name}
              </span>
              <span className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</span>
            </div>
          </div>

          {logout.isError ? (
            <p role="alert" className="px-1 text-xs text-destructive">
              {errorMessage(logout.error)}
            </p>
          ) : null}

          <Button
            variant="outline"
            size="sm"
            className="w-full justify-start"
            onClick={handleLogout}
            disabled={logout.isPending}
          >
            <LogOut data-icon="inline-start" />
            Cerrar sesión
          </Button>
        </div>
      </aside>

      <main className="relative flex min-w-0 flex-1 flex-col overflow-hidden">
        <UpdateBanner />
        <div className="flex min-h-0 min-w-0 flex-1 overflow-hidden">
          {activeSection === "orders" ? (
            <OrdersScreen />
          ) : activeSection === "cash" ? (
            <CashScreen canViewHistory={user.role === "admin"} />
          ) : activeSection === "inventory" ? (
            <InventoryScreen canDispose={user.role === "admin"} />
          ) : activeSection === "customers" ? (
            <CustomersScreen />
          ) : activeSection === "services" ? (
            <ServicesScreen canEdit={user.role === "admin"} />
          ) : activeSection === "reports" ? (
            <ReportsScreen />
          ) : (
            <HardwareSettingsScreen canEdit={user.role === "admin"} />
          )}
        </div>

        {hardwareNotice ? (
          <div
            role="status"
            className={cn(
              "fixed right-5 bottom-5 z-40 flex max-w-md items-center gap-2.5 rounded-xl border px-4 py-3 text-sm shadow-lg",
              hardwareNotice.tone === "success"
                ? "border-emerald-200 bg-emerald-50 text-emerald-950"
                : "border-amber-200 bg-amber-50 text-amber-950",
            )}
          >
            {hardwareNotice.tone === "success" ? (
              <CheckCircle2 className="size-4 shrink-0 text-emerald-700" aria-hidden />
            ) : (
              <AlertTriangle className="size-4 shrink-0 text-amber-700" aria-hidden />
            )}
            <span className="flex-1">{hardwareNotice.message}</span>
            <Button
              type="button"
              variant="ghost"
              size="icon-sm"
              aria-label="Cerrar aviso"
              onClick={hardwareActions.clearNotice}
            >
              <X className="size-3.5" />
            </Button>
          </div>
        ) : null}
      </main>

      <TicketPreviewModal />
      <SupervisorDrawerDialog />
      <OpenCashRegisterDialog />
    </div>
  );
}
