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

## CI / CD y actualizaciones automáticas (GitHub Actions + Tauri Updater)

- **CI ([.github/workflows/ci.yml](.github/workflows/ci.yml)):** corre en cada `push` y `pull_request` a `main`. Verifica alineación de versiones y configuración del updater (`npm run version:check`), typecheck, ESLint, Prettier, Vitest y build del frontend en Ubuntu, más `cargo fmt`, `cargo clippy -D warnings` y `cargo test` en `windows-latest` y `ubuntu-24.04`.
- **CD ([.github/workflows/release.yml](.github/workflows/release.yml)):** compila los instaladores de Windows (**NSIS `.exe`** y **MSI `.msi`** en español), los firma criptográficamente con `TAURI_SIGNING_PRIVATE_KEY`, genera `latest.json` + `SHA256SUMS.txt` y los publica en GitHub Releases.

### Cómo sacar un release y enviarlo a los clientes

**Opción 1 — Directo desde GitHub Actions (recomendada):**

1. Entra a **Actions → Release Windows → Run workflow**.
2. En **version**, escribe la nueva versión semver (ej. `0.2.0`) o déjalo vacío para publicar la versión actual del repositorio.
3. Deja **release_mode** en `publish` (o usa `draft` para revisar antes de publicar, o `dry-run` para solo compilar artifacts sin publicar).
4. Opcionalmente escribe **release_notes** en español (ese texto lo verá el cliente dentro de la app).
5. Al terminar el workflow, el release queda publicado con `latest.json`. La app en el equipo del cliente detecta la actualización automáticamente al abrirse (y cada 4 horas, o desde **Configuración → Buscar actualizaciones**), descarga el paquete firmado, lo instala y reinicia conservando su base de datos SQLite.

**Opción 2 — Por tag Git desde consola:**

```bash
npm run version:bump -- 0.2.0
git add package.json package-lock.json src-tauri/tauri.conf.json src-tauri/Cargo.toml src-tauri/Cargo.lock
git commit -m "chore(release): bump version to v0.2.0"
git tag -a v0.2.0 -m "Release v0.2.0"
git push origin main v0.2.0
```

### Llave de firma del updater

- La llave pública vive en `src-tauri/tauri.conf.json` (`plugins.updater.pubkey`).
- La llave privada **nunca** se sube al repositorio; vive en el secreto de GitHub Actions `TAURI_SIGNING_PRIVATE_KEY` (y opcionalmente `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` si se cifra con contraseña).
- Guarda un respaldo seguro de tu llave privada local (`~/.tauri/lavanderia-pos.key`). Si se pierde, las instalaciones existentes no podrán verificar futuras actualizaciones.

## Documentación

- [Plan de implementación y fases](docs/plan.md)
- [Reglas y arquitectura del proyecto](AGENTS.md)
