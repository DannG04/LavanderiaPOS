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
  });

  it("falls back to a generic message", () => {
    expect(errorMessage(new Error("x"))).toBe("Ocurrió un error inesperado. Intenta de nuevo.");
  });
});
