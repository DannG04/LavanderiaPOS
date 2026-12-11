import { LogOut, Shirt, Sparkles, Users } from "lucide-react";

import { Button } from "@/components/ui/button";
import { useLogout } from "@/features/auth/api";
import { ROLE_LABELS, type User } from "@/features/auth/schemas";
import { CustomersScreen } from "@/features/customers/components/CustomersScreen";
import { ServicesScreen } from "@/features/services/components/ServicesScreen";
import { errorMessage } from "@/lib/errors";
import { cn } from "@/lib/utils";
import { type AppSection, useActiveSection, useNavigationActions } from "@/stores/navigation";

const NAV_ITEMS: ReadonlyArray<{
  id: AppSection;
  label: string;
  icon: typeof Users;
}> = [
  { id: "customers", label: "Clientes", icon: Users },
  { id: "services", label: "Servicios", icon: Sparkles },
];

/** Authenticated POS workspace with persistent sidebar navigation. */
export function AppShell({ user }: { user: User }) {
  const activeSection = useActiveSection();
  const { setSection, reset } = useNavigationActions();
  const logout = useLogout();

  const handleLogout = () => {
    logout.mutate(undefined, { onSuccess: () => reset() });
  };

  return (
    <div className="flex h-svh overflow-hidden bg-background">
      <aside className="flex w-56 shrink-0 flex-col border-r bg-sidebar">
        <div className="flex h-14 items-center gap-2.5 border-b border-sidebar-border px-4">
          <span className="flex size-8 items-center justify-center rounded-lg bg-sidebar-primary text-sidebar-primary-foreground">
            <Shirt className="size-4" aria-hidden />
          </span>
          <span className="font-semibold tracking-tight text-sidebar-foreground">
            Lavandería POS
          </span>
        </div>

        <nav aria-label="Secciones" className="flex flex-1 flex-col gap-1 p-3">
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
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="flex flex-col gap-3 border-t border-sidebar-border p-3">
          <div className="flex items-center gap-2.5 px-1">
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

      <main className="flex min-w-0 flex-1 overflow-hidden">
        {activeSection === "customers" ? (
          <CustomersScreen />
        ) : (
          <ServicesScreen canEdit={user.role === "admin"} />
        )}
      </main>
    </div>
  );
}
