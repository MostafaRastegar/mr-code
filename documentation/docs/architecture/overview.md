# Architecture Overview

MRCode is a high-performance code editor built as a native desktop application using **Tauri v2** (Rust) for the backend, **React** for the UI layer, and **Monaco Editor** for the code editing experience. This document provides a bird's-eye view of the system design, process model, and technology choices that power MRCode.

---

## High-Level Architecture

```mermaid
graph TB
    subgraph "Renderer Process (WebView)"
        UI[React UI Layer]
        Monaco[Monaco Editor]
        XTerm[xterm.js Terminal]
        Stores[Zustand Stores]
        UI --> Monaco
        UI --> XTerm
        UI --> Stores
    end

    subgraph "Main Process (Rust / Tauri)"
        Commands[Tauri Command Modules]
        Registries[Feature Registries]
        Session[Session Manager]
        LSP[LSP Manager]
        Terminal[Terminal Manager<br/>portable-pty]
        Debug[Debug Manager]
        Git[Git Operations<br/>git2]
        Watcher[File Watcher<br/>notify]
        Monitor[Resource Monitor<br/>sysinfo]
        TreeSitter[Syntax Parser<br/>tree-sitter]
        TextBuffer[Text Buffer<br/>ropey]
        Commands --> Registries
        Commands --> Session
        Commands --> LSP
        Commands --> Terminal
        Commands --> Debug
        Commands --> Git
    end

    subgraph "Extension Host (Node.js)"
        ExtAPI[VS Code Compatibility API]
        ExtRunner[Extension Runner]
        ExtSandbox[Sandbox / Permissions]
        ExtAPI --> ExtRunner
        ExtRunner --> ExtSandbox
    end

    subgraph "Language Servers"
        LS1[rust-analyzer]
        LS2[pyright]
        LS3[gopls]
        LS4[vscode-json-ls]
    end

    UI -->|"Tauri IPC (JSON)"| Commands
    Commands -->|"Tauri Events"| UI
    Commands -->|"NNG IPC (req/rep)"| ExtAPI
    ExtAPI -->|"NNG IPC (req/rep)"| Commands
    LSP -->|"JSON-RPC / stdio"| LS1
    LSP -->|"JSON-RPC / stdio"| LS2
    LSP -->|"JSON-RPC / stdio"| LS3
    LSP -->|"JSON-RPC / stdio"| LS4
```

---

## Browser Mode and Remote Backend

The frontend can also run outside Tauri. `src/lib/tauri.ts` detects the runtime and routes calls to the browser backend:

- `/browser/...` paths use the File System Access API with OPFS fallback and IndexedDB handle storage.
- Terminal, Git, Agent, and remote workspace commands use `mrcode-server` from `crates/mrcode-remote`.
- `mrcode-server` exposes `POST /rpc`, `GET /events` (SSE), and `GET /health`, reusing `mrcode-terminal`, `mrcode-agent`, and `git2`.

See [Browser Mode and Remote Backend](remote-development.md).

---

## Process Model

MRCode operates as a **multi-process architecture** with three primary processes:

```mermaid
graph LR
    subgraph "OS Process 1"
        Main["Main Process<br/>(Rust + Tauri)"]
    end
    subgraph "OS Process 2"
        Renderer["Renderer Process<br/>(WebView / Chromium)"]
    end
    subgraph "OS Process 3"
        ExtHost["Extension Host<br/>(Node.js)"]
    end
    subgraph "OS Processes 4..N"
        LSP1["Language Server<br/>(per language)"]
    end

    Main <-->|"Tauri IPC"| Renderer
    Main <-->|"NNG sockets"| ExtHost
    Main <-->|"JSON-RPC / stdio"| LSP1
```

| Process | Runtime | Responsibility |
|---|---|---|
| **Main Process** | Rust (Tauri v2) | Core application logic, file I/O, git, terminal PTY, LSP management, extension host supervision, all registries |
| **Renderer Process** | WebView (Chromium) | UI rendering via React, Monaco Editor, xterm.js, user interactions |
| **Extension Host** | Node.js | Runs extensions with VS Code API compatibility, isolated via sandboxing |
| **Language Servers** | Various (per language) | Provide language intelligence (completions, diagnostics, hover, etc.) |

!!! info "Process Isolation"
    Each process runs in its own OS-level address space. The Extension Host is further sandboxed using OS-specific mechanisms: **bubblewrap** on Linux, **sandbox-exec** on macOS, and **Job Objects** on Windows.

---

## Technology Stack

| Layer | Technology | Purpose |
|---|---|---|
| **Backend Runtime** | Rust + Tauri v2 | Native process, system APIs, performance |
| **Frontend Framework** | React | Reactive UI with minimal overhead |
| **Code Editor** | Monaco Editor | Full-featured code editing (same engine as VS Code) |
| **Terminal Emulator** | xterm.js + portable-pty | Integrated terminal with PTY support |
| **IPC (Frontend)** | Tauri IPC (JSON) | Commands and events between WebView and Rust |
| **IPC (Extension Host)** | NNG (nanomsg-next-gen) | High-performance messaging between Rust and Node.js |
| **Serialization** | serde_json | JSON for Tauri IPC, NNG IPC, and remote RPC/SSE |
| **LSP Client** | tower-lsp + lsp-types | Language Server Protocol integration |
| **Git** | git2 (libgit2) | Native git operations without shelling out |
| **Text Buffer** | ropey | Rope data structure for large file editing |
| **Syntax Parsing** | tree-sitter | Incremental syntax tree parsing (scaffolded; `parse()` stub returns empty results pending integration) |
| **File Watching** | notify | Cross-platform filesystem event monitoring |
| **Search** | grep-searcher + ignore | Ripgrep-based search with .gitignore support |
| **Memory Allocator** | mimalloc (default) / jemalloc / system | Configurable high-performance allocators |
| **System Monitoring** | sysinfo | CPU, memory, and disk metrics |
| **Security** | keyring, governor | Secret storage, rate limiting |

---

## Design Principles

### 1. Performance-First

Every architectural decision prioritizes speed and resource efficiency:

- **Target cold start time:** <100ms
- **IPC latency:** <1ms round-trip between frontend and backend
- **Memory allocator:** mimalloc by default, with jemalloc and system allocator as options
- **Remote backend**: optional `mrcode-server` HTTP RPC + SSE for browser deployment
- **Incremental parsing** with tree-sitter planned for syntax highlighting (currently uses LSP semantic tokens)

!!! tip "Allocator Selection"
    MRCode defaults to mimalloc but supports compile-time selection:
    ```toml
    [features]
    default = ["mimalloc-allocator"]
    jemalloc = ["tikv-jemallocator"]
    mimalloc-allocator = ["mimalloc"]
    system-allocator = []
    ```

### 2. VS Code Compatibility

MRCode aims for maximum compatibility with the VS Code ecosystem:

- **Extension API:** Node.js extension host implements the `vscode` namespace
- **Extension format:** Compatible with `.vsix` packages
- **Configuration files:** Reads `settings.json`, `keybindings.json`, `tasks.json`, `launch.json`
- **Theme format:** Supports VS Code TextMate themes
- **Marketplace:** Dynamic GitHub-backed MRCode Marketplace for the repository `extensions/` folder, plus local `.vsix` install support

### 3. Native Experience

Unlike Electron-based editors, MRCode leverages native platform capabilities:

- **Native window management** via Tauri (no Electron overhead)
- **System tray integration** with native menus
- **OS-level sandboxing** for extension security
- **Platform-specific optimizations** (conditional compilation with `#[cfg]`)
- **Native file dialogs** via `tauri-plugin-dialog`

### 4. Modular Architecture

The codebase is organized into well-defined modules with clear boundaries:

- **Registry + Ops pattern:** Every feature has a registry (data store) and ops (operations) module
- **Managed state:** Tauri's `app.manage()` provides dependency injection for all registries
- **Async-first:** All I/O operations use `tokio` for non-blocking execution
- **Event-driven:** Communication between processes uses events and message passing

---

## Project Structure

```
mrcode/
├── src/                          # Frontend (Next.js + React + TypeScript)
│   ├── AppShell.tsx                # Root application component
│   ├── components/               # React UI components
│   │   ├── ActivityBar.tsx    # Left-most icon bar
│   │   ├── Sidebar.tsx        # File explorer, search, git, etc.
│   │   ├── EditorArea.tsx     # Monaco editor tabs and panels
│   │   ├── PanelArea.tsx      # Bottom panel (terminal, output, problems)
│   │   ├── StatusBar.tsx      # Bottom status bar
│   │   ├── CommandPalette.tsx # Ctrl+Shift+P command palette
│   │   ├── Terminal.tsx       # xterm.js terminal wrapper
│   │   ├── GitView.tsx        # Git source control panel
│   │   ├── SearchView.tsx     # File search panel
│   │   ├── DebugView.tsx      # Debug session UI
│   │   └── ...                   # 35+ components total
│   ├── lib/                      # Shared TypeScript utilities
│   │   ├── stores.ts             # Zustand-backed stores (global state)
│   │   ├── settings-store.ts     # Settings management
│   │   ├── keybinding-manager.ts # Keyboard shortcut handling
│   │   ├── language-features/    # Monaco language feature providers
│   │   ├── app-shell/            # Application shell controller
│   │   └── contracts/            # Command and event type definitions
│   └── stores/                   # Additional Zustand-backed stores
│       ├── windowPrompt.ts
│       ├── quickPick.ts
│       └── inputBox.ts
│
├── src-tauri/                    # Backend (Rust / Tauri)
│   ├── src/
│   │   ├── main.rs               # Entry point, command handler registration
│   │   ├── bootstrap.rs          # App setup, registry initialization
│   │   ├── config.rs             # Application directories and configuration
│   │   ├── commands/             # Tauri command modules (registry + ops pairs)
│   │   │   ├── mod.rs            # Module declarations and re-exports
│   │   │   ├── file_ops.rs       # File read/write/delete operations
│   │   │   ├── git_ops.rs        # Git commands (status, commit, push, etc.)
│   │   │   ├── command_registry.rs
│   │   │   ├── command_ops.rs
│   │   │   └── ...               # See Rust Backend docs for full listing
│   │   ├── extension_host/       # Extension host process management
│   │   │   ├── manager.rs        # Process lifecycle (start, stop, restart)
│   │   │   ├── nng_ipc.rs        # NNG socket communication
│   │   │   ├── nng_manager.rs    # IPC connection management
│   │   │   ├── sandbox.rs        # OS-level sandboxing
│   │   │   ├── permissions.rs    # Capability-based permissions
│   │   │   ├── rate_limiter.rs   # API rate limiting
│   │   │   ├── path_validator.rs # Path access validation
│   │   │   └── secrets.rs        # Secure secret storage (keyring)
│   │   ├── lsp/                  # Language Server Protocol
│   │   │   ├── client.rs         # LSP client (JSON-RPC over NNG)
│   │   │   ├── manager.rs        # Multi-server management
│   │   │   └── pool.rs           # Server pool with load balancing
│   │   ├── terminal/             # Pseudo-terminal management
│   │   ├── debug/                # Debug adapter protocol
│   │   ├── session/              # Session and workspace state
│   │   ├── monitoring/           # System resource monitoring
│   │   ├── marketplace/          # Extension marketplace client
│   │   └── watcher.rs            # File system watcher
│   └── Cargo.toml                # Rust dependencies
│
├── extension-host/               # Extension Host (Node.js)
│   └── src/                      # VS Code API compatibility layer
│
└── documentation/                # MkDocs Material documentation
    ├── mkdocs.yml
    └── docs/
```

---

## Bootstrap Sequence

The application initializes through a well-defined bootstrap sequence:

```mermaid
sequenceDiagram
    participant Main as main.rs
    participant Bootstrap as bootstrap.rs
    participant Registries as Feature Registries
    participant Session as SessionManager
    participant ExtHost as Extension Host

    Main->>Main: Initialize LspManager
    Main->>Bootstrap: configure_builder(builder, lsp_manager)
    Bootstrap->>Bootstrap: Register plugins (dialog)
    Bootstrap->>Bootstrap: Manage shared state (FileWatcher, ResourceMonitor, Terminal, Debug)
    Bootstrap->>Bootstrap: setup_app()
    Bootstrap->>Bootstrap: Register AppDirectories
    Bootstrap->>Bootstrap: Build system tray
    Bootstrap->>Session: Create SessionManager
    Bootstrap->>Registries: Register 15 feature registries
    Note over Registries: CommandRegistry, MenuRegistry,<br/>KeybindingRegistry, StatusBarRegistry,<br/>ActivityBarRegistry, LanguageFeaturesRegistry,<br/>FileSystemRegistry, TextDocumentRegistry,<br/>ConfigurationRegistry, SettingsUIRegistry,<br/>DebugConfigurationRegistry, ThemeRegistry,<br/>TaskRegistry, MarketplaceUIRegistry,<br/>TestRunnerRegistry
    Bootstrap->>Session: Spawn async initialization
    Session->>ExtHost: Start Extension Host (when needed)
```

!!! note "Lazy Initialization"
    Language servers are not started at boot time. They are registered as configurations and started lazily when a file of that language is first opened, keeping cold start times minimal.
