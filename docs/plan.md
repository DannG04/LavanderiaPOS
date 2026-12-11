# Plan: POS Lavandería (Tauri)

## Stack

| Capa           | Tecnología                                                                                                             |
| -------------- | ---------------------------------------------------------------------------------------------------------------------- |
| Desktop        | **Tauri 2**                                                                                                            |
| UI             | React + Vite + TypeScript + TailwindCSS + shadcn/ui                                                                    |
| Estado / datos | Zustand + TanStack Query                                                                                               |
| DB             | **SQLite** vía `rusqlite` en Rust (migraciones SQL versionadas con `user_version`)                                     |
| Impresora      | ESC/POS generado en Rust, enviado **RAW por el spooler de Windows** (nombre de impresora instalada) o por red TCP 9100 |
| Cajón          | Comando ESC/POS `ESC p` enviado por la impresora                                                                       |
| Báscula        | Rust: crate `serialport` (puerto COM)                                                                                  |
| Instalador     | MSI / NSIS (Windows 10/11, WebView2)                                                                                   |
| Updates        | `tauri-plugin-updater`                                                                                                 |
| Respaldo       | Copia automática del `.db` diaria (local + opcional nube)                                                              |

## Arquitectura

```
React (UI)
  │ invoke()
Rust (commands)
  ├── db        → SQLite
  ├── printer   → ESC/POS (ticket + abrir cajón)
  └── scale     → serial (leer peso)
```

## Hardware sin modelos definidos

Se programa contra **interfaces** (traits en Rust) con drivers intercambiables:

- `Printer`: `WindowsRaw` · `Network` · `Mock` (vista previa del ticket en pantalla)
- `Scale`: `Serial` (protocolo configurable) · `Manual` · `Mock`

Así se desarrolla todo sin hardware y al comprarlo sólo se configura.

**Al comprar, pedir:**

- Impresora térmica 80mm, ESC/POS, con puerto para cajón (RJ11), driver Windows.
- Báscula con salida RS-232/USB y protocolo documentado (ej. Torrey, CAS, Rhino).
- Cajón RJ11 compatible con la impresora.

## Modelo de datos

- `clientes` (id, nombre, telefono, notas)
- `servicios` (id, nombre, tipo: kilo|pieza, precio)
- `ordenes` (id, folio, cliente_id, estado, total, anticipo, fecha_entrega, usuario_id)
- `orden_items` (orden_id, servicio_id, cantidad/peso, precio, subtotal)
- `pagos` (orden_id, metodo, monto, fecha)
- `usuarios` (id, nombre, pin, rol)
- `caja_movimientos` (tipo: fondo|entrada|salida|apertura, monto, motivo)
- `caja_cortes` (fecha, esperado, contado, diferencia)
- `config` (clave, valor) → puertos, datos del negocio

## Fases

1. **Setup** – Proyecto Tauri + React, SQLite, migraciones, login por PIN.
2. **Catálogos** – Clientes y servicios (CRUD).
3. **Órdenes** – Alta, estados, búsqueda por folio/teléfono, mensaje "no se encontró la orden".
4. **Hardware: impresora + cajón** – Ticket cliente/bolsa, reimpresión, abrir cajón en cobro.
5. **Hardware: báscula** – Lectura de peso, cálculo por kilo, captura manual de respaldo.
6. **Caja** – Fondo, entradas/salidas, corte impreso.
7. **Reportes** – Ventas por día, servicios top, órdenes sin recoger.
8. **Empaquetado** – Instalador, auto-update, respaldo automático.

## Pendientes por definir

- ~~SO~~ → **Windows**.
- Modelo de impresora y báscula (se usan drivers Mock/Manual mientras tanto).
- ¿Una o varias sucursales?
