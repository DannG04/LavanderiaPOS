import { Skeleton } from "@/components/ui/skeleton";
import { errorMessage } from "@/lib/errors";

import { AppShell } from "@/components/AppShell";
import { useAuthStatus } from "@/features/auth/api";
import { LoginScreen } from "@/features/auth/components/LoginScreen";
import { SetupAdminScreen } from "@/features/auth/components/SetupAdminScreen";
import { useAutoUpdateCheck } from "@/features/updates/useAutoUpdateCheck";

export default function App() {
  useAutoUpdateCheck();
  const status = useAuthStatus();

  if (status.isPending) {
    return (
      <div className="flex min-h-svh items-center justify-center bg-sidebar" aria-busy>
        <Skeleton className="h-80 w-full max-w-sm rounded-2xl" />
      </div>
    );
  }

  if (status.isError) {
    return (
      <div className="flex min-h-svh items-center justify-center p-6">
        <p role="alert" className="max-w-sm text-center text-destructive">
          {errorMessage(status.error)}
        </p>
      </div>
    );
  }

  const { needsSetup, user } = status.data;
  if (needsSetup) return <SetupAdminScreen />;
  if (!user) return <LoginScreen />;
  return <AppShell user={user} />;
}
