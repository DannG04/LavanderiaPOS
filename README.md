# Lavandería POS

Punto de venta de escritorio para lavandería orientado a **Windows 10/11**, con funcionamiento 100 % offline y soporte planeado para impresora térmica ESC/POS, cajón de dinero y báscula serial.

## Stack

- **Desktop:** Tauri 2
- **Frontend:** React 19, Vite, TypeScript (`strict`), Tailwind CSS v4, shadcn/ui, Zustand, TanStack Query, Zod
- **Backend / DB:** Rust + SQLite embebido (`rusqlite`, migraciones versionadas con `PRAGMA user_version`)
- **Calidad:** Vitest + Testing Library, ESLint, Prettier, `cargo fmt`, `cargo clippy -D warnings`, `cargo test`

## Requisitos locales

- Node.js 24+ y npm
- Rust stable (`rustup`, `clippy`, `rustfmt`)
- En Linux (desarrollo):
  ```bash
  sudo apt update && sudo apt install -y \
    libwebkit2gtk-4.1-dev libxdo-dev libssl-dev \
    libayatana-appindicator3-dev librsvg2-dev libudev-dev
  ```

## Desarrollo

```bash
npm install
npm run tauri dev
```

Al iniciar por primera vez con base de datos vacía, la aplicación muestra la pantalla **"Crea el administrador"** para definir el usuario inicial y su PIN (4 a 6 dígitos).

## Verificación

```bash
# Frontend: typecheck, eslint, prettier y vitest
npm run check

# Backend Rust
cd src-tauri
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
```

## CI / CD (GitHub Actions)

- **CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)):** corre en cada `push` y `pull_request` a `main`. Ejecuta verificaciones del frontend en Ubuntu y `fmt` + `clippy` + `test` de Rust tanto en `windows-latest` como en `ubuntu-24.04`.
- **CD ([.github/workflows/release.yml](.github/workflows/release.yml)):** genera instaladores de Windows (**NSIS `.exe`** y **MSI `.msi`** en español) + `SHA256SUMS.txt`.
  - **Release por tag:** alinea la versión en `package.json`, `src-tauri/Cargo.toml` y `src-tauri/tauri.conf.json`, y sube el tag:
    ```bash
    git tag v0.1.0
    git push origin v0.1.0
    ```
    Se creará un **Draft Release** en GitHub listo para revisar y publicar.
  - **Compilación manual (sin release):** ejecuta `gh workflow run release.yml` para generar los instaladores como _artifacts_ descargables.

## Documentación

- [Plan de implementación y fases](docs/plan.md)
- [Reglas y arquitectura del proyecto](AGENTS.md)
