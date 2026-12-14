import { Banknote, Coins, RotateCcw } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCents } from "@/lib/money";

import { calculateDenominationsTotalCents, MXN_DENOMINATIONS } from "../schemas";

interface DenominationCalculatorProps {
  counts: Record<string, number>;
  onChange: (next: Record<string, number>) => void;
  disabled?: boolean;
}

const BILLS = MXN_DENOMINATIONS.filter((d) => d.kind === "bill");
const COINS = MXN_DENOMINATIONS.filter((d) => d.kind === "coin");

export function DenominationCalculator({
  counts,
  onChange,
  disabled = false,
}: DenominationCalculatorProps) {
  const totalCents = calculateDenominationsTotalCents(counts);

  const handleCountChange = (key: string, raw: string) => {
    const cleaned = raw.replace(/\D/g, "");
    if (cleaned === "") {
      onChange(Object.fromEntries(Object.entries(counts).filter(([k]) => k !== key)));
      return;
    }
    const parsed = Number.parseInt(cleaned, 10);
    if (!Number.isSafeInteger(parsed) || parsed < 0 || parsed > 10_000) return;
    onChange({ ...counts, [key]: parsed });
  };

  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-muted/20 p-3.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-medium text-muted-foreground">
          Conteo por denominaciones (MXN)
        </span>
        <Button
          type="button"
          variant="ghost"
          size="xs"
          disabled={disabled || totalCents === 0}
          onClick={() => onChange({})}
        >
          <RotateCcw data-icon="inline-start" />
          Limpiar
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground/80">
            <Banknote className="size-3.5 text-primary" aria-hidden />
            Billetes
          </div>
          {BILLS.map((denom) => {
            const qty = counts[denom.key] ?? 0;
            return (
              <div key={denom.key} className="grid grid-cols-[4rem_4.5rem_1fr] items-center gap-2">
                <label
                  htmlFor={`denom-${denom.key}`}
                  className="text-xs font-medium text-foreground tabular-nums"
                >
                  {denom.label}
                </label>
                <Input
                  id={`denom-${denom.key}`}
                  type="text"
                  inputMode="numeric"
                  aria-label={`Cantidad de billetes de ${denom.label}`}
                  value={qty > 0 ? String(qty) : ""}
                  onChange={(event) => handleCountChange(denom.key, event.target.value)}
                  placeholder="0"
                  disabled={disabled}
                  className="h-7 px-2 text-right text-xs tabular-nums"
                />
                <span className="text-right text-xs text-muted-foreground tabular-nums">
                  {formatCents(qty * denom.cents)}
                </span>
              </div>
            );
          })}
        </div>

        <div className="flex flex-col gap-1.5">
          <div className="flex items-center gap-1.5 text-xs font-medium text-foreground/80">
            <Coins className="size-3.5 text-primary" aria-hidden />
            Monedas
          </div>
          {COINS.map((denom) => {
            const qty = counts[denom.key] ?? 0;
            return (
              <div key={denom.key} className="grid grid-cols-[4rem_4.5rem_1fr] items-center gap-2">
                <label
                  htmlFor={`denom-${denom.key}`}
                  className="text-xs font-medium text-foreground tabular-nums"
                >
                  {denom.label}
                </label>
                <Input
                  id={`denom-${denom.key}`}
                  type="text"
                  inputMode="numeric"
                  aria-label={`Cantidad de monedas de ${denom.label}`}
                  value={qty > 0 ? String(qty) : ""}
                  onChange={(event) => handleCountChange(denom.key, event.target.value)}
                  placeholder="0"
                  disabled={disabled}
                  className="h-7 px-2 text-right text-xs tabular-nums"
                />
                <span className="text-right text-xs text-muted-foreground tabular-nums">
                  {formatCents(qty * denom.cents)}
                </span>
              </div>
            );
          })}
        </div>
      </div>

      <div className="flex items-center justify-between border-t pt-2.5 text-xs font-semibold">
        <span className="text-muted-foreground">Total calculado</span>
        <span className="text-sm text-foreground tabular-nums">{formatCents(totalCents)}</span>
      </div>
    </div>
  );
}
