# Lavandería POS — Reglas del proyecto

## Contexto

POS de escritorio para lavandería. Target: **Windows 10/11**. Funciona offline.
Plan: ver `docs/plan.md`.

## Stack

- Tauri 2 · React + Vite + TypeScript · TailwindCSS + shadcn/ui
- Zustand (estado UI) · TanStack Query (datos) · Zod (validación)
- SQLite vía `rusqlite` **en Rust** (el frontend no ejecuta SQL; sólo commands) · Rust para hardware (impresora ESC/POS, cajón, báscula serial)

## Convenciones

- **UI en español**, **código en inglés** (variables, funciones, tablas, commits).
- TypeScript `strict`; sin `any`. ESLint + Prettier.
- Rust: `cargo fmt` + `cargo clippy -D warnings`; errores con `thiserror`, serializables por IPC. Sin `unwrap()` fuera de tests.
- Dinero en **centavos (INTEGER)**, nunca float. Peso en **gramos (INTEGER)**.
- Fechas en ISO-8601 UTC en DB; mostrar en hora local.
- Commits: Conventional Commits.

## Arquitectura

```
src/                 # React
  features/<modulo>/ # clientes, ordenes, caja, servicios, config...
  components/ui/     # shadcn
  lib/               # invoke wrappers tipados, utils
src-tauri/src/
  commands/          # #[tauri::command] delgados
  db/                # migraciones (NNNN_descripcion.sql)
  hardware/
    printer/         # trait Printer: WindowsRaw | Network | Mock
    scale/           # trait Scale: Serial | Manual | Mock
```

- El frontend **nunca** habla con hardware directo: siempre vía commands → traits.
- Capabilities de Tauri con mínimo privilegio.

## Calidad

- Tests: Vitest (frontend), `cargo test` (Rust). TDD en lógica de negocio (precios, cortes de caja).
- Verificar (build + tests + lint) antes de dar algo por terminado.

## Skills instalados (`.agents/skills/`)

impeccable, web-design-guidelines, vercel-react-best-practices, vercel-composition-patterns,
shadcn, tailwindcss, tanstack, zustand, zod, typescript-advanced, vitest,
tauri-v2, tauri-{setup,architecture,rust,frontend,plugins,security,testing,release},
rust-best-practices, test-driven-development, systematic-debugging,
verification-before-completion, conventional-commit.
