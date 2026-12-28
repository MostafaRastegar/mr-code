---
title: MRCode Documentation
description: Documentation and user guides for MRCode — a hackable Visual Studio Code alternative built with Rust, Tauri, React, and Monaco Editor, plus the MRCode Agent extension.
hide:
  - navigation
  - toc
---

<!-- Hero Section -->
<div class="docs-hero" markdown>

# MRCode

<p class="hero-subtitle">
The code editor you can take apart. A familiar VS Code experience on a Rust core — on your desktop, in the browser, or against a remote server, with the MRCode Agent built in.
</p>

<div class="hero-buttons" markdown>
[Get Started :material-rocket-launch:](getting-started/installation.md){ .primary }
[Download / Releases :material-download:](https://github.com/dmware-net/mrcode/releases){ .secondary }
[MRCode Agent](agent/overview.md){ .secondary }
</div>

<p class="hero-note">Current version: 0.3.0 · MIT License · <a href="https://github.com/dmware-net/mrcode">GitHub</a></p>

</div>

<!-- SCREENSHOT: screenshots/home/hero-editor.png -->
!!! screenshot "Landing hero: full MRCode desktop window with a project open"
    Capture the full window at 1440×900 or larger: Activity Bar, Explorer, an open file with syntax highlighting, the Agent sidebar, and the status bar. Use the default dark theme.

---

## Choose how you run MRCode

<div class="mode-grid" markdown>

<div class="mode-card" markdown>
### :material-laptop: Desktop app
The full native experience: Tauri 2 shell, local files, PTY terminal, Git, extensions, LSP/DAP, and Agent.

[Installation guide →](getting-started/installation.md)
</div>

<div class="mode-card" markdown>
### :material-web: Browser editor
The same frontend as a static site. Open a local folder with the File System Access API (OPFS fallback) and edit in Chromium browsers.

[Browser mode →](getting-started/browser-mode.md)
</div>

<div class="mode-card" markdown>
### :material-server: Remote server
Connect the browser or desktop client to `mrcode-server` for remote terminals, Git, search, workspaces, and Agent sessions over HTTP RPC + SSE.

[Remote server →](getting-started/remote-server.md)
</div>

</div>

---

## Explore the docs

<div class="feature-grid" markdown>

<div class="feature-card" markdown>
### :material-rocket-launch-outline: Getting Started
Install MRCode, run it for the first time, open a project, and migrate from VS Code.

[Getting Started](getting-started/installation.md)
</div>

<div class="feature-card" markdown>
### :material-compass-outline: User Guide
A tour of the interface, editor features, navigation, search, terminal, Git, debugging, layouts, settings, themes, and workspaces.

[User Guide](user-guide/ui-tour.md)
</div>

<div class="feature-card" markdown>
### :material-robot-outline: MRCode Agent
Install and use the MRCode Agent extension: chat sidebar, Ask mode (`/btw`), editor context commands, Agent Center, permissions, and git commit generation.

[Agent Guide](agent/overview.md)
</div>

<div class="feature-card" markdown>
### :material-puzzle-outline: Extensions
Install from the marketplace or a VSIX, manage installed extensions, and browse the extensions maintained in this repository.

[Extensions](extensions/installing-extensions.md)
</div>

<div class="feature-card" markdown>
### :material-code-tags: Extension Development
Build VS Code-compatible extensions with the Node.js extension host, API reference, language providers, webviews, and publishing.

[Extension Development](extension-development/getting-started.md)
</div>

<div class="feature-card" markdown>
### :material-sitemap-outline: Architecture
How the Rust crates, Tauri IPC, browser backend, `mrcode-server`, extension host, and UI fit together.

[Architecture](architecture/overview.md)
</div>

<div class="feature-card" markdown>
### :material-hammer-wrench: Contributing
Build from source, set up development, run tests, follow code style, and submit pull requests.

[Contributing](contributing/development-setup.md)
</div>

<div class="feature-card" markdown>
### :material-book-alphabet: Reference
CLI commands, configuration options, keyboard shortcuts, Tauri commands, IPC protocol, and VS Code compatibility.

[Reference](reference/cli-commands.md)
</div>

</div>

---

## Highlights

- **Familiar workbench** — Activity Bar, Explorer, Search, Source Control, Run and Debug, Extensions, Command Palette, Quick Open, panels, and a custom titlebar with layout presets.
- **A real Rust core** — standalone crates for text, LSP, DAP, terminal, extension host, session, agent, and remote serving.
- **Runs anywhere** — desktop app, static browser frontend, or browser client connected to `mrcode-server`.
- **Agent built in** — the MRCode Agent extension embeds the OpenCode agent sidebar and Agent Center directly in MRCode and VS Code.

---

## Popular destinations

| I want to… | Read this |
|---|---|
| Understand what is on screen | [Interface Tour](user-guide/ui-tour.md) |
| Use the AI agent from the sidebar | [MRCode Agent overview](agent/overview.md) |
| Ask a quick side question with `/btw` | [Ask mode (`/btw`)](agent/ask-mode-btw.md) |
| Fix or explain code from the editor context menu | [Agent context commands](agent/context-commands.md) |
| Install an extension | [Installing extensions](extensions/installing-extensions.md) |
| Connect to a remote server over SSH | [Remote SSH / Remote Server guide](guides/remote-ssh.md) |
| Work from a browser without installing | [Browser mode](getting-started/browser-mode.md) |
| Build my own extension | [Extension development](extension-development/getting-started.md) |

---

<div style="text-align: center; color: var(--md-default-fg-color--light); font-size: 0.85rem; margin-top: 2rem;" markdown>

**MRCode** is open source under the MIT License. [View on GitHub :material-github:](https://github.com/dmware-net/mrcode){ target="_blank" }

</div>
