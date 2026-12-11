import { z } from "zod";

import { parsePesosToCents } from "@/lib/money";

export const SERVICE_NAME_MAX = 80;

export const pricingTypeSchema = z.enum(["kg", "piece"]);
export type PricingType = z.infer<typeof pricingTypeSchema>;

export const PRICING_TYPE_LABELS: Record<PricingType, string> = {
  kg: "Por kilo",
  piece: "Por pieza",
};

export const PRICING_UNIT_SHORT: Record<PricingType, string> = {
  kg: "kg",
  piece: "pza",
};

export const serviceSchema = z.object({
  id: z.number().int(),
  name: z.string(),
  pricingType: pricingTypeSchema,
  priceCents: z.number().int().positive(),
  active: z.boolean(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type Service = z.infer<typeof serviceSchema>;

export const serviceFormSchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(1, { error: "Escribe el nombre del servicio." })
      .max(SERVICE_NAME_MAX, { error: `Máximo ${SERVICE_NAME_MAX} caracteres.` }),
    pricingType: pricingTypeSchema,
    price: z.string().trim().min(1, { error: "Escribe un precio." }),
  })
  .superRefine((data, ctx) => {
    if (data.price.length > 0 && parsePesosToCents(data.price) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["price"],
        message: "Escribe un precio válido mayor a $0.00 (máximo 2 decimales).",
      });
    }
  })
  .transform((data) => ({
    name: data.name,
    pricingType: data.pricingType,
    priceCents: parsePesosToCents(data.price) ?? 0,
  }));

export type ServiceFormInput = z.input<typeof serviceFormSchema>;
export type ServicePayload = z.infer<typeof serviceFormSchema>;
