# MRCode Agent 2027 — OpenCode AI Coding Agent for VS Code & MRCode (with full RTL support)

**MRCode Agent** brings a modern, local-first **AI coding agent** into the VS Code / MRCode sidebar using your own **OpenCode** server. It is built for 2027 workflows: streaming agent chat, subagents, skills, MCP tools, permission controls, git commit/push approvals, and **first-class RTL support** for Persian (Farsi), Arabic, and other right-to-left languages.

If you know OpenCode, Copilot, Cursor, or Claude Code, MRCode Agent gives you the same agentic coding experience with a dedicated **Agent Center**, smart **Auto Approve**, and a UI that works naturally in both LTR and RTL languages.

![MRCode Agent sidebar overview](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/sidebar-overview.png)

## Why install MRCode Agent?

- **OpenCode, auto-detected on every OS** — finds `opencode` on Linux, macOS, and Windows across `PATH`, nvm, npm/Bun/Homebrew/Volta/asdf/fnm, Chocolatey, Scoop, WinGet, and the OpenCode desktop app. No manual setup needed; one-click install commands and an inline binary path field are built into the setup screen.
- **A complete AI agent sidebar** — sessions, streaming responses, tool calls, permission cards, diffs, forms, attachments, skills, models, and queued messages in one focused workspace.
- **Full RTL / Persian / Arabic support** — messages, composer, forms, and menus detect text direction automatically, while code blocks stay LTR. Build in Persian, Arabic, or any RTL language without fighting the editor.
- **Agent Center** — manage models, agents, agent profiles, commands, skills, integrations, MCP servers, plugins, permissions, and configuration from one panel.
- **Ask mode (`/btw`)** — ask quick side questions from the current session context without changing the conversation or the Chat agent, with an independent Ask agent per session.
- **MRC workflow commands** — `/mrc-debug`, `/mrc-deep-plan`, `/mrc-explain`, `/mrc-fix`, `/mrc-refactor`, and `/mrc-review` combine your selection/file with bundled MRC skills for structured debugging, planning, explaining, fixing, refactoring, and code review.
- **Editor context commands** — Fix, Explain, Review, Refactor, Debug, and Deep Plan with Agent from the editor and Explorer context menus.
- **Auto Approve, YOLO Mode & Git permissions** — fine-grained workspace and global controls for read/edit/execute, safe commands, `git commit`, and `git push` (force pushes still ask unless explicitly allowed). Add your own permission rules from the composer.
- **Git commit messages** — generate semantic, split commit messages from working-tree changes.
- **Quick Help tab** — every MRC command, mention, and shortcut is one click away in the composer tools row.
- **Local-first & private** — MRCode Agent talks to the OpenCode server on your machine; your code and prompts stay in your OpenCode setup.
- **Works in VS Code and MRCode** — install the same VSIX or Marketplace package in both editors (VS Code 1.90+).

## Features at a glance

| Area | What you get |
|---|---|
| **Agent sidebar** | Sessions, streaming chat, tool calls, permission reviews, diffs, forms, attachments, skills, model selection |
| **RTL support** | Automatic LTR/RTL detection for messages, composer, forms, and native RTL ordering; code blocks keep LTR |
| **Ask mode (`/btw`)** | Isolated side questions from the current session context; per-session Ask agent override |
| **Agent Center** | Overview, Models, Agents, Agent Profiles, Commands, Skills, Integrations, MCP, Plugins, Permissions, Config |
| **mrc-* workflows** | `/mrc-debug`, `/mrc-deep-plan`, `/mrc-explain`, `/mrc-fix`, `/mrc-refactor`, `/mrc-review` |
| **Setup & discovery** | Auto-detects OpenCode across Linux/macOS/Windows; copyable install commands for script, npm, Bun, Homebrew, paru; inline `binaryPath` field |
| **Permissions** | Permission cards, workspace rules, Auto Approve, YOLO Mode, git commit/push approvals |
| **Context** | Token usage, open tabs, attachments, skills, auto-context, diagnostics |
| **Git** | Semantic commit-message generation with split commits |
| **Commands** | Command Palette commands under **MRCode Agent** |

## Screenshots

### Chat and streaming

Ask naturally, watch tool calls and queue messages while the agent works.

![MRCode Agent Chat tab with a streaming response](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/quick-start-streaming.png)

### Ask mode (`/btw`)

Ask isolated side questions from the current session context without touching the main chat.

![MRCode Agent Ask mode](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/ask-mode-btw.png)

### Permissions and Auto Approve

Review permission cards, set per-workspace rules, and configure Auto Approve or YOLO Mode.

![MRCode Agent workspace permissions menu](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/workspace-permissions-menu.png)

### Agent Center

Manage models, agents, skills, commands, integrations, MCP servers, plugins, and permissions in one panel.

![MRCode Agent Center overview](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/agent-center-overview.png)

### Setup and OpenCode auto-detection

Three-step setup with copyable install commands and an inline binary path field — shown when OpenCode is not connected yet.

![MRCode Agent setup panel](https://raw.githubusercontent.com/MostafaRastegar/mr-code/main/extensions/mrc-agent/media/screenshots/setup-not-connected.png)

## Requirements

- Visual Studio Code **1.90+** or MRCode.
- An OpenCode binary (**`opencode >= 2.6.0`**) available locally — MRCode Agent auto-detects it, or you can set `mrc-agent.binaryPath` (or `OPENCODE_BINARY`) in the setup screen.
- A configured OpenCode provider/model (API key or local provider).

## Installation

1. Install from the VS Code Marketplace: search for **MRCode Agent 2027 — OpenCode AI Agent · RTL** (`MostafaRastegar.mrc-agent`), or install `mrc-agent-1.2.6.vsix` from the repository.
2. Open the **MRCode Agent** icon in the Activity Bar.
3. Follow the three-step setup if OpenCode is not connected yet: install or let MRCode Agent detect OpenCode, sign in to a provider, and start the server.
4. Start a session and type your prompt, or use `/mrc-debug`, `/mrc-explain`, `/mrc-fix`, and other MRC commands.

## Settings

| Setting | Description |
|---|---|
| `mrc-agent.binaryPath` | Optional explicit path to the `opencode` binary (leave empty for auto-detect) |
| `mrc-agent.readPermissionPolicy` | `ask` (default) or `allow` for legacy file-read permissions |
| `mrc-agent.prewarm` | Start OpenCode automatically when a workspace is open (default `true`) |
| `mrc-agent.autoApprove.*` | Workspace/global Auto Approve controls, including `gitCommit` and `gitPush` |
| `mrc-agent.isolateAgentProfiles` / `agentProfiles` | Per-agent model and reasoning-effort profiles |

## Commands

- `MRCode Agent: Open Agent` / `Open Agent Center` / `New Session` / `Stop Current Run`
- `MRCode Agent: Start Server` / `Stop Server` / `Refresh Sessions` / `Reload Window`
- `MRCode Agent: Generate Commit Messages` / `Stop Commit Message Generation`
- `MRCode Agent: Add Selection to Chat` (`Ctrl+Alt+A`) / `Add File to Chat` (`Ctrl+Alt+F`)
- `MRCode Agent: Fix with Agent` / `Explain` / `Review Code` / `Refactor` / `Debug` / `Deep Plan`

## Links

- [Documentation](https://dmware-net.github.io/mrcode/agent/overview/)
- [Source and issues](https://github.com/MostafaRastegar/mr-code)
- [OpenCode](https://opencode.ai/)

## License

MIT — see [LICENSE](LICENSE).
