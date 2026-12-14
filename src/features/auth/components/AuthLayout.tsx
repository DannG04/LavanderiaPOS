import type { ReactNode } from "react";

import logoLuzEstela from "@/assets/logo-luz-estela.png";

/** Full-screen frame for the setup and login screens. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <main className="flex min-h-svh flex-col items-center justify-center gap-6 bg-sidebar p-6">
      <div className="flex flex-col items-center gap-1.5 text-center">
        <img
          src={logoLuzEstela}
          alt="Lavandería Luz Estela"
          className="h-32 w-auto object-contain select-none"
        />
        <p className="text-xs font-medium tracking-wide text-primary">
          Recolección y entregas a domicilio · 951 248-75-99
        </p>
      </div>
      <div className="w-full max-w-sm rounded-2xl bg-card p-8 shadow-[0_1px_2px_oklch(0.3_0.03_240/0.06),0_12px_32px_-12px_oklch(0.3_0.04_240/0.22)]">
        {children}
      </div>
    </main>
  );
}
