import { z } from "zod";

export const PIN_MIN_LENGTH = 4;
export const PIN_MAX_LENGTH = 6;

export const roleSchema = z.enum(["admin", "cashier"]);
export type Role = z.infer<typeof roleSchema>;

export const userSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  role: roleSchema,
});
export type User = z.infer<typeof userSchema>;

export const authStatusSchema = z.object({
  needsSetup: z.boolean(),
  user: userSchema.nullable(),
});
export type AuthStatus = z.infer<typeof authStatusSchema>;

export const pinSchema = z
  .string()
  .regex(/^\d{4,6}$/, { error: "El PIN debe tener de 4 a 6 dígitos." });

export const nameSchema = z
  .string()
  .trim()
  .min(1, { error: "Escribe un nombre." })
  .max(50, { error: "Máximo 50 caracteres." });

export const setupAdminSchema = z
  .object({
    name: nameSchema,
    pin: pinSchema,
    confirmPin: z.string(),
  })
  .refine((data) => data.pin === data.confirmPin, {
    error: "Los PIN no coinciden.",
    path: ["confirmPin"],
  });
export type SetupAdminInput = z.input<typeof setupAdminSchema>;

export const ROLE_LABELS: Record<Role, string> = {
  admin: "Administrador",
  cashier: "Cajero",
};
