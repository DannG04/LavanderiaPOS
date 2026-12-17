import { invoke } from "@tauri-apps/api/core";
import { z } from "zod";

/** Error payload serialized by Rust `AppError`. */
const appErrorSchema = z.object({
  kind: z.string(),
  message: z.string(),
  retryAfterSecs: z.number().int().nonnegative().optional(),
});

export type AppErrorKind =
  | "database"
  | "io"
  | "validation"
  | "invalid_credentials"
  | "locked_out"
  | "unauthenticated"
  | "forbidden"
  | "not_found"
  | "conflict"
  | "duplicate_customer_name"
  | "duplicate_customer_phone"
  | "unpaid_order"
  | "invalid_transition"
  | "payment_exceeds_balance"
  | "order_not_editable"
  | "total_below_paid"
  | "cash_register_closed"
  | "cash_register_already_open"
  | "setup_already_done"
  | "hardware"
  | "internal"
  | "unknown";

export class IpcError extends Error {
  readonly kind: AppErrorKind;
  readonly retryAfterSecs: number | undefined;

  constructor(kind: AppErrorKind, message: string, retryAfterSecs?: number) {
    super(message);
    this.name = "IpcError";
    this.kind = kind;
    this.retryAfterSecs = retryAfterSecs;
  }
}

const KNOWN_KINDS = new Set<string>([
  "database",
  "io",
  "validation",
  "invalid_credentials",
  "locked_out",
  "unauthenticated",
  "forbidden",
  "not_found",
  "conflict",
  "duplicate_customer_name",
  "duplicate_customer_phone",
  "unpaid_order",
  "invalid_transition",
  "payment_exceeds_balance",
  "order_not_editable",
  "total_below_paid",
  "cash_register_closed",
  "cash_register_already_open",
  "setup_already_done",
  "hardware",
  "internal",
]);

function isKnownKind(kind: string): kind is AppErrorKind {
  return KNOWN_KINDS.has(kind);
}

export function toIpcError(raw: unknown): IpcError {
  const parsed = appErrorSchema.safeParse(raw);
  if (parsed.success) {
    const { kind, message, retryAfterSecs } = parsed.data;
    return new IpcError(isKnownKind(kind) ? kind : "unknown", message, retryAfterSecs);
  }
  return new IpcError("unknown", raw instanceof Error ? raw.message : String(raw));
}

/**
 * Invokes a Tauri command and validates its response at runtime.
 * Rejects with `IpcError` for backend errors.
 */
export async function call<T>(
  command: string,
  schema: z.ZodType<T>,
  args?: Record<string, unknown>,
): Promise<T> {
  let raw: unknown;
  try {
    raw = await invoke(command, args);
  } catch (error) {
    throw toIpcError(error);
  }
  return schema.parse(raw);
}
