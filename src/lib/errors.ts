import { IpcError } from "@/lib/ipc";

/** User-facing (Spanish) message for any thrown error. */
export function errorMessage(error: unknown): string {
  if (!(error instanceof IpcError)) {
    return "Ocurrió un error inesperado. Intenta de nuevo.";
  }
  switch (error.kind) {
    case "invalid_credentials":
      return "PIN incorrecto.";
    case "locked_out":
      return `Demasiados intentos fallidos. Espera ${error.retryAfterSecs ?? 30} segundos.`;
    case "validation":
      return "Revisa los datos capturados.";
    case "unauthenticated":
      return "Tu sesión terminó. Vuelve a entrar.";
    case "forbidden":
      return "No tienes permisos para realizar esta acción.";
    case "not_found":
      return "No se encontró el registro solicitado.";
    case "conflict":
      return "Ya existe un registro activo con ese nombre.";
    case "setup_already_done":
      return "El administrador ya fue creado. Inicia sesión.";
    case "database":
    case "io":
      return "No se pudo acceder a la base de datos. Reinicia la aplicación.";
    default:
      return "Ocurrió un error inesperado. Intenta de nuevo.";
  }
}
