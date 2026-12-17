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
    case "duplicate_customer_name":
      return "Ya existe un cliente activo con ese nombre.";
    case "duplicate_customer_phone":
      return "Ya existe un cliente activo con ese teléfono.";
    case "unpaid_order":
      return "Liquida el saldo pendiente antes de entregar la orden.";
    case "invalid_transition":
      return "No se puede cambiar la orden a ese estado.";
    case "payment_exceeds_balance":
      return "El pago supera el saldo pendiente de la orden.";
    case "order_not_editable":
      return "Solo se pueden modificar órdenes recibidas o en proceso.";
    case "total_below_paid":
      return "El nuevo total no puede ser menor al monto ya pagado.";
    case "cash_register_closed":
      return "Abre la caja con el fondo inicial antes de registrar pagos o movimientos.";
    case "cash_register_already_open":
      return "La caja ya se encuentra abierta.";
    case "setup_already_done":
      return "El administrador ya fue creado. Inicia sesión.";
    case "hardware":
      return "No se pudo comunicar con la impresora o el cajón. Verifica la conexión y configuración.";
    case "database":
    case "io":
      return "No se pudo acceder a la base de datos. Reinicia la aplicación.";
    default:
      return "Ocurrió un error inesperado. Intenta de nuevo.";
  }
}
