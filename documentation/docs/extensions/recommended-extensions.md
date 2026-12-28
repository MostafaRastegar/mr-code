---
title: Recommended Extensions
description: Extensions maintained in the MRCode repository — Python, C/C++, debuggers, Git History, Container Tools, Database Explorer, and MRCode Agent.
---

# Recommended Extensions

The MRCode repository ships a set of first-party extensions under `extensions/`. Each is packaged as a VSIX and is also compatible with Visual Studio Code. They are good starting points for language support, debugging, Git history, containers, databases, and the agent sidebar.

---

## Included extensions

| Extension | ID | What it provides |
|---|---|---|
| **MRCode Agent** | `mrcode.mrc-agent` | OpenCode agent sidebar and Agent Center — chat, ask mode, context commands, permissions, git commit messages |
| **Python** | `mrcode.python` | BasedPyright language server, interpreter discovery, running, linting, formatting, testing, diagnostics |
| **Python Debugger** | `mrcode.python-debugger` | DAP-based Python debugging with bundled open-source debugpy |
| **C/C++** | `mrcode.cpp` | Bundled clangd IntelliSense, diagnostics, formatting, compiler discovery, building and running |
| **C/C++ Debugger** | `mrcode.cpp-debugger` | DAP-based C/C++ debugging using GDB's built-in DAP support |
| **Git History** | `mrcode.git-history` | Git log graph, file and line history, compare commits and branches, common git operations |
| **Container Tools** | `mrcode.container-tools` | Build, manage, compose, debug, and deploy containerized applications |
| **Database Explorer** | `mrcode.db-explorer` | Browse, query, and edit PostgreSQL, SQLite, Redis, and ClickHouse databases |

---

## MRCode Agent

The agent extension is documented in its own section of this site:

- [MRCode Agent overview](../agent/overview.md)
- [Installation](../agent/installation.md)
- [Quick start](../agent/quick-start.md)
- [Agent Settings](../agent/settings.md)

---

## Language extensions

### Python

Provides native Python language support with the BasedPyright language server:

- IntelliSense, go-to-definition, find references, rename, and diagnostics
- Interpreter discovery from virtual environments and system Python
- Run, lint, format, and test integration
- Snippets and language configuration

Pair it with **Python Debugger** for breakpoints, stepping, variables, and call stacks.

<!-- SCREENSHOT: screenshots/extensions/recommended-python.png -->
!!! screenshot "Editor with a Python file, Problems panel showing BasedPyright diagnostics, and status bar language mode set to Python"
    Capture a Python file with an intentional type error so the Problems panel and inline squiggles are visible.

### C/C++

Provides native C/C++ language support with bundled clangd:

- IntelliSense, diagnostics, formatting, and completion
- Compiler discovery for GCC/Clang/MSVC toolchains
- Build and run integration

Pair it with **C/C++ Debugger** to debug native programs using GDB's DAP support.

---

## Productivity extensions

### Git History

Browse and inspect repository history beyond the built-in Source Control view:

- Commit log with graph visualization
- File history and line history
- Compare commits and branches
- Common git operations from the history view

### Container Tools

Build, run, and manage containers and Compose applications directly from MRCode.

### Database Explorer

Explore and query PostgreSQL, SQLite, Redis, and ClickHouse databases without leaving the editor.

---

## Installing a repository extension

Build and package an extension from its folder, or install a prebuilt VSIX:

```bash
cd extensions/python
npm install
npm run package
# install the generated .vsix via Extensions → Installed → Install from VSIX…
```

Each extension folder contains a `README.md` with its specific build and packaging commands. For the agent extension, see [Installing MRCode Agent](../agent/installation.md).

---

## Next steps

- [Installing Extensions](installing-extensions.md)
- [Managing Extensions](managing-extensions.md)
- [Marketplace](marketplace.md)
