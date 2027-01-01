---
title: MRCode Agent Overview
description: What the MRCode Agent extension is, how it talks to OpenCode, and what it adds to MRCode and Visual Studio Code.
---

# MRCode Agent

**MRCode Agent** brings a modern, local-first OpenCode **AI coding agent** experience into MRCode and Visual Studio Code. It adds an Activity Bar workspace with streaming chat, tool calls, permission reviews, diffs, forms, attachments, skills, model selection, an **Agent Center** for managing the local OpenCode server, and **full RTL support** (Persian/Farsi, Arabic, and other right-to-left languages) with automatic text-direction detection while code blocks stay LTR.

The extension is maintained in this repository at `extensions/mrc-agent/` and is also installable in VS Code 1.90+.

---

## What you get

| Area | Description |
|---|---|
| **Agent sidebar** | A Chat tab with sessions, streaming responses, tool calls, queued messages, and a resizable composer |
| **RTL support** | Automatic RTL/LTR text-direction detection for Persian, Arabic, and other RTL languages across messages, composer, and forms; code blocks stay LTR |
| **Ask mode (`/btw`)** | A side-question composer that answers from the current context without changing the conversation |
| **Changes tab** | Review files changed by the agent, open diffs, and commit/keep/revert flows |
| **Context tab** | Inspect what the agent can use: context window usage, open tabs, attachments, skills, permissions |
| **Live terminal output** | Let the agent read the active integrated terminal's buffer via the composer button, `/terminal`, `@terminal`, or the `read_terminal` tool (tool-driven, with wait for new output) |
| **Editor context commands** | Fix, Explain, Review, Refactor, Debug, and Deep Plan with Agent from the editor and Explorer context menus |
| **Agent Center** | Overview, Models, Agents, Agent Profiles, Commands, Skills, Integrations, MCP, Plugins, Permissions, and Config |
| **Permissions** | Explicit permission cards, workspace rules, and scoped Auto Approve settings |
| **Git commit messages** | Generate semantic, split commit messages from working-tree changes |
| **Settings & commands** | `mrc-agent.*` settings and Command Palette commands under **MRCode Agent** |

![Activity Bar → MRCode Agent icon → Agent sidebar](../assets/screenshots/agent/sidebar-overview.png)

---

## How it works

The extension has two parts:

1. **Extension host** (`src/extension.ts`, `src/rpc*`, `src/opencode/*`) — discovers the `opencode` binary, manages the local OpenCode server, exposes RPC methods to the webview, applies permissions and auto-approval, and wires VS Code commands.
2. **Webview UI** (`webview/src/*`) — the React sidebar and Agent Center panels. It talks to the host only through RPC requests and receives server events (streaming messages, permissions, catalogs) over a push channel.

```mermaid
flowchart LR
    UI["Webview UI<br/>Agent sidebar · Agent Center"] -->|"RPC requests"| Host["Extension host"]
    Host -->|"HTTP API"| OC["Local OpenCode server<br/>opencode serve"]
    OC -->|"SSE events"| Host
    Host -->|"streaming updates, permissions, catalogs"| UI
```

Key behaviors:

- **Shared OpenCode service** — the extension reads `~/.local/state/opencode/service.json` and reuses the running shared service when present. If no service is available it starts `opencode serve --service`. Stopping the agent from the sidebar does not kill the shared service for other clients.
- **Server-sourced state** — sessions, messages, and catalogs come from the OpenCode server. Streaming events update the UI in place; stale optimistic state never overwrites fresh server state.
- **Auto discovery** — the `opencode` binary is located automatically across `PATH`, `~/.opencode/bin`, `~/.local/bin`, `/usr/local/bin`, `/usr/bin`, and common version-manager locations (nvm, volta, asdf, bun, pnpm, fnm).

---

## Requirements

- **MRCode** or **Visual Studio Code 1.90+**
- **OpenCode** `>= 2.6.0` installed locally, available on `PATH` or configured through `mrc-agent.binaryPath` (or the `OPENCODE_BINARY` environment variable)
- A configured OpenCode provider/model (API key or local provider) — the extension shows setup guidance when no provider is configured

---

## Explore the extension guide

- [Installation](installation.md) — install the extension and OpenCode
- [Quick start](quick-start.md) — open the sidebar and run your first session
- [Agent sidebar](chat-sidebar.md) — Chat, Ask, Changes, and Context tabs
- [Composer and commands](composer.md) — slash commands, `@` mentions, attachments, shell mode, models, and effort
- [Ask mode (`/btw`)](ask-mode-btw.md) — side questions without changing the conversation
- [Context commands](context-commands.md) — Fix, Explain, Review, Refactor, Debug, Deep Plan
- [Agent Center](agent-center.md) — manage models, agents, skills, permissions, and configuration
- [Permissions and Auto Approve](permissions.md) — review and pre-approve actions
- [Git commit messages](git-commit-messages.md) — generate semantic commit plans
- [Settings](settings.md) — complete `mrc-agent.*` reference
- [Troubleshooting](troubleshooting.md) — common setup and runtime issues
