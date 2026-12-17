import { z } from "zod";

export const CUSTOMER_NAME_MAX = 80;
export const CUSTOMER_PHONE_MAX = 25;
export const CUSTOMER_NOTES_MAX = 500;

export const customerSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  phone: z.string(),
  notes: z.string(),
  active: z.boolean(),
  pendingBalanceCents: z.number().int().nonnegative().default(0),
  unpaidOrdersCount: z.number().int().nonnegative().default(0),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Customer = z.infer<typeof customerSchema>;

export const customerFormSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: "Escribe el nombre del cliente." })
    .max(CUSTOMER_NAME_MAX, { error: `Máximo ${CUSTOMER_NAME_MAX} caracteres.` }),
  phone: z
    .string()
    .trim()
    .max(CUSTOMER_PHONE_MAX, { error: `Máximo ${CUSTOMER_PHONE_MAX} caracteres.` }),
  notes: z
    .string()
    .trim()
    .max(CUSTOMER_NOTES_MAX, { error: `Máximo ${CUSTOMER_NOTES_MAX} caracteres.` }),
});
export type CustomerFormInput = z.input<typeof customerFormSchema>;
export type CustomerPayload = z.infer<typeof customerFormSchema>;
