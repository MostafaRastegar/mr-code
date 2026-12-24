# mrcode (Tauri Desktop Shell)

[![CI](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml/badge.svg)](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

MRCode — a fully hackable Visual Studio Code alternative built in Rust. Every subsystem is a library you can replace.

## Overview

This crate is the Tauri 2 desktop application entry point for MRCode. It combines:

- Rust backend (`src-tauri`): Tauri 2 commands, session manager, registries, file watcher, resource monitor
- Next.js 16 / React 19 frontend (`src/`): Monaco editor, xterm.js terminal, VS Code-style shell
- Cargo library crates (`crates/`): text buffer, LSP, DAP, terminal, extension host, session, agent manager, remote server

The same frontend also runs in a browser. In browser mode it uses local browser filesystem APIs and can connect to `mrcode-server` from `crates/mrcode-remote` for terminal, Git, Agent, and remote workspaces.

## Build from Source

### Prerequisites

- [Rust](https://rust-lang.org/) 1.78+
- [Node.js](https://nodejs.org/) 20+
- System dependencies for Tauri 2:
  - **Ubuntu/Debian:** `libwebkit2gtk-4.1-dev`, `libjavascriptcoregtk-4.1-dev`, `libsoup-3.0-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `libssl-dev`
  - **macOS:** Xcode Command Line Tools
  - **Windows:** Microsoft Visual C++ Build Tools, WebView2 runtime

### Steps

```bash
# Clone the repository
git clone https://github.com/dmware-net/mrcode.git
cd mrcode

# Install Node dependencies
npm install

# Optional: download Node.js binaries for the extension host
npm run download-node:all

# Run in development mode
npm run tauri:dev

# Build for production
npm run tauri:build OR
CARGO_PROFILE_RELEASE_LTO=thin \
CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
CARGO_PROFILE_RELEASE_INCREMENTAL=true \
npm run tauri:build

# Browser frontend only
npm run dev

# Remote server for browser mode
npm run server
```

## Development Setup

The project is organized as a Cargo workspace:

- `src-tauri/` — This crate: Tauri backend and desktop shell
- `crates/mrcode-core/` — `TextBuffer`, `AppDirectories`, core types
- `crates/mrcode-lsp/` — LSP client/manager/pool
- `crates/mrcode-dap/` — Debug Adapter Protocol
- `crates/mrcode-extension-host/` — Extension host lifecycle, IPC, sandbox, permissions
- `crates/mrcode-terminal/` — PTY terminal manager
- `crates/mrcode-session/` — Session, workspace, configuration
- `crates/mrcode-agent/` — OpenCode server manager and event bridge
- `crates/mrcode-remote/` — `mrcode-server` HTTP RPC + SSE backend
- `src/` — Next.js 16 (React 19) frontend
- `extension-host/` — Node.js extension host runtime
- `monaco-wasm/` — WASM tokenizer for Monaco Editor

See [CONTRIBUTING.md](../CONTRIBUTING.md) for development guidelines.

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│  Frontend (Next.js 16 + React 19 + Monaco + xterm.js)       │
│  Desktop: Tauri IPC          Browser: local FS + RPC/SSE    │
├─────────────────────────────────────────────────────────────┤
│  Tauri Command Layer (src-tauri)                            │
├─────────────────────────────────────────────────────────────┤
│  mrcode-session  │  mrcode-lsp  │  mrcode-dap               │
├─────────────────────────────────────────────────────────────┤
│  mrcode-extension-host  │  mrcode-terminal  │  mrcode-agent │
├─────────────────────────────────────────────────────────────┤
│  mrcode-core (TextBuffer, AppDirectories)                   │
└─────────────────────────────────────────────────────────────┘

Browser client ──HTTP RPC / SSE──► mrcode-server (mrcode-remote)
                                  ├── mrcode-terminal
                                  ├── mrcode-agent
                                  ├── git2
                                  └── filesystem/search
```

## License

MIT
