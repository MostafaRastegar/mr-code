# MRCode

> **The code editor you can take apart.**
> A familiar VS Code experience on top of a Rust core that ships as libraries — swap the editor, replace the terminal, embed the session in your own app, or run the editor in a browser with a remote backend.

[![License: MIT](https://img.shields.io/badge/License-MIT-yellow.svg)](https://opensource.org/licenses/MIT)
[![CI](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml/badge.svg)](https://github.com/dmware-net/mrcode/actions/workflows/ci.yml)
[![Rust](https://img.shields.io/badge/rust-%23000000.svg?style=flat&logo=rust&logoColor=white)](https://www.rust-lang.org/)
[![Tauri](https://img.shields.io/badge/tauri-%2324C8DB.svg?style=flat&logo=tauri&logoColor=white)](https://tauri.app/)
[![Next.js](https://img.shields.io/badge/Next.js-000000?style=flat&logo=nextdotjs&logoColor=white)](https://nextjs.org/)

**Ecosystem**

[![crates.io: mrcode-core](https://img.shields.io/crates/v/mrcode-core?label=mrcode-core)](https://crates.io/crates/mrcode-core)
[![crates.io: mrcode-lsp](https://img.shields.io/crates/v/mrcode-lsp?label=mrcode-lsp)](https://crates.io/crates/mrcode-lsp)
[![crates.io: mrcode-dap](https://img.shields.io/crates/v/mrcode-dap?label=mrcode-dap)](https://crates.io/crates/mrcode-dap)
[![crates.io: mrcode-extension-host](https://img.shields.io/crates/v/mrcode-extension-host?label=mrcode-extension-host)](https://crates.io/crates/mrcode-extension-host)
[![crates.io: mrcode-terminal](https://img.shields.io/crates/v/mrcode-terminal?label=mrcode-terminal)](https://crates.io/crates/mrcode-terminal)
[![crates.io: mrcode-session](https://img.shields.io/crates/v/mrcode-session?label=mrcode-session)](https://crates.io/crates/mrcode-session)
[![npm: @mrcode/monaco-wasm](https://img.shields.io/npm/v/@mrcode/monaco-wasm?label=monaco-wasm)](https://www.npmjs.com/package/@mrcode/monaco-wasm)
[![npm: mrcode-extension-host](https://img.shields.io/npm/v/mrcode-extension-host?label=extension-host)](https://www.npmjs.com/package/mrcode-extension-host)
[![PyPI: mrcode-core](https://img.shields.io/pypi/v/mrcode-core?label=mrcode-core%20python)](https://pypi.org/project/mrcode-core/)

---

## Documentation

📖 **Full documentation and user guides: [dmware-net.github.io/mrcode](https://dmware-net.github.io/mrcode/)**

- [Getting Started](https://dmware-net.github.io/mrcode/getting-started/installation/)
- [User Guide and Interface Tour](https://dmware-net.github.io/mrcode/user-guide/ui-tour/)
- [MRCode Agent Guide](https://dmware-net.github.io/mrcode/agent/overview/)
- [Extensions](https://dmware-net.github.io/mrcode/extensions/installing-extensions/)
- [Extension Development](https://dmware-net.github.io/mrcode/extension-development/getting-started/)
- [Architecture](https://dmware-net.github.io/mrcode/architecture/overview/)
- [Reference](https://dmware-net.github.io/mrcode/reference/cli-commands/)

---

## Three ways to run MRCode

| Mode | Best for | How it works |
|---|---|---|
| **Desktop app** | Full local IDE experience | Tauri 2 desktop shell + Next.js/React UI + Rust backend |
| **Browser editor** | Editing local files without installing the desktop app | Next.js static frontend; local files via File System Access API (with OPFS fallback) |
| **Browser + remote server** | Terminal, Git, Agent, and remote workspaces from any browser | Browser client connects to `mrcode-server` for RPC and live events |

The browser frontend and desktop app share the same React/Monaco/xterm codebase. When running outside Tauri, `src/lib/tauri.ts` routes commands to the browser backend instead of the desktop IPC layer.

---

## Built for two audiences

| If you want to… | MRCode gives you |
|---|---|
| **Edit code, fast** | A VS Code-like desktop app backed by a native Rust core |
| **Keep your existing extensions** | A Node.js extension host with the `vscode.*` API, sandboxed by default |
| **Work from a browser** | Local-file editing in Chromium-based browsers, or a remote workspace over HTTP |
| **Run terminal, Git, and Agent remotely** | `mrcode-server`: PTY terminals, git2 operations, OpenCode agent, remote file operations, and search |
| **Build your own tool on top** | Reusable Rust crates for text storage, LSP, DAP, terminal, extension hosting, session, agent, and remote serving |

---

## For users

- **Familiar UI.** Monaco editor, xterm.js terminal, VS Code-style activity bar, sidebar, panels, multi-column layouts, and CSS-variable theming.
- **Real files in the browser.** Open a local folder with the File System Access API. Handles are stored in IndexedDB so the workspace can be restored on reload. Browsers without the API fall back to OPFS.
- **Remote backend for heavy features.** Connect to `mrcode-server` to get a real PTY terminal, Git status/diff/stage/commit/branch/push/pull, OpenCode Agent sessions, remote workspaces, search, and replace.
- **Extension host.** Node.js extension runtime with VS Code-compatible APIs, activation events, contributions, marketplace/VSIX installation, and OS-keyring secret storage.
- **Integrated terminal.** Multiple PTY-backed terminals with xterm.js rendering, resize propagation, and graceful shutdown.
- **Git integration.** Native `git2` operations with SCM view, branch switcher, commit history, and diff viewer.
- **Agent integration.** OpenCode server lifecycle management with streaming events, permissions, sessions, models, forms, shells, and integrations.
- **Cross-platform desktop builds.** macOS, Linux, and Windows through Tauri 2.

### Browser mode

Run the frontend directly:

```bash
npm run dev
# open http://localhost:1420
```

In the browser:

1. Click **Open Folder** in Explorer to pick a real local folder (Chromium/Chrome/Edge; localhost or HTTPS is required for File System Access API).
2. Edit, create, rename, delete, copy, search, and replace files locally in the browser.
3. For terminal, Git, Agent, and remote workspaces, click **Remote Server** (plug icon in Explorer or **Offline** in the status bar) and connect to `mrcode-server`.

### Remote backend

Start the remote server:

```bash
npm run server
# equivalent to:
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

With authentication enabled:

```bash
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN
# or
MRCODE_SERVER_TOKEN=YOUR_TOKEN npm run server -- --host 0.0.0.0 --port 7331
```

Then in the browser Remote dialog enter the server URL and token, connect, and open a folder path on the server.

`mrcode-server` provides:

- `POST /rpc` — JSON command endpoint
- `GET /events` — Server-Sent Events stream for terminal output, Agent events, and status updates
- `GET /health` — Health check

The server exposes filesystem and PTY access on the machine where it runs. Bind it to `127.0.0.1` unless you intentionally need remote access, and use `--token` whenever it is reachable beyond localhost. Put it behind an SSH tunnel or TLS reverse proxy for untrusted networks.

See [Browser and Remote Backend](docs/architecture/remote-development.md) for protocol and architecture details.

---

## For developers: an IDE that ships as a kit, not a black box

Every subsystem is a separate crate with a clean API. The desktop app and remote server are compositions of those crates.

```toml
[dependencies]
mrcode-core           = "0.3"   # rope text buffer, app directories
mrcode-lsp            = "0.3"   # LSP client, manager, pool
mrcode-dap            = "0.3"   # Debug Adapter Protocol
mrcode-terminal       = "0.3"   # PTY lifecycle, event sender trait
mrcode-extension-host = "0.3"   # sandbox, IPC, permissions, rate limiter
mrcode-session        = "0.3"   # workspace, configuration, lifecycle
mrcode-agent          = "0.3"   # OpenCode server lifecycle and event bridge
```

The workspace also contains `mrcode-remote`, which builds the `mrcode-server` binary used by browser clients.

```rust
use mrcode_core::{TextBuffer, AppDirectories};

let buffer = TextBuffer::new("Hello, world!");
println!("{} chars", buffer.len_chars());

let dirs = AppDirectories::resolve(None);
println!("Config dir: {:?}", dirs.config_dir);
```

```rust
use mrcode_lsp::LspManager;

#[tokio::main]
async fn main() {
    let manager = LspManager::new();
    manager.register_server("rust", "rust-analyzer", vec!["--stdio".into()]).await;
}
```

Tauri and agent integration are feature-gated where applicable:

```toml
mrcode-terminal = { version = "0.3", features = ["tauri"] }
```

See the [Library Guide](docs/library-guide.md) for examples.

### The crates and packages

| Crate / package | What it gives you |
|---|---|
| [`mrcode-core`](https://crates.io/crates/mrcode-core) | Rope-based `TextBuffer`, `AppDirectories`, `CoreError` |
| [`mrcode-lsp`](https://crates.io/crates/mrcode-lsp) | LSP client, manager, connection pool |
| [`mrcode-dap`](https://crates.io/crates/mrcode-dap) | Debug Adapter Protocol client, manager, pool |
| [`mrcode-extension-host`](https://crates.io/crates/mrcode-extension-host) | Host manager, IPC, sandbox, permissions, rate limiter, secrets |
| [`mrcode-terminal`](https://crates.io/crates/mrcode-terminal) | Terminal manager, PTY lifecycle, `TerminalEventSender` trait |
| [`mrcode-session`](https://crates.io/crates/mrcode-session) | Session manager, extension lifecycle, workspace, configuration |
| `mrcode-agent` (workspace) | OpenCode binary detection, process lifecycle, SSE events, sessions, permissions, API bridge |
| `mrcode-remote` (workspace binary) | `mrcode-server` HTTP RPC + SSE backend for browser clients |
| `@mrcode/monaco-wasm` (npm) | Rust/WASM syntax tokenizer for Monaco |
| `mrcode-extension-host` (npm) | Node.js extension host runtime |
| `mrcode-core` (PyPI) | Python bindings for core types |

---

## For hackers: replace anything

| Subsystem | Default | Swap for |
|---|---|---|
| **Editor** | Monaco | A WebGL renderer, a Vim core, or a plain text editor |
| **Extension host** | Node.js + NNG IPC | A Wasm runtime, a Lua engine, or nothing at all |
| **Terminal** | xterm.js + `portable-pty` | Alacritty, your own ANSI parser, or a streamed remote terminal |
| **UI framework** | Next.js 16 (React 19) | React, Solid, Vue, or raw DOM |
| **Session state** | `mrcode-session` with Tauri | The same crate without Tauri, for headless CI |
| **Text storage** | `ropey` (`mrcode-core::TextBuffer`) | A gap buffer, a piece table, or a CRDT |
| **LSP client** | `mrcode-lsp::LspManager` | Direct `LspClient` use, or a custom protocol handler |
| **Remote backend** | `mrcode-server` HTTP RPC + SSE | Your own transport or server implementing the same RPC methods |

### Recipes

- **Headless CI runner** — use `mrcode-session` without the `tauri` feature to scan workspaces, run extensions, and emit diagnostics as JSON.
- **Custom terminal UI** — implement `TerminalEventSender` from `mrcode-terminal` and forward PTY output to a websocket, log file, or your own renderer.
- **Embed in your own Tauri app** — pull in `mrcode-session` with the `tauri` feature for the IDE session inside your application.
- **Remote IDE in a browser** — serve the Next.js static export and connect it to `mrcode-server`; local file editing uses the File System Access API.
- **Custom agent integration** — use `mrcode-agent::{AgentManager, EventEmitter}` and forward events to Tauri, SSE, WebSocket, or logs.

Code examples for each are in [docs/library-guide.md](docs/library-guide.md).

---

## Design principles

1. **Everything is a library.** The desktop app, browser client, and remote server are composition layers over reusable crates.
2. **APIs over implementations.** Interfaces such as `TerminalEventSender`, `LspClient`, `TextBuffer`, and `EventEmitter` let you swap implementations.
3. **VS Code compatibility is a feature, not a constraint.** Supported VS Code extensions run on the Node.js extension host, while the core stays independent.
4. **Security by default.** Extension permissions are deny-by-default and sandboxed; the remote server is localhost-only by default and supports token authentication.
5. **Local-first browser editing.** Local browser workspaces stay local; only explicitly remote operations leave the browser.

---

## Architecture

```
┌──────────────────────────────────────────────────────────────────────┐
│                    Desktop (Tauri)  OR  Browser                     │
│  ┌────────────────────────────────────────────────────────────────┐  │
│  │  Next.js 16 / React 19 frontend                                │  │
│  │  Monaco Editor · xterm.js · Activity Bar · Sidebar · Panels    │  │
│  │  CSS custom properties (VS Code theme compat)                  │  │
│  └───────────────┬───────────────────────────────┬────────────────┘  │
│                  │ Tauri IPC (invoke/emit)        │ fetch RPC + SSE   │
│                  │ when running in Tauri          │ when in browser   │
│  ┌───────────────▼────────────────┐  ┌───────────▼────────────────┐  │
│  │  Rust binary (src-tauri)       │  │  Browser backend           │  │
│  │  SessionManager                │  │  Local FS (FileSystem API  │  │
│  │  Command handlers              │  │  + OPFS + IndexedDB)       │  │
│  │  Terminal / Git / Agent / ...   │  │  Built-in commands/state   │  │
│  └───────────────┬────────────────┘  └───────────┬────────────────┘  │
│                  │ depends on                    │ HTTP RPC / SSE     │
│  ┌───────────────▼────────────────┐  ┌───────────▼────────────────┐  │
│  │  Cargo library crates          │  │  mrcode-server             │  │
│  │  core, lsp, dap, extension-host│  │  mrcode-remote             │  │
│  │  terminal, session, agent      │  │  · PTY terminals           │  │
│  └────────────────────────────────┘  │  · Git (git2)              │  │
│                                      │  · Agent (mrcode-agent)    │  │
│                                      │  · Files/search/workspace  │  │
│                                      └────────────────────────────┘  │
└──────────────────────────────────────────────────────────────────────┘
        │ NNG IPC (serde_json)
  ┌─────┴──────────┬─────────────────┐
  │ Extension Host │ LSP / DAP       │
  │ Node.js        │ language servers│
  └────────────────┴─────────────────┘
```

### Stack at a glance

**Frontend** — Next.js 16 (React 19), Zustand-backed stores, Monaco Editor, xterm.js, @tabler/icons-react, CSS custom properties.

**Desktop backend** — Tauri 2, Rust, NNG IPC with `serde_json` for extension host/LSP communication, `ropey` text buffers, `git2`, `portable-pty`, `tracing`, `thiserror`, ripgrep-based search.

**Browser backend** — File System Access API + OPFS + IndexedDB for local workspaces; HTTP JSON RPC + Server-Sent Events for remote workspaces and heavy features.

**Extension runtime** — separate Node.js process, NNG REQ/REP IPC, VS Code API compatibility, OS-keyring-backed `SecretStorage`, deny-by-default permissions and sandboxing.

---

## Quickstart

### Prerequisites

- Rust 1.78+ with `cargo` (install via [rustup](https://rustup.rs/))
- Node.js 20+ and `npm`
- Platform-specific dependencies:
  - **Linux:** `libwebkit2gtk-4.1-dev`, `libssl-dev`, `libgtk-3-dev`, `libayatana-appindicator3-dev`, `librsvg2-dev`, `patchelf`
  - **macOS:** Xcode Command Line Tools
  - **Windows:** Microsoft Visual C++ Build Tools, WebView2 runtime

See the [Installation Guide](docs/getting-started/installation.md) for full setup details (including Rust/Cargo install and Linux system packages).

### Desktop development

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install

npm run tauri:dev        # development with hot reload
npm run tauri:build      # production bundle
```

Production artefacts land in `src-tauri/target/release/bundle/`.

### Browser development and remote server

```bash
npm run dev              # Next.js frontend on http://localhost:1420
npm run server           # mrcode-server on http://127.0.0.1:7331
```

Test a production frontend export with:

```bash
npm run build
npm run preview
```

### Test and check

```bash
npx tsc --noEmit
npm test
npm run build

cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
```

---

## Project layout

```
mrcode/
├── Cargo.toml
├── crates/
│   ├── mrcode-core/          # TextBuffer, AppDirectories, core types
│   ├── mrcode-lsp/           # LSP client, manager, pool
│   ├── mrcode-dap/           # Debug Adapter Protocol
│   ├── mrcode-extension-host/# Extension host management, sandbox, IPC
│   ├── mrcode-terminal/      # Terminal manager and PTY lifecycle
│   ├── mrcode-session/       # Session, workspace, configuration
│   ├── mrcode-agent/         # OpenCode agent server manager
│   └── mrcode-remote/        # mrcode-server remote backend binary
├── src-tauri/                # Tauri desktop binary
├── src/
│   ├── app/                  # Next.js App Router
│   ├── components/           # React UI components
│   ├── lib/browser/          # Browser FS, remote client, built-ins, event bus
│   ├── lib/agent/            # Frontend agent controller/API
│   └── stores/               # Zustand-backed stores
├── monaco-wasm/              # Monaco WASM tokenizer
├── extension-host/           # Node.js extension runtime
├── packages/                 # npm and PyPI wrappers
├── documentation/            # MkDocs documentation site
└── docs/                     # Detailed project documentation
```

---

## Extension compatibility

MRCode's extension host is a Node.js runtime implementing the `vscode.*` API surface. Extensions are first-class and sandboxed.

| Extension type | Compatibility | Notes |
|---|---|---|
| Pure JavaScript / TypeScript | Full | ESLint, Prettier, GitLens, and similar extensions |
| Native Node modules | Full | Python extension, C/C++ tools |
| Language providers | Full | 18+ provider types via IPC |
| Webview extensions | Partial | Tauri webview API |
| Electron API users | Partial | Shim layer for common APIs |
| Proprietary (Microsoft) | Reimplement | Copilot, IntelliCode |

**Language providers supported with two-way IPC:** Hover, Completion, Diagnostics, SignatureHelp, Rename, CodeLens, CodeActions, Formatting, DocumentHighlights, FoldingRanges, SemanticTokens, DocumentSymbols, WorkspaceSymbols, Definitions, References, DocumentLinks, ColorPresentations, InlineCompletions.

**Extras MRCode adds on top of the VS Code API:**

- **Sandbox declarations** — extensions declare filesystem, network, and shell permissions in `package.json`. Denied by default.
- **Rate limiting** — built-in per-extension quota.
- **OS keyring access** — `vscode.SecretStorage` is backed by the OS-native keyring.
- **Hot reload** — extensions reload without restarting the editor.

---

## Security

- **Deny-by-default sandbox** — extensions start with no permissions.
- **Platform sandboxes** — macOS resource limits, Linux `bubblewrap` where available, Windows Job Objects.
- **Path validation** — desktop filesystem access is checked against the workspace allowlist.
- **VSIX hardening** — Zip-Slip prevention, SHA256 hash check, `package.json` cross-validation.
- **OS keyring** — extension secrets are stored via the OS-native keyring.
- **Crash recovery** — extension host restarts with exponential backoff (max 3 attempts).
- **Stale IPC cleanup** — orphaned socket files and pending requests are reaped automatically.
- **Node.js verification** — bundled Node binary is hash-verified on startup.
- **Remote server** — localhost bind by default; optional bearer token via `--token` or `MRCODE_SERVER_TOKEN`. Run over SSH tunnel or TLS reverse proxy on untrusted networks.

See [SECURITY.md](SECURITY.md) for the disclosure process.

---

## Documentation

- [Getting Started](docs/getting-started/getting-started.md)
- [Installation](docs/getting-started/installation.md)
- [Quick Start](docs/getting-started/quick-start.md)
- [Features](docs/getting-started/features.md)
- [Browser and Remote Backend](docs/architecture/remote-development.md)
- [Architecture Overview](docs/architecture/overview.md)
- [IPC Design](docs/architecture/ipc-design.md)
- [Extension System](docs/architecture/extension-system.md)
- [UI System](docs/architecture/ui-system.md)
- [LSP Integration](docs/architecture/lsp-integration.md)
- [Library Guide](docs/library-guide.md)
- [Documentation Index](docs/README.md)
- [Documentation Site Source](documentation/docs/index.md) — published at <https://dmware-net.github.io/mrcode/> via GitHub Pages
- [Agent Extension](extensions/mrc-agent/README.md) — MRCode Agent sidebar, Agent Center, and settings

---

## Contributing

MRCode is a community project. Contributions are welcome — whether you're fixing a bug, adding a feature, or replacing an entire subsystem.

**Adding a new crate**

1. Create `crates/my-crate/` with a `Cargo.toml` that inherits `[workspace.package]`.
2. Add `"crates/my-crate"` to `[workspace].members` in the root `Cargo.toml`.
3. Write a `README.md` with install instructions and a usage example.
4. Add tests/examples where practical.
5. Open a PR. CI checks formatting, clippy, tests, docs, and `cargo publish --dry-run` where applicable.

**Replacing a subsystem**

1. Open an issue describing your use case.
2. We'll help you identify the minimal API surface to implement.
3. Submit a PR. Hackability beats backwards compatibility in pre-1.0 releases.

Full guidelines in [CONTRIBUTING.md](CONTRIBUTING.md).

---

## License

[MIT](LICENSE)
