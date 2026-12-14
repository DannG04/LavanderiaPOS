# Plan: POS Lavandería (Tauri)

## Stack

| Capa           | Tecnología                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Desktop        | **Tauri 2**                                                                                                            |
| UI             | React + Vite + TypeScript + TailwindCSS + shadcn/ui                                                                    |
| Estado / datos | Zustand + TanStack Query + Zod                                                                                         |
| DB             | **SQLite** vía `rusqlite` en Rust (migraciones SQL versionadas con `user_version`)                                     |
| Impresora      | ESC/POS generado en Rust, enviado **RAW por el spooler de Windows** (nombre de impresora instalada) o por red TCP 9100 |
| Cajón          | Comando ESC/POS `ESC p` enviado por la impresora                                                                       |
| Báscula        | Rust: crate `serialport` (puerto COM)                                                                                  |
| Instalador     | MSI / NSIS (Windows 10/11, WebView2) vía GitHub Actions                                                                |
| Updates        | `tauri-plugin-updater`                                                                                                 |
| Respaldo       | Copia automática del `.db` diaria (local + opcional nube)                                                              |

## Arquitectura

```
React (UI en español)
  │ invoke() tipado + validación Zod
Rust (commands delgados + código/tablas en inglés)
  ├── db        → SQLite (rusqlite + migraciones NNNN_*.sql)
  ├── auth      → PIN hasheado (Argon2), sesiones y roles (admin | cashier)
  ├── printer   → trait Printer: WindowsRaw | Network | Mock
  └── scale     → trait Scale: Serial | Manual | Mock
```

Convenciones clave:

- Dinero en **centavos (`INTEGER`)**, nunca flotantes.
- Peso en **gramos (`INTEGER`)**.
- Fechas en **ISO-8601 UTC** en base de datos; formateadas a hora local en UI.
- El frontend nunca ejecuta SQL ni habla con hardware directo: todo pasa por commands en Rust con capabilities de mínimo privilegio.

## Hardware sin modelos definidos

Se programa contra **interfaces** (traits en Rust) con drivers intercambiables:

- `Printer`: `WindowsRaw` · `Network` · `Mock` (vista previa del ticket en pantalla)
- `Scale`: `Serial` (protocolo configurable) · `Manual` · `Mock`

Así se desarrolla todo sin hardware y al comprarlo sólo se configura.

**Al comprar, pedir:**

- Impresora térmica 80 mm, ESC/POS, con puerto para cajón (RJ11), driver Windows.
- Báscula con salida RS-232/USB y protocolo documentado (ej. Torrey, CAS, Rhino).
- Cajón RJ11 compatible con la impresora.

## Modelo de datos

Implementadas:

- `users` (`id`, `name`, `pin_hash`, `role`, `active`, `created_at`, `updated_at`) — migración `0001`
- `settings` (`key`, `value`, `updated_at`) — migración `0001`
- `customers` (`id`, `name`, `phone`, `notes`, `active`, `created_at`, `updated_at`) — migración `0002`
- `services` (`id`, `name`, `pricing_type: kg|piece`, `price_cents`, `active`, `created_at`, `updated_at`) — migración `0002`
- `orders` (`id`, `folio`, `customer_id`, `status`, `total_cents`, `due_at`, `notes`, `created_by`, `created_at`, `updated_at`) — migración `0003`
- `order_items` (`id`, `order_id`, `service_id`, `service_name`, `pricing_type`, `quantity_or_grams`, `unit_price_cents`, `subtotal_cents`) — migración `0003`
- `payments` (`id`, `order_id`, `method`, `amount_cents`, `created_by`, `created_at`) — migración `0003`
- `order_storage` (`order_id`, `location`, `contact_notes`, `disposition`, `disposed_reason`, `disposed_by`, `disposed_at`, `updated_at`) + `orders.ready_at` — migración `0005`
- `cash_movements` (`id`, `type: opening|in|out|drawer_open`, `amount_cents`, `reason`, `closing_id`, `created_by`, `authorized_by`, `created_at`) y `cash_closings` (`id`, `period_start_at`, `opening_cents`, `cash_sales_cents`, `card_sales_cents`, `transfer_sales_cents`, `cash_in_cents`, `cash_out_cents`, `expected_cents`, `counted_cents`, `difference_cents`, `drawer_open_count`, `notes`, `opened_by`, `closed_by`, `closed_at`) + `payments.closing_id` — migración `0006`

## Fases de implementación

- [x] **Fase 1 — Setup:** proyecto Tauri 2 + React + TS + Tailwind/shadcn, SQLite con migraciones (`0001`), login por PIN (Argon2 + bloqueo por intentos), alta de administrador inicial, linter y tests.
- [x] **Fase 2 — Catálogos:** migración `0002`, CRUD de clientes (búsqueda por nombre/teléfono, borrado suave) y servicios (por kilo/pieza, precios en centavos, edición restringida a `admin`), barra lateral de navegación.
- [x] **Infraestructura — CI/CD y Auto-Update:** GitHub Actions para CI (`ci.yml` en Ubuntu + Windows) y CD (`release.yml` con bump/tag opcional desde `workflow_dispatch` o tag `v*.*.*`, firma Ed25519 con `TAURI_SIGNING_PRIVATE_KEY`, publicación de instaladores Windows NSIS/MSI + `latest.json` + `SHA256SUMS.txt`), más cliente in-app con `tauri-plugin-updater` + `tauri-plugin-process` (comprobación automática silenciosa offline-safe, banner con progreso de descarga y panel en Configuración).
- [x] **Fase 3 — Órdenes:** migración `0003`, alta de órdenes con snapshots de precio, cálculo entero de totales en centavos/gramos, estados (`Recibida → En proceso → Lista → Entregada`), pagos/anticipo y saldo pendiente, búsqueda por folio/teléfono/nombre y aviso `"No se encontró la orden"`.
- [x] **Fase 4 — Hardware (impresora + cajón):** `trait Printer` (`WindowsRaw`, `Network`, `Mock`), ticket cliente/bolsa con logo térmico ESC/POS, reimpresión por folio, apertura de cajón al cobrar en efectivo o desde supervisor.
- [x] **Inventario (prendas en resguardo):** migración `0005`, ubicación en anaquel/estante, notas de seguimiento, alertas por días sin recoger (30 días configurables) y baja por abandono (`Donada` / `Liquidación` / `Descartada`).
- [x] **Fase 5 — Hardware (báscula):** `trait Scale` (`Serial` vía `serialport` con protocolos `Generic` / `Torrey` / `CAS` / `Rhino`, `Manual`, `Mock`), parser entero sin flotantes a gramos, lectura directa en Nueva Orden con respaldo manual y configuración de puertos COM en Configuración.
- [x] **Fase 6 — Caja:** migración `0006`, apertura obligatoria con fondo inicial (prompt automático al intentar cobrar), entradas/salidas, bitácora automática de aperturas de cajón, corte de caja diario con calculadora de denominaciones MXN, historial para administrador y ticket ESC/POS impreso.
- [x] **Fase 7 — Reportes:** ventas por día (con agrupación en zona horaria local y desglose por método de pago), servicios más pedidos y resumen de órdenes sin recoger.
- [x] **Fase 8 — Empaquetado y operación:** auto-update firmado (`tauri-plugin-updater` + `tauri-plugin-process` + GitHub Actions `release.yml`), respaldo automático diario atómico de SQLite (`VACUUM INTO`, retención configurable y copia secundaria opcional USB/nube) y ventana adaptada a `1366 × 768` maximizada.

## Pendientes por definir

- ~~SO~~ → **Windows 10/11**.
- Modelo de impresora y báscula (se usan drivers `Mock`/`Manual` mientras tanto).
- ¿Una o varias sucursales?
