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

Planeadas (Fases 3–6):

- `orders` (`id`, `folio`, `customer_id`, `status`, `total_cents`, `due_at`, `notes`, `created_by`, `created_at`, `updated_at`)
- `order_items` (`id`, `order_id`, `service_id`, `service_name`, `pricing_type`, `quantity_or_grams`, `unit_price_cents`, `subtotal_cents`)
- `payments` (`id`, `order_id`, `method`, `amount_cents`, `created_by`, `created_at`)
- `cash_movements` (`id`, `type: opening|in|out|drawer_open`, `amount_cents`, `reason`, `created_by`, `created_at`)
- `cash_closings` (`id`, `expected_cents`, `counted_cents`, `difference_cents`, `closed_by`, `closed_at`)

## Fases de implementación

- [x] **Fase 1 — Setup:** proyecto Tauri 2 + React + TS + Tailwind/shadcn, SQLite con migraciones (`0001`), login por PIN (Argon2 + bloqueo por intentos), alta de administrador inicial, linter y tests.
- [x] **Fase 2 — Catálogos:** migración `0002`, CRUD de clientes (búsqueda por nombre/teléfono, borrado suave) y servicios (por kilo/pieza, precios en centavos, edición restringida a `admin`), barra lateral de navegación.
- [x] **Infraestructura — CI/CD:** GitHub Actions para CI (`ci.yml` en Ubuntu + Windows) y CD (`release.yml` para instaladores Windows NSIS/MSI + `SHA256SUMS.txt`).
- [ ] **Fase 3 — Órdenes:** alta de órdenes, cálculo de totales, estados (`Recibida → En proceso → Lista → Entregada`), pagos/anticipo y saldo pendiente, búsqueda por folio/teléfono/nombre y aviso `"No se encontró la orden"`.
- [ ] **Fase 4 — Hardware (impresora + cajón):** `trait Printer` (`WindowsRaw`, `Network`, `Mock`), ticket cliente/bolsa, reimpresión por folio, apertura de cajón al cobrar en efectivo o desde supervisor.
- [ ] **Fase 5 — Hardware (báscula):** `trait Scale` (`Serial`, `Manual`, `Mock`), lectura de peso en gramos, cálculo por kilo, captura manual de respaldo y pantalla de configuración de puertos.
- [ ] **Fase 6 — Caja:** fondo inicial, entradas/salidas, registro de aperturas de cajón y corte de caja impreso.
- [ ] **Fase 7 — Reportes:** ventas por día, servicios más pedidos y órdenes sin recoger.
- [ ] **Fase 8 — Empaquetado y operación:** auto-update (`tauri-plugin-updater`), respaldo automático diario del `.db` y pruebas de instalación limpia en Windows.

## Pendientes por definir

- ~~SO~~ → **Windows 10/11**.
- Modelo de impresora y báscula (se usan drivers `Mock`/`Manual` mientras tanto).
- ¿Una o varias sucursales?
