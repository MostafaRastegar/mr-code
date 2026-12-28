---
title: Installation
description: Build and run MRCode desktop, browser mode, and mrcode-server remote backend on macOS, Linux, and Windows.
---

# Installation

This guide covers building and running MRCode from source: desktop app, browser frontend, and `mrcode-server` remote backend.

---

## Prerequisites

| Dependency  | Minimum Version | Purpose                                   |
| ----------- | --------------- | ----------------------------------------- |
| **Rust**    | 1.78+           | Tauri backend, Rust crates, remote server |
| **Node.js** | 20+             | Next.js frontend tooling                  |
| **npm**     | 9+              | Package management                        |
| **Git**     | 2.30+           | Cloning and source control                |

---

## Platform-Specific Dependencies

=== "macOS"

    Install Xcode Command Line Tools:

    ```bash
    xcode-select --install
    ```

    Optional build tools:

    ```bash
    brew install cmake pkg-config openssl@3
    ```

    MRCode supports Intel and Apple Silicon Macs.

=== "Linux"

    Debian / Ubuntu:

    ```bash
    sudo apt update
    sudo apt install -y \
        build-essential \
        curl \
        wget \
        file \
        libssl-dev \
        libgtk-3-dev \
        libayatana-appindicator3-dev \
        librsvg2-dev \
        libwebkit2gtk-4.1-dev \
        libjavascriptcoregtk-4.1-dev \
        libsoup-3.0-dev \
        pkg-config
    ```

    Fedora / RHEL:

    ```bash
    sudo dnf install -y \
        gcc gcc-c++ make cmake \
        openssl-devel \
        gtk3-devel \
        libappindicator-gtk3-devel \
        librsvg2-devel \
        webkit2gtk4.1-devel \
        javascriptcoregtk4.1-devel \
        libsoup3-devel \
        pkg-config
    ```

    Arch Linux:

    ```bash
    sudo pacman -S --needed \
        base-devel \
        curl wget file \
        openssl \
        gtk3 \
        libappindicator-gtk3 \
        librsvg \
        webkit2gtk-4.1 \
        pkg-config
    ```

    !!! warning "WebKitGTK version"
        Tauri 2 requires `webkit2gtk-4.1`, not 4.0.

=== "Windows"

    1. Install [Visual Studio Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **Desktop development with C++** workload.
    2. Install the [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) if missing (usually preinstalled on Windows 11).

    !!! tip "WSL"
        You can run the browser frontend and `mrcode-server` inside WSL 2. The desktop GUI requires a Windows build or WSLg/X server.

---

## Install Rust

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
source "$HOME/.cargo/env"
rustc --version
cargo --version
```

The repository includes `@tauri-apps/cli` as a dev dependency; a global Tauri CLI is optional:

```bash
cargo install tauri-cli
# or use the npm scripts
```

---

## Clone and Install

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install
```

### Optional: vendor Node.js binaries

The extension host can use bundled Node.js binaries:

```bash
npm run download-node       # current host platform
npm run download-node:all   # all supported platforms
```

---

## Run the Desktop App

<!-- SCREENSHOT: screenshots/getting-started/desktop-window.png -->
!!! screenshot "Desktop app → first launch with the welcome window"
    Capture the MRCode desktop window right after `npm run tauri:dev` starts, showing the empty workspace, Activity Bar, and title bar.

```bash
npm run tauri:dev
```

This starts the Next.js dev server on `http://localhost:1420`, compiles the Rust backend, and launches the Tauri window.

Build production bundles:

```bash
npm run tauri:build
OR
CARGO_PROFILE_RELEASE_LTO=thin \
CARGO_PROFILE_RELEASE_CODEGEN_UNITS=16 \
CARGO_PROFILE_RELEASE_INCREMENTAL=true \
npm run tauri:build
```

Outputs under `src-tauri/target/release/bundle/`: `.deb`/`.AppImage` on Linux, `.dmg`/`.app` on macOS, `.msi`/`.exe` on Windows.

---

## Run Browser Mode

<!-- SCREENSHOT: screenshots/getting-started/browser-mode-window.png -->
!!! screenshot "Browser → http://localhost:1420 → editor shell"
    Capture the browser tab at localhost:1420 showing the editor shell without Tauri window controls.

```bash
npm run dev
# http://localhost:1420
```

Or build and preview the static export:

```bash
npm run build
npm run preview
```

Browser mode requirements:

- Chromium-based browser (Chrome, Chromium, Edge) for File System Access API folder/file pickers
- `localhost` or HTTPS secure context
- OPFS fallback is used when directory picker APIs are unavailable

---

## Run `mrcode-server`

```bash
npm run server
# or
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

With authentication:

```bash
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN
MRCODE_SERVER_TOKEN=YOUR_TOKEN npm run server -- --host 0.0.0.0 --port 7331
```

Release binary:

```bash
cargo build -p mrcode-remote --release
./target/release/mrcode-server --host 127.0.0.1 --port 7331
```

Options:

| Option          | Default     | Description                                           |
| --------------- | ----------- | ----------------------------------------------------- |
| `--host`        | `127.0.0.1` | Bind interface                                        |
| `--port`        | `7331`      | TCP port                                              |
| `--token`       | unset       | Bearer token for `/rpc` and `/events` (overrides env) |
| `--help` / `-h` | —           | Show usage                                            |

Requirements on the server machine:

- `opencode` >= 2.6.0 for Agent features, or set `OPENCODE_BINARY`
- A valid Git repository for Git operations
- A shell (`$SHELL` or `/bin/bash`) for terminal sessions

Security: bind to loopback unless needed, use `--token` for non-loopback access, and place behind an SSH tunnel or TLS reverse proxy for untrusted networks. The server can access files and spawn shells with the server account's privileges.

---

## Verification

1. **Desktop** — MRCode opens, Explorer **Open Folder** loads a folder, a file opens in Monaco, `Ctrl/Cmd+S` saves, and the terminal runs commands.
2. **Browser** — `http://localhost:1420` loads, **Open Folder** opens a workspace (File System Access or OPFS), and editing/search works.
3. **Remote** — `curl http://127.0.0.1:7331/health` returns JSON; connecting from the Remote Server dialog lets you open a server folder and use terminal/Git/Agent.

---

## Troubleshooting

??? tip "Rust compilation is slow on first build"
Use `sccache` to cache build artifacts:

    ```bash
    cargo install sccache
    export RUSTC_WRAPPER=sccache
    npm run tauri:dev
    ```

??? tip "Port 1420 already in use"
Stop the existing dev server or change the `dev` script port in `package.json` and update `build.devUrl` in `src-tauri/tauri.conf.json` to match.

!!! warning "Linux WebKit2GTK mismatch"
Tauri 2 requires `webkit2gtk-4.1`. If only 4.0 is available, upgrade the distribution or add a repository providing 4.1.

!!! warning "Windows linker error"
Install MSVC Build Tools with the Desktop C++ workload and restart the terminal.

??? tip "Browser folder picker unavailable"
Use Chrome/Chromium/Edge on localhost or HTTPS. Otherwise MRCode falls back to the OPFS workspace.

??? tip "Remote server unreachable"
Check the URL/port, firewall, CORS proxy behavior, and token. If the frontend is HTTPS, use HTTPS for the server or run locally over HTTP.

---

## Next Steps

- [Quick Start](quick-start.md)
- [Browser Mode and Remote Backend](../architecture/remote-development.md)
- [Configuration Options](../reference/configuration-options.md)
