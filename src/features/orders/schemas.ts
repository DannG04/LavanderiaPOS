import { z } from "zod";

import { drawerStatusSchema } from "@/features/hardware/schemas";
import { pricingTypeSchema, type PricingType } from "@/features/services/schemas";
import { localDateTimeInputToIso } from "@/lib/dates";
import { parsePesosToCents } from "@/lib/money";
import { formatGramsAsKg } from "@/lib/weight";

export const ORDER_NOTES_MAX = 500;
export const MAX_ORDER_ITEMS = 100;
export const MAX_PIECE_QUANTITY = 10_000;

export const orderStatusSchema = z.enum(["received", "in_progress", "ready", "delivered"]);
export type OrderStatus = z.infer<typeof orderStatusSchema>;

export const ORDER_STATUS_SEQUENCE: readonly OrderStatus[] = [
  "received",
  "in_progress",
  "ready",
  "delivered",
];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  received: "Recibida",
  in_progress: "En proceso",
  ready: "Lista",
  delivered: "Entregada",
};

export const NEXT_ORDER_STATUS: Record<OrderStatus, OrderStatus | null> = {
  received: "in_progress",
  in_progress: "ready",
  ready: "delivered",
  delivered: null,
};

export const NEXT_STATUS_ACTION_LABELS: Record<Exclude<OrderStatus, "delivered">, string> = {
  received: "Pasar a En proceso",
  in_progress: "Marcar como Lista",
  ready: "Marcar como Entregada",
};

export const paymentMethodSchema = z.enum(["cash", "card", "transfer"]);
export type PaymentMethod = z.infer<typeof paymentMethodSchema>;

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  cash: "Efectivo",
  card: "Tarjeta",
  transfer: "Transferencia",
};

export const orderSummarySchema = z.object({
  id: z.number().int().positive(),
  folio: z.string(),
  customerId: z.number().int().positive(),
  customerName: z.string(),
  customerPhone: z.string(),
  status: orderStatusSchema,
  totalCents: z.number().int().positive(),
  paidCents: z.number().int().nonnegative(),
  balanceCents: z.number().int().nonnegative(),
  itemCount: z.number().int().positive(),
  dueAt: z.string().nullable(),
  notes: z.string(),
  createdByName: z.string(),
  createdAt: z.string(),
  updatedAt: z.string(),
});
export type OrderSummary = z.infer<typeof orderSummarySchema>;

export const orderItemSchema = z.object({
  id: z.number().int().positive(),
  serviceId: z.number().int().positive(),
  serviceName: z.string(),
  pricingType: pricingTypeSchema,
  quantityOrGrams: z.number().int().positive(),
  unitPriceCents: z.number().int().positive(),
  subtotalCents: z.number().int().positive(),
});
export type OrderItem = z.infer<typeof orderItemSchema>;

export const orderPaymentSchema = z.object({
  id: z.number().int().positive(),
  method: paymentMethodSchema,
  amountCents: z.number().int().positive(),
  createdByName: z.string(),
  createdAt: z.string(),
});
export type OrderPayment = z.infer<typeof orderPaymentSchema>;

export const orderDetailSchema = orderSummarySchema.extend({
  items: z.array(orderItemSchema),
  payments: z.array(orderPaymentSchema),
});
export type OrderDetail = z.infer<typeof orderDetailSchema>;

export const orderActionResultSchema = orderDetailSchema.extend({
  drawer: drawerStatusSchema.optional(),
});
export type OrderActionResult = z.infer<typeof orderActionResultSchema>;

export interface OrderItemPayload {
  serviceId: number;
  quantityOrGrams: number;
}

export interface PaymentPayload {
  method: PaymentMethod;
  amountCents: number;
}

export function isOrderEditable(status: OrderStatus): boolean {
  return status === "received" || status === "in_progress";
}

export interface CreateOrderPayload {
  customerId: number;
  items: OrderItemPayload[];
  dueAt: string | null;
  notes: string;
  initialPayment: PaymentPayload | null;
}

export interface UpdateOrderPayload {
  customerId: number;
  items: OrderItemPayload[];
  dueAt: string | null;
  notes: string;
}

export type InitialPaymentMode = "none" | "deposit" | "full";

export const createOrderFormSchema = z
  .object({
    customerId: z.number().int().positive().nullable(),
    items: z
      .array(
        z.object({
          serviceId: z.number().int().positive(),
          quantityOrGrams: z.number().int().positive(),
        }),
      )
      .min(1, "Agrega al menos un servicio a la orden.")
      .max(MAX_ORDER_ITEMS, `Máximo ${MAX_ORDER_ITEMS} partidas por orden.`),
    dueAt: z.string(),
    notes: z.string().trim().max(ORDER_NOTES_MAX, `Máximo ${ORDER_NOTES_MAX} caracteres.`),
    paymentMode: z.enum(["none", "deposit", "full"]),
    paymentMethod: paymentMethodSchema,
    paymentAmount: z.string(),
    totalCents: z.number().int().nonnegative(),
  })
  .superRefine((data, ctx) => {
    if (data.customerId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["customerId"],
        message: "Selecciona un cliente.",
      });
    }

    if (data.dueAt.trim().length > 0 && localDateTimeInputToIso(data.dueAt) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["dueAt"],
        message: "Fecha de entrega inválida.",
      });
    }

    if (data.paymentMode === "deposit") {
      const cents = parsePesosToCents(data.paymentAmount);
      if (cents === null) {
        ctx.addIssue({
          code: "custom",
          path: ["paymentAmount"],
          message: "Ingresa un monto válido mayor a $0.00.",
        });
      } else if (data.totalCents > 0 && cents > data.totalCents) {
        ctx.addIssue({
          code: "custom",
          path: ["paymentAmount"],
          message: "El anticipo no puede superar el total de la orden.",
        });
      }
    }
  })
  .transform((data): CreateOrderPayload => {
    let initialPayment: PaymentPayload | null = null;
    if (data.paymentMode === "full" && data.totalCents > 0) {
      initialPayment = {
        method: data.paymentMethod,
        amountCents: data.totalCents,
      };
    } else if (data.paymentMode === "deposit") {
      const cents = parsePesosToCents(data.paymentAmount);
      if (cents !== null) {
        initialPayment = {
          method: data.paymentMethod,
          amountCents: cents,
        };
      }
    }

    return {
      customerId: data.customerId ?? 0,
      items: data.items,
      dueAt: data.dueAt.trim().length > 0 ? localDateTimeInputToIso(data.dueAt) : null,
      notes: data.notes,
      initialPayment,
    };
  });

export const updateOrderFormSchema = z
  .object({
    customerId: z.number().int().positive().nullable(),
    items: z
      .array(
        z.object({
          serviceId: z.number().int().positive(),
          quantityOrGrams: z.number().int().positive(),
        }),
      )
      .min(1, "Agrega al menos un servicio a la orden.")
      .max(MAX_ORDER_ITEMS, `Máximo ${MAX_ORDER_ITEMS} partidas por orden.`),
    dueAt: z.string(),
    notes: z.string().trim().max(ORDER_NOTES_MAX, `Máximo ${ORDER_NOTES_MAX} caracteres.`),
  })
  .superRefine((data, ctx) => {
    if (data.customerId === null) {
      ctx.addIssue({
        code: "custom",
        path: ["customerId"],
        message: "Selecciona un cliente.",
      });
    }

    if (data.dueAt.trim().length > 0 && localDateTimeInputToIso(data.dueAt) === null) {
      ctx.addIssue({
        code: "custom",
        path: ["dueAt"],
        message: "Fecha de entrega inválida.",
      });
    }
  })
  .transform((data): UpdateOrderPayload => ({
    customerId: data.customerId ?? 0,
    items: data.items,
    dueAt: data.dueAt.trim().length > 0 ? localDateTimeInputToIso(data.dueAt) : null,
    notes: data.notes,
  }));

export function createPaymentFormSchema(balanceCents: number) {
  return z
    .object({
      method: paymentMethodSchema,
      amount: z.string(),
    })
    .superRefine((data, ctx) => {
      const cents = parsePesosToCents(data.amount);
      if (cents === null) {
        ctx.addIssue({
          code: "custom",
          path: ["amount"],
          message: "Ingresa un monto válido mayor a $0.00.",
        });
      } else if (cents > balanceCents) {
        ctx.addIssue({
          code: "custom",
          path: ["amount"],
          message: "El monto no puede superar el saldo pendiente.",
        });
      }
    })
    .transform((data): PaymentPayload => ({
      method: data.method,
      amountCents: parsePesosToCents(data.amount) ?? 0,
    }));
}

export function formatOrderItemQuantity(pricingType: PricingType, quantityOrGrams: number): string {
  if (pricingType === "kg") {
    return formatGramsAsKg(quantityOrGrams);
  }
  return quantityOrGrams === 1 ? "1 pieza" : `${quantityOrGrams} piezas`;
}
