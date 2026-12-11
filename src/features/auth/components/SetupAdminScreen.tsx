import { type ComponentProps, type SubmitEvent, useState } from "react";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { errorMessage } from "@/lib/errors";

import { useCreateInitialAdmin } from "../api";
import { PIN_MAX_LENGTH, type SetupAdminInput, setupAdminSchema } from "../schemas";
import { AuthLayout } from "./AuthLayout";

type FieldErrors = Partial<Record<keyof SetupAdminInput, string>>;

/** First run: creates the administrator account. */
export function SetupAdminScreen() {
  const createAdmin = useCreateInitialAdmin();
  const [values, setValues] = useState<SetupAdminInput>({ name: "", pin: "", confirmPin: "" });
  const [errors, setErrors] = useState<FieldErrors>({});

  const update = (field: keyof SetupAdminInput) => (value: string) => {
    setValues((prev) => ({ ...prev, [field]: value }));
    setErrors((prev) => ({ ...prev, [field]: undefined }));
  };

  const handleSubmit = (event: SubmitEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = setupAdminSchema.safeParse(values);
    if (!parsed.success) {
      const next: FieldErrors = {};
      for (const issue of parsed.error.issues) {
        const field = issue.path[0];
        if (typeof field === "string" && field in values) {
          next[field as keyof SetupAdminInput] ??= issue.message;
        }
      }
      setErrors(next);
      return;
    }
    createAdmin.mutate({ name: parsed.data.name, pin: parsed.data.pin });
  };

  return (
    <AuthLayout>
      <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-5">
        <div className="flex flex-col gap-1.5">
          <h1 className="text-xl font-semibold tracking-tight">Crea el administrador</h1>
          <p className="text-sm text-muted-foreground">
            Esta cuenta podrá configurar el negocio y dar de alta a los cajeros.
          </p>
        </div>

        <Field
          id="name"
          label="Nombre"
          autoComplete="name"
          value={values.name}
          onChange={update("name")}
          error={errors.name}
          autoFocus
        />
        <Field
          id="pin"
          label="PIN (4 a 6 dígitos)"
          type="password"
          inputMode="numeric"
          maxLength={PIN_MAX_LENGTH}
          autoComplete="new-password"
          value={values.pin}
          onChange={update("pin")}
          error={errors.pin}
        />
        <Field
          id="confirmPin"
          label="Confirma el PIN"
          type="password"
          inputMode="numeric"
          maxLength={PIN_MAX_LENGTH}
          autoComplete="new-password"
          value={values.confirmPin}
          onChange={update("confirmPin")}
          error={errors.confirmPin}
        />

        {createAdmin.isError ? (
          <p role="alert" className="text-sm text-destructive">
            {errorMessage(createAdmin.error)}
          </p>
        ) : null}

        <Button type="submit" size="lg" className="h-11" disabled={createAdmin.isPending}>
          {createAdmin.isPending ? "Creando…" : "Crear y entrar"}
        </Button>
      </form>
    </AuthLayout>
  );
}

type FieldProps = Omit<ComponentProps<typeof Input>, "onChange" | "value"> & {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  error: string | undefined;
};

function Field({ id, label, value, onChange, error, ...inputProps }: FieldProps) {
  const errorId = `${id}-error`;
  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        name={id}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        aria-invalid={error ? true : undefined}
        aria-describedby={error ? errorId : undefined}
        className="h-11"
        {...inputProps}
      />
      {error ? (
        <p id={errorId} className="text-sm text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
