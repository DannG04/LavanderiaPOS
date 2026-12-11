import { Shirt } from "lucide-react";
import type { ReactNode } from "react";

/** Full-screen frame for the setup and login screens. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-8 bg-sidebar p-6">
      <div className="flex items-center gap-2.5 text-foreground">
        <span className="flex size-9 items-center justify-center rounded-xl bg-primary text-primary-foreground">
          <Shirt className="size-5" aria-hidden />
        </span>
        <span className="text-lg font-semibold tracking-tight">Lavandería POS</span>
      </div>
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-[0_1px_2px_oklch(0.3_0.03_220/0.06),0_12px_32px_-12px_oklch(0.3_0.03_220/0.22)]">
        {children}
      </div>
    </main>
  );
}
