# Contributing to MRCode

First off, thanks for taking the time to contribute! MRCode is a community-driven project, and every contribution matters.

## Code of Conduct

This project adheres to the [Contributor Covenant Code of Conduct](https://www.contributor-covenant.org/version/2/1/code_of_conduct/). By participating, you are expected to uphold this code.

## Getting Started

### Prerequisites

- **Node.js** 20+ and npm
- **Rust** stable (1.75+) with cargo
- **Platform dependencies**:
  - **Linux**: `libwebkit2gtk-4.1-dev`, `libssl-dev`, `libgtk-3-dev`, `librsvg2-dev`, `patchelf`
  - **macOS**: Xcode Command Line Tools (`xcode-select --install`)
  - **Windows**: Microsoft Visual C++ Build Tools

### Development Setup

1. **Clone the repository**:

   ```bash
   git clone https://github.com/dmware-net/mrcode.git
   cd mrcode
   ```

2. **Install frontend dependencies**:

   ```bash
   npm install
   ```

3. **Start development mode** (hot reload):
   ```bash
   npm run tauri:dev
   ```

## Workspace Structure

MRCode uses a Cargo workspace with 8 members:

| Crate | Path | Purpose |
|-------|------|---------|
| `mrcode-core` | `crates/mrcode-core/` | TextBuffer, AppDirectories, shared types |
| `mrcode-lsp` | `crates/mrcode-lsp/` | LSP client, manager, connection pool |
| `mrcode-dap` | `crates/mrcode-dap/` | Debug Adapter Protocol client and pool |
| `mrcode-extension-host` | `crates/mrcode-extension-host/` | Extension host manager, IPC, sandbox, permissions |
| `mrcode-terminal` | `crates/mrcode-terminal/` | Terminal manager, PTY lifecycle |
| `mrcode-session` | `crates/mrcode-session/` | Session manager, extension lifecycle, workspace, config |
| `mrcode` | `src-tauri/` | Tauri binary (depends on all library crates) |
| `monaco-wasm` | `monaco-wasm/` | Monaco Editor WASM bindings |

### Per-Crate Development

Each library crate can be built and tested independently:

```bash
# Build a specific crate
cargo build -p mrcode-core

# Test a specific crate
cargo test -p mrcode-lsp

# Check a specific crate
cargo check -p mrcode-session
```

### Feature Flags

Some crates have optional Tauri integration via feature flags:

- `mrcode-extension-host` — `tauri` feature enables `AppHandle`-dependent IPC
- `mrcode-terminal` — `tauri` feature enables `TauriEventSender`
- `mrcode-session` — `tauri` feature enables Tauri IPC providers

The binary crate enables all Tauri features. Library crate tests run without Tauri features.

## Build Commands

Run these checks before submitting a pull request:

```bash
# Full workspace type check
cargo check --workspace

# Full workspace tests
cargo test --workspace

# Clippy lint (treat warnings as errors)
cargo clippy --workspace -- -D warnings

# Format check
cargo fmt --check

# Frontend TypeScript check
npx tsc --noEmit

# React component type check
npm run check

# Extension host TypeScript check
cd extension-host && npx tsc --noEmit

# Next.js production build
npx next build

# Full Tauri production build
npm run tauri:build

# Lint
npm run lint
```

### Required pre-commit checks

All of the following must pass before committing:

1. `cargo check --workspace` — Rust workspace compiles
2. `cargo test --workspace` — All workspace tests pass
3. `cargo clippy --workspace -- -D warnings` — No clippy warnings
4. `cargo fmt --check` — Code is formatted
5. `npx tsc --noEmit` — Frontend TypeScript
6. `cd extension-host && npx tsc --noEmit` — Extension host TypeScript
7. `npx next build` — Production build succeeds

## Code Style

### Rust

- Format with `cargo fmt`
- Lint with `cargo clippy --workspace -- -D warnings`
- Use `tokio::sync::Mutex` (never `std::sync::Mutex`) in async contexts
- Use `tokio::task::spawn_blocking` for filesystem I/O in Tauri command handlers
- Use `tracing` macros (`info!`, `debug!`, `error!`, `warn!`) instead of `println!`/`eprintln!`
- Use typed error enums (`thiserror`) instead of `String` for internal errors
- Use `pub(crate)` for items that shouldn't be part of the crate's public API
- Document all `pub` items with `///` doc comments

### TypeScript & Next.js

- Format with Prettier: `npm run format`
- Lint with ESLint: `npm run lint`
- Type-check with `npm run check` (tsc --noEmit)
- Use `showConfirmPrompt()`/`showAlertPrompt()` from `stores/windowPrompt` instead of `confirm()`/`alert()`
- Components must unsubscribe from stores in `onDestroy()` to prevent memory leaks
- Add ARIA attributes for accessibility (`role`, `aria-label`, `aria-live`)
- Use focus traps for modal components

### Styling

- CSS custom properties only (VS Code theme-compatible)
- No Tailwind

## Commit Messages

Use [Conventional Commits](https://www.conventionalcommits.org/) format:

```
type(scope): description

[optional body]
```

Types: `feat`, `fix`, `refactor`, `docs`, `test`, `chore`, `perf`, `ci`, `build`

Examples:

- `feat(editor): add multi-cursor support`
- `fix(terminal): resolve PTY close race condition`
- `refactor(session): extract workspace state into separate module`

## Pull Request Process

1. **Fork** the repository and create a branch from `main`
2. **Make changes** with clear, descriptive commits following conventional commits
3. **Run all pre-commit checks** (listed above)
4. **Open a PR** against `main` with a clear description of the change
5. **Ensure CI passes** — all type checks, lints, and builds must succeed
6. **Address review feedback** promptly
7. **One approval required** for merge (may increase as the project grows)

### PR Title

Use the same conventional commit format: `type(scope): description`

## Architecture Overview

MRCode has three main layers:

- **Frontend**: Next.js 16 + React 19 + TypeScript + Monaco Editor + xterm.js
- **Backend**: Tauri 2.1 (Rust) with tokio async runtime
  - 6 reusable library crates (mrcode-core, mrcode-lsp, mrcode-dap, mrcode-extension-host, mrcode-terminal, mrcode-session)
  - 1 binary crate (src-tauri) that depends on the library crates
- **Extension Host**: Separate Node.js process communicating via NNG IPC

See [docs/architecture/overview.md](docs/architecture/overview.md) for the full architecture document and [docs/](docs/) for additional design docs.

## Testing

```bash
# All workspace tests
cargo test --workspace

# Specific crate tests
cargo test -p mrcode-core
cargo test -p mrcode-lsp
cargo test -p mrcode-dap
cargo test -p mrcode-extension-host
cargo test -p mrcode-terminal
cargo test -p mrcode-session

# Extension host tests
cd extension-host && npm test

# React component type check
npm run check
```

## Release Process

All workspace crates share the same version (currently `0.1.0`).

- **Version bump process**: update `workspace.package.version` in the root `Cargo.toml`, then run `npm version` in each JS package to match.
- **Tag format**: `v0.1.0`
- **Release cadence**: bi-weekly patch releases, monthly minor releases during active development.
- **Before release**: ensure `cargo publish --dry-run` passes for every crate in the workspace.

## Questions?

Open an issue on [GitHub](https://github.com/dmware-net/mrcode/issues) or start a discussion.