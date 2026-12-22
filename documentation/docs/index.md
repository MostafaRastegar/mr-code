---
title: MRCode — A Fast, Lightweight Code Editor
description: A hackable VS Code alternative built with Tauri (Rust), Next.js/React, and Monaco Editor, with local browser editing and a remote backend server.
hide:
  - navigation
  - toc
---

<!-- Hero Section -->
<div class="hero" markdown>

# MRCode

<p class="hero-subtitle">
A hackable Visual Studio Code alternative built with Rust, Tauri, React, and Monaco Editor.<br>
Desktop native performance. Local browser editing. Remote terminal, Git, and Agent backend.
</p>

<div class="hero-buttons">
  <a href="getting-started/installation/" class="primary">Get Started</a>
  <a href="architecture/overview/" class="secondary">Architecture</a>
</div>

</div>

<!-- Feature Badges -->
<div class="badge-row" markdown>
<span class="badge"><span class="badge-icon">:material-monitor:</span> Tauri 2 Desktop</span>
<span class="badge"><span class="badge-icon">:material-web:</span> Browser Mode</span>
<span class="badge"><span class="badge-icon">:material-server:</span> mrcode-server</span>
<span class="badge"><span class="badge-icon">:material-puzzle:</span> VS Code Extensions</span>
</div>

---

## Why MRCode?

MRCode pairs a **Rust backend** with a **Next.js 16 / React 19 frontend** and the same **Monaco Editor** that powers VS Code. It ships as a desktop app, as a static browser frontend, and as a reusable set of Rust crates (`mrcode-core`, `mrcode-lsp`, `mrcode-dap`, `mrcode-extension-host`, `mrcode-terminal`, `mrcode-session`, `mrcode-agent`, `mrcode-remote`).

!!! info "Current version: 0.3.0"
    MRCode is in active development. Core editing, terminal, Git, Agent integration, extension hosting, browser local editing, and the remote backend are implemented. Expect breaking changes before 1.0.

---

## Features

<div class="feature-grid" markdown>

<div class="feature-card" markdown>
### :material-code-braces: Monaco Editor
The same editor engine behind VS Code: multi-cursor editing, find/replace, folding, minimap, tabs, multi-column layouts, and syntax highlighting for 200+ languages.
</div>

<div class="feature-card" markdown>
### :material-web: Local Browser Editing
Open real local folders from a Chromium browser with the File System Access API. Handles persist in IndexedDB; OPFS is the fallback workspace. Files stay local to the browser.
</div>

<div class="feature-card" markdown>
### :material-server: Remote Backend
`mrcode-server` exposes HTTP RPC + Server-Sent Events for PTY terminals, Git (`git2`), OpenCode Agent, remote filesystem operations, search, and replace.
</div>

<div class="feature-card" markdown>
### :material-console: Integrated Terminal
xterm.js rendering with `portable-pty` sessions on desktop or through `mrcode-server` in browser mode. Multiple tabs, resize propagation, themes, and graceful shutdown.
</div>

<div class="feature-card" markdown>
### :material-git: Git Integration
Native Git support via `git2`: status, diff, stage/unstage, commit, branch management, history, discard, push/pull/fetch, and stash operations.
</div>

<div class="feature-card" markdown>
### :material-robot: OpenCode Agent
Managed OpenCode server lifecycle with streaming events, sessions, prompts, permissions, models, commands, shells, and configuration.
</div>

<div class="feature-card" markdown>
### :material-puzzle: Extension Ecosystem
A separate Node.js extension host provides VS Code API compatibility, activation events, contributions, marketplace/VSIX installation, language providers, tree views, and sandboxing.
</div>

<div class="feature-card" markdown>
### :material-laptop: Cross-Platform
Desktop builds for **macOS**, **Linux**, and **Windows** via Tauri 2; the same frontend can be served from any static web host for browser mode.
</div>

</div>

---

## Quick Start

=== "Desktop (from source)"

    ```bash
    # Prerequisites: Rust 1.78+, Node.js 20+, platform Tauri dependencies
    git clone https://github.com/dmware-net/mrcode.git
    cd mrcode
    npm install
    npm run tauri:dev
    ```

=== "Browser mode"

    ```bash
    npm install
    npm run dev
    # open http://localhost:1420
    ```

=== "Remote backend"

    ```bash
    npm run server
    # mrcode-server on http://127.0.0.1:7331

    # optional authentication
    cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331 --token YOUR_TOKEN
    ```

    In the browser, click **Remote Server** in Explorer or the status bar, connect to the server URL, and open a server folder path.

!!! tip "Detailed instructions"
    See the [Installation Guide](getting-started/installation.md) and [Browser and Remote Backend](architecture/remote-development.md).

---

## Architecture Overview

MRCode runs in three compositions over the same frontend and Rust libraries:

```mermaid
graph TB
    subgraph Frontend["Next.js 16 / React 19 Frontend"]
        UI["Monaco Editor + xterm.js + Shell"]
    end

    subgraph Desktop["Desktop (Tauri 2)"]
        IPC["Tauri IPC"]
        FileOps["File Operations"]
        GitOps["Git (git2)"]
        TermOps["Terminal (portable-pty)"]
        Agent["Agent (mrcode-agent)"]
        LSP["LSP / DAP"]
        ExtHost["Node.js Extension Host"]
    end

    subgraph Browser["Browser Backend"]
        LocalFS["Local FS<br/>File System Access / OPFS / IndexedDB"]
        RemoteClient["Remote Client<br/>HTTP RPC + SSE"]
    end

    subgraph Server["mrcode-server (mrcode-remote)"]
        RPC["POST /rpc · GET /events · GET /health"]
        STerm["Terminal (mrcode-terminal)"]
        SGit["Git (git2)"]
        SAgent["Agent (mrcode-agent)"]
        SFs["Filesystem / Search"]
    end

    UI <-->|"Tauri invoke/listen"| IPC
    UI <-->|"invoke/listen wrapper"| LocalFS
    UI <-->|"invoke/listen wrapper"| RemoteClient
    IPC --> FileOps
    IPC --> GitOps
    IPC --> TermOps
    IPC --> Agent
    IPC --> LSP
    IPC --> ExtHost

    RemoteClient -->|"HTTP + SSE"| RPC
    RPC --> STerm
    RPC --> SGit
    RPC --> SAgent
    RPC --> SFs
```

The desktop Rust backend exposes command modules for file operations, Git, terminal, debugging, search, extensions, commands/keybindings, themes, the Agent, and more. Browser mode routes `/browser/...` paths to local browser filesystem APIs and remote commands to `mrcode-server`.

!!! note "Deep dive"
    Read [Architecture Overview](architecture/overview.md) and [Browser and Remote Backend](architecture/remote-development.md).

---

## Coming from VS Code?

| Area | Status | Notes |
|---|---|---|
| **Keyboard shortcuts** | Full for common commands | Default keybindings cover editing, navigation, panels, terminal, and layout commands |
| **Settings (JSON)** | Partial | MRCode stores settings as JSON; not every VS Code key is recognized |
| **Themes** | Compatible | CSS custom properties and VS Code color theme support |
| **Extensions (core APIs)** | Partial | Node.js host with broad but not complete VS Code API coverage |
| **Snippets** | Supported | VS Code snippet format through language features/extensions |
| **Tasks** | Partial | Extension/task infrastructure; not all task providers implemented |
| **Debugging** | Partial | DAP infrastructure; some stepping and auto-discovery remain incomplete |
| **Remote Development** | Available | Browser + `mrcode-server` for remote terminal, Git, Agent, files, and search; SSH tunneling is a deployment detail |
| **Notebook / Jupyter** | Partial | Extension API exists; frontend rendering is incomplete |

!!! tip "Migration checklist"
    1. Copy your `settings.json` and keybindings/snippets into the MRCode config location
    2. Install `.vsix` extensions or use the Extensions gallery
    3. Check the [VS Code Compatibility Matrix](reference/vscode-compatibility-matrix.md) for API coverage details

---

## Explore the Documentation

<div class="feature-grid" markdown>

<div class="feature-card" markdown>
### :material-download: [Getting Started](getting-started/installation.md)
Installation, desktop/browser/remote setup, and first project.
</div>

<div class="feature-card" markdown>
### :material-book-open-variant: [User Guide](user-guide/editor-features.md)
Editor features, navigation, search, terminal, Git, debugging, and configuration.
</div>

<div class="feature-card" markdown>
### :material-puzzle-outline: [Extensions](extension-development/getting-started.md)
Finding, installing, building, and managing extensions.
</div>

<div class="feature-card" markdown>
### :material-code-tags: [Extension Development](extension-development/getting-started.md)
Build extensions with the VS Code-compatible API.
</div>

<div class="feature-card" markdown>
### :material-sitemap: [Architecture](architecture/overview.md)
IPC design, Rust backend internals, extension system, browser backend, and remote server.
</div>

<div class="feature-card" markdown>
### :material-account-group: [Contributing](contributing/building-from-source.md)
Build from source, development setup, testing, and PR guidelines.
</div>

</div>

---

<div style="text-align: center; color: var(--md-default-fg-color--light); font-size: 0.85rem; margin-top: 2rem;" markdown>

**MRCode** is open source under the MIT License. [View on GitHub :material-github:](https://github.com/dmware-net/mrcode){ target="_blank" }

</div>
