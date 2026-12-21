# mrcode

[![CI](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml/badge.svg)](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)

MRCode — A fully hackable Visual Studio Code alternative. Built in Rust. Every subsystem is a library you can replace.

## Overview

This crate is the Tauri-based desktop application entry point for MRCode. It combines a Rust backend (Tauri 2.1) with a Next.js 16 (React 19) frontend to deliver a high-performance code editor that runs existing VS Code extensions.

## Build from Source

### Prerequisites

- [Rust](https://rust-lang.org/) 1.78+
- [Node.js](https://nodejs.org/) 20+
- System dependencies for Tauri:
  - **Ubuntu/Debian**: `libwebkit2gtk-4.1-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`
  - **macOS**: Xcode Command Line Tools
  - **Windows**: Microsoft Visual C++ Build Tools

### Steps

```bash
# Clone the repository
git clone https://github.com/dmware-net/mrcode.git
cd mrcode

# Install Node dependencies
npm ci

# Download Node.js binaries for the extension host
npm run download-node:all

# Run in development mode
npm run tauri:dev

# Build for production
npm run tauri:build
```

## Development Setup

The project is organized as a Cargo workspace:

- `src-tauri/` — This crate: Tauri backend and desktop shell
- `src/` — Next.js 16 (React 19) frontend
- `crates/*/` — Reusable Rust library crates
- `extension-host/` — Node.js extension host runtime
- `monaco-wasm/` — WASM tokenizer for Monaco Editor

See [CONTRIBUTING.md](../CONTRIBUTING.md) for development guidelines.

## Architecture

```
┌─────────────────────────────────────────────┐
│  Frontend (Next.js 16 (React 19) + Monaco + xterm.js)   │
├─────────────────────────────────────────────┤
│  Tauri IPC Layer                            │
├─────────────────────────────────────────────┤
│  mrcode-session  │  mrcode-lsp  │  mrcode-dap │
├─────────────────────────────────────────────┤
│  mrcode-extension-host  │  mrcode-terminal   │
├─────────────────────────────────────────────┤
│  mrcode-core (TextBuffer, AppDirectories)   │
└─────────────────────────────────────────────┘
```

## License

MIT
