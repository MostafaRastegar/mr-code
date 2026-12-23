# Installation Guide

This guide covers building and running MRCode as a desktop application, running the browser frontend, and starting the `mrcode-server` remote backend.

---

## Prerequisites

| Dependency | Minimum Version | Purpose |
|---|---|---|
| **Rust** | 1.78+ | Tauri backend, Rust crates, remote server |
| **Node.js** | 20+ | Next.js frontend tooling |
| **npm** | 9+ | Package management |
| **Git** | 2.30+ | Cloning the repository, source control testing |

### Install Rust (Cargo)

If `cargo` is not installed, install it with [rustup](https://rustup.rs/):

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh -s -- -y
source "$HOME/.cargo/env"
cargo --version
rustc --version
```

On Windows, use [rustup-init.exe](https://win.rustup.rs/x86_64) instead.

### Platform-specific dependencies

#### Linux (Ubuntu/Debian)

```bash
sudo apt update
sudo apt install -y \
  libwebkit2gtk-4.1-dev \
  libjavascriptcoregtk-4.1-dev \
  libsoup-3.0-dev \
  build-essential \
  curl \
  wget \
  file \
  libssl-dev \
  libgtk-3-dev \
  libayatana-appindicator3-dev \
  librsvg2-dev \
  pkg-config
```

Tauri 2 requires WebKitGTK 4.1. If your distribution only provides 4.0, upgrade the distribution or add a newer package repository.

#### macOS

```bash
xcode-select --install
brew install cmake pkg-config openssl@3
```

#### Windows

1. Install [Microsoft Visual C++ Build Tools](https://visualstudio.microsoft.com/visual-cpp-build-tools/) with the **Desktop development with C++** workload.
2. Install the [WebView2 Runtime](https://developer.microsoft.com/en-us/microsoft-edge/webview2/) if it is not already present.

---

## Clone the Repository

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install
```

This installs Next.js, React, Monaco, xterm.js, Tauri API/CLI packages, and test tooling.

---

## Desktop Application

### Development

```bash
npm run tauri:dev
```

This starts the Next.js dev server on `http://localhost:1420`, compiles the Rust backend, and launches the Tauri window with hot reload.

The first Rust build can take several minutes; later builds are incremental. Optional:

```bash
npm run download-node:all   # vendor Node.js binaries for the extension host
```

### Production bundle

```bash
npm run tauri:build
```

Outputs are written under:

- **Linux:** `src-tauri/target/release/bundle/deb/`, `appimage/`
- **macOS:** `src-tauri/target/release/bundle/dmg/`, `macos/`
- **Windows:** `src-tauri/target/release/bundle/msi/`, `nsis/`

---

## Browser Mode

Run the Next.js frontend directly:

```bash
npm run dev
# http://localhost:1420
```

Or test a static production export:

```bash
npm run build
npm run preview
```

### Browser requirements

- Chromium-based browser (Chrome, Chromium, Edge) for File System Access API folder/file pickers
- Secure context: `http://localhost` / `http://127.0.0.1` for development, or HTTPS in production
- Browsers without directory picker support fall back to an OPFS workspace under `/browser/BrowserWorkspace`

In the browser:

- **Open Folder** opens local files through File System Access (or OPFS fallback)
- **Remote Server** opens the remote connection dialog for terminal, Git, Agent, and remote workspaces

---

## Remote Backend (`mrcode-server`)

`mrcode-server` is built from `crates/mrcode-remote`. It can run on the same machine or on a remote machine/container.

### Run from the workspace

```bash
npm run server
# or
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

### Build a reusable binary

```bash
cargo build -p mrcode-remote --release
./target/release/mrcode-server --host 127.0.0.1 --port 7331
```

### Options

```bash
mrcode-server [--host 127.0.0.1] [--port 7331] [--token TOKEN]
```

- `--host` defaults to `127.0.0.1`
- `--port` defaults to `7331`
- `--token` enables bearer-token authentication; `MRCODE_SERVER_TOKEN` supplies the same value via environment
- `--help` prints usage

### Remote server requirements

- Node.js/OpenCode is only needed on the server for Agent features (`opencode` binary, minimum version 2.6.0; override path with `OPENCODE_BINARY`)
- Git operations use the native `git2` library and need a valid repository on the server filesystem
- Terminal sessions use the server account's `$SHELL` or `/bin/bash`

For remote access, prefer an SSH tunnel or a TLS reverse proxy. See [Browser and Remote Backend](../architecture/remote-development.md).

---

## Verify the Installation

### Desktop

1. The MRCode window opens with Activity Bar, Explorer, editor area, panels, and status bar.
2. **Open Folder** in Explorer selects a folder and shows the file tree.
3. Open a file, edit it, and press `Ctrl/Cmd+S` to save.
4. Toggle the terminal and run a command.

### Browser

1. Open `http://localhost:1420`.
2. **Open Folder** creates or opens a workspace; create a file from the Explorer toolbar.
3. Edit and save (`Ctrl/Cmd+S`); search should find the saved content.
4. Open **Remote Server**, connect to `http://127.0.0.1:7331`, and open a server folder path.
5. Toggle the terminal and run `echo hello`; Source Control should show changes for a Git repository.

### Remote server health

```bash
curl http://127.0.0.1:7331/health
# {"ok":true,"name":"mrcode-server","version":"0.3.0"}
```

---

## Troubleshooting

### `tauri: not found`

Use the repository scripts (`npm run tauri:dev` / `npm run tauri:build`) which invoke the local `@tauri-apps/cli`, or install the CLI:

```bash
cargo install tauri-cli
```

### Rust compilation is slow on first build

The initial build compiles the Tauri and workspace dependency tree. Use `sccache` to cache compilation artifacts:

```bash
cargo install sccache
export RUSTC_WRAPPER=sccache
npm run tauri:dev
```

### `webkit2gtk-4.1` not found on Linux

Install the 4.1 development package. Ensure `pkg-config --modversion webkit2gtk-4.1` succeeds; Tauri 2 does not use 4.0.

### Port 1420 is already in use

Stop the existing dev server or change the port in `package.json` and update `build.devUrl` in `src-tauri/tauri.conf.json` to match.

### Browser folder picker unavailable

Use a Chromium-based browser on `localhost` or HTTPS. Without `showDirectoryPicker`, MRCode falls back to OPFS so editing still works, but real local folders require the File System Access API.

### Browser terminal/Git/Agent says remote server is not connected

Start `mrcode-server`, then click the **Remote Server** button in Explorer or the status bar, enter its URL and token, and connect. For Git, open a remote workspace folder rather than a `/browser/...` local folder.

### Remote browser connection fails

- Verify server is running and listening on the expected host/port.
- Check `curl http://<host>:<port>/health`.
- If a token is configured, enter the same token in the Remote dialog.
- Confirm CORS/preflight is not blocked by an intermediate proxy.
- If the app is served over HTTPS, the browser may block plain HTTP requests to the remote server; use HTTPS for the server endpoint via a reverse proxy.

### `cargo` or `node` not found

Install Rust via [rustup](https://rustup.rs/) and Node.js 20+ (for example with `nvm install 20`), then restart the terminal.

---

## Quick Command Reference

```bash
# Desktop
npm run tauri:dev
npm run tauri:build

# Browser
npm run dev
npm run build
npm run preview

# Remote backend
npm run server
cargo build -p mrcode-remote --release

# Checks
npx tsc --noEmit
npm test
npm run lint
cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
```

---

## Next Steps

- [Quick Start](quick-start.md) — desktop, browser, and remote workflows
- [Features](features.md) — current capabilities and limits
- [Browser and Remote Backend](../architecture/remote-development.md) — protocol and architecture
