import { errorMessage } from "./errors";
import { IpcError, toIpcError } from "./ipc";

describe("toIpcError", () => {
  it("parses the Rust error payload", () => {
    const error = toIpcError({ kind: "locked_out", message: "x", retryAfterSecs: 12 });
    expect(error.kind).toBe("locked_out");
    expect(error.retryAfterSecs).toBe(12);
  });

  it("maps unexpected kinds and shapes to unknown", () => {
    expect(toIpcError({ kind: "nope", message: "x" }).kind).toBe("unknown");
    expect(toIpcError("boom").kind).toBe("unknown");
  });
});

describe("errorMessage", () => {
  it("returns Spanish messages per kind", () => {
    expect(errorMessage(new IpcError("invalid_credentials", ""))).toBe("PIN incorrecto.");
    expect(errorMessage(new IpcError("locked_out", "", 25))).toBe(
      "Demasiados intentos fallidos. Espera 25 segundos.",
    );
    expect(errorMessage(new IpcError("forbidden", ""))).toBe(
      "No tienes permisos para realizar esta acción.",
    );
    expect(errorMessage(new IpcError("conflict", ""))).toBe(
      "Ya existe un registro activo con ese nombre.",
    );
    expect(errorMessage(new IpcError("unpaid_order", ""))).toBe(
      "Liquida el saldo pendiente antes de entregar la orden.",
    );
    expect(errorMessage(new IpcError("invalid_transition", ""))).toBe(
      "No se puede cambiar la orden a ese estado.",
    );
    expect(errorMessage(new IpcError("payment_exceeds_balance", ""))).toBe(
      "El pago supera el saldo pendiente de la orden.",
    );
    expect(errorMessage(new IpcError("hardware", ""))).toBe(
      "No se pudo comunicar con la impresora o el cajón. Verifica la conexión y configuración.",
    );
    expect(errorMessage(new IpcError("cash_register_closed", ""))).toBe(
      "Abre la caja con el fondo inicial antes de registrar pagos o movimientos.",
    );
    expect(errorMessage(new IpcError("cash_register_already_open", ""))).toBe(
      "La caja ya se encuentra abierta.",
    );
    expect(errorMessage(new IpcError("duplicate_customer_name", ""))).toBe(
      "Ya existe un cliente activo con ese nombre.",
    );
    expect(errorMessage(new IpcError("duplicate_customer_phone", ""))).toBe(
      "Ya existe un cliente activo con ese teléfono.",
    );
    expect(errorMessage(new IpcError("order_not_editable", ""))).toBe(
      "Solo se pueden modificar órdenes recibidas o en proceso.",
    );
    expect(errorMessage(new IpcError("total_below_paid", ""))).toBe(
      "El nuevo total no puede ser menor al monto ya pagado.",
    );
  });

  it("falls back to a generic message", () => {
    expect(errorMessage(new Error("x"))).toBe("Ocurrió un error inesperado. Intenta de nuevo.");
  });
});
