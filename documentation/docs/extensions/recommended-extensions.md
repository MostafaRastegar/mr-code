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
| **MRCode Agent** | `MostafaRastegar.mrc-agent` | OpenCode AI coding agent 2027 — chat, subagents, skills/MCP, ask mode, context commands, Auto Approve & git permissions, full RTL (Persian/Arabic) support, Agent Center |
| **MRCode Python** | `MostafaRastegar.mrcode-python` | BasedPyright language server, interpreter discovery, running, linting, formatting, testing, diagnostics |
| **MRCode Python Debugger** | `MostafaRastegar.python-debugger` | DAP-based Python debugging with bundled open-source debugpy |
| **MRCode C/C++** | `MostafaRastegar.mrcode-cpp` | Bundled clangd IntelliSense, diagnostics, formatting, compiler discovery, building and running |
| **MRCode C/C++ Debugger** | `MostafaRastegar.mrcode-cpp-debugger` | DAP-based C/C++ debugging using GDB's built-in DAP support |
| **MRCode Git History** | `MostafaRastegar.mrcode-git-history` | Git log graph, file and line history, compare commits and branches, common git operations |
| **MRCode Container Tools** | `MostafaRastegar.container-tools` | Build, manage, compose, debug, and deploy containerized applications |
| **MRCode Database Explorer** | `MostafaRastegar.mrcode-db-explorer` | Browse, query, and edit PostgreSQL, SQLite, Redis, and ClickHouse databases |

---

## MRCode Agent

The agent extension is documented in its own section of this site:

- [MRCode Agent overview](../agent/overview.md)
- [Installation](../agent/installation.md)
- [Quick start](../agent/quick-start.md)
- [Agent Settings](../agent/settings.md)

---

## Language extensions

### MRCode Python

Provides native Python language support with the BasedPyright language server:

- IntelliSense, go-to-definition, find references, rename, and diagnostics
- Interpreter discovery from virtual environments and system Python
- Run, lint, format, and test integration
- Snippets and language configuration

Pair it with **Python Debugger** for breakpoints, stepping, variables, and call stacks.

![Editor with a Python file, Problems panel showing BasedPyright diagnostics, and status bar language mode set to Python](../assets/screenshots/extensions/recommended-python.png)

### MRCode C/C++

Provides native C/C++ language support with bundled clangd:

- IntelliSense, diagnostics, formatting, and completion
- Compiler discovery for GCC/Clang/MSVC toolchains
- Build and run integration

Pair it with **C/C++ Debugger** to debug native programs using GDB's DAP support.

---

## Productivity extensions

### MRCode Git History

Browse and inspect repository history beyond the built-in Source Control view:

- Commit log with graph visualization
- File history and line history
- Compare commits and branches
- Common git operations from the history view

### MRCode Container Tools

Build, run, and manage containers and Compose applications directly from MRCode.

### MRCode Database Explorer

Explore and query PostgreSQL, SQLite, Redis, and ClickHouse databases without leaving the editor.

- Connection profiles with SSH tunnels, SSL modes, connection-string parsing, and read-only protection
- Schema browser in the sidebar and a toggleable **Explorer** pane inside the workbench that lists databases, schemas (PostgreSQL), and tables/views without writing SQL
- Click a table to preview its rows, or use the query action to jump to a prefilled `SELECT` statement
- Table data grid with filters, sorting, pagination, inline edits, imports/exports, SQL editor with completion and history, ER diagram, and dashboard widgets

![Database Explorer Connections sidebar with databases, schemas, tables and columns](../assets/screenshots/extensions/db-explorer-connections.png)

![Database Explorer workbench with the database browser and table data](../assets/screenshots/extensions/db-explorer-workbench.png)

![Database Explorer SQL editor and query results grid](../assets/screenshots/extensions/db-explorer-sql.png)

![Database Explorer ER diagram](../assets/screenshots/extensions/db-explorer-er.png)

![Database Explorer dashboard with chart widgets](../assets/screenshots/extensions/db-explorer-dashboard.png)

![Database Explorer Redis key browser](../assets/screenshots/extensions/db-explorer-redis.png)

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
