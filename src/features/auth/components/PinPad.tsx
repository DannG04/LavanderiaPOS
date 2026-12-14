import { Delete } from "lucide-react";
import { type ComponentProps, useEffect, useEffectEvent } from "react";

import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

import { PIN_MAX_LENGTH, PIN_MIN_LENGTH } from "../schemas";

const DIGITS = ["1", "2", "3", "4", "5", "6", "7", "8", "9"] as const;

type PinPadProps = {
  value: string;
  onChange: (value: string) => void;
  onSubmit: (pin: string) => void;
  /** Accessible name of the PIN display, e.g. "PIN de Ana". */
  label: string;
  submitLabel?: string;
  disabled?: boolean;
  invalid?: boolean;
};

function isEditableTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLElement &&
    (target.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(target.tagName))
  );
}

/** Touch-friendly numeric keypad that also accepts the physical keyboard. */
export function PinPad({
  value,
  onChange,
  onSubmit,
  label,
  submitLabel = "Entrar",
  disabled = false,
  invalid = false,
}: PinPadProps) {
  const canSubmit = !disabled && value.length >= PIN_MIN_LENGTH;

  const append = (digit: string) => {
    if (!disabled && value.length < PIN_MAX_LENGTH) onChange(value + digit);
  };
  const removeLast = () => {
    if (!disabled && value.length > 0) onChange(value.slice(0, -1));
  };
  const submit = () => {
    if (canSubmit) onSubmit(value);
  };

  const onKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (disabled || event.repeat || isEditableTarget(event.target)) return;
    if (/^\d$/.test(event.key)) {
      append(event.key);
    } else if (event.key === "Backspace") {
      removeLast();
    } else if (event.key === "Enter") {
      // Let a focused keypad button handle its own Enter activation.
      if (event.target instanceof HTMLButtonElement) return;
      submit();
    } else {
      return;
    }
    event.preventDefault();
  });

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  return (
    <div className="flex flex-col items-center gap-6">
      <div
        role="status"
        aria-label={`${label}: ${value.length} de ${PIN_MAX_LENGTH} dígitos`}
        className={cn("flex h-6 items-center gap-3", invalid && "animate-shake")}
      >
        {Array.from({ length: PIN_MAX_LENGTH }, (_, index) => (
          <span
            key={index}
            aria-hidden
            className={cn(
              "size-3.5 rounded-full border-2 transition-colors duration-150",
              index < value.length
                ? invalid
                  ? "border-destructive bg-destructive"
                  : "border-primary bg-primary"
                : index < PIN_MIN_LENGTH
                  ? "border-foreground/30"
                  : "border-foreground/15",
            )}
          />
        ))}
      </div>

      <div className="grid grid-cols-3 gap-3">
        {DIGITS.map((digit) => (
          <KeypadButton key={digit} onClick={() => append(digit)} disabled={disabled}>
            {digit}
          </KeypadButton>
        ))}
        <KeypadButton
          onClick={removeLast}
          disabled={disabled || value.length === 0}
          aria-label="Borrar"
          variant="ghost"
        >
          <Delete className="size-6" />
        </KeypadButton>
        <KeypadButton onClick={() => append("0")} disabled={disabled}>
          0
        </KeypadButton>
        <KeypadButton
          onClick={submit}
          disabled={!canSubmit}
          variant="default"
          className="text-base font-semibold"
        >
          {submitLabel}
        </KeypadButton>
      </div>
    </div>
  );
}

function KeypadButton({ className, variant = "outline", ...props }: ComponentProps<typeof Button>) {
  return (
    <Button
      type="button"
      variant={variant}
      className={cn("h-16 w-20 rounded-xl text-2xl font-medium tabular-nums", className)}
      {...props}
    />
  );
}
