# Dark Mode Selects, Agent Performance/Sessions, and Full OpenCode UI

## Goals

- Fix dark-mode select controls so native and custom dropdowns always use themed backgrounds and readable text.
- Make Agent activation fast and reliable: configurable prewarm, single-flight session/message loading, correct session filtering, incremental session updates, and resilient SSE resync.
- Render all OpenCode v2 message/tool/form/session data correctly.
- Expose OpenCode features through visual UI: sessions, models/providers, agents, custom commands, attachments, shell, compact/fork/revert/inbox, forms, permissions, and an OpenCode center for integrations/credentials, MCP, plugins, skills, config, and logs.
- Ensure every registered command has a working visual handler, and OpenCode commands are discoverable and runnable from visual UI.

## 1. Dark Mode Controls

- Add `color-scheme` for dark, light, and high-contrast themes in `src/app.css`.
- Add global `select`, `option`, `optgroup`, focus, and disabled styling using theme variables.
- Align `SettingsModal`, `AgentView`, and `OutputPanel` select styles with global theming.
- Use custom popover controls for Agent session/model/agent pickers.

## 2. Agent Startup and Sessions

- Add `agent.prewarm` setting (default enabled).
- Initialize the agent controller from `AppShell`; register Tauri listeners in parallel; avoid duplicate status/detection work.
- Prewarm the OpenCode server after workspace/UI readiness, debounce workspace changes, stop/restart when workspace changes, and stop on shutdown.
- Cache validated OpenCode versions per binary path in Rust.
- Make `refreshSessions` and `refreshMessages` single-flight with generation guards.
- Query sessions server-side with `directory`, `parentID=null`, `archived=false`, `order=desc`, `limit`, `search`, and `cursor`; canonicalize workspace paths in Rust.
- Persist and restore the active session per workspace.
- Process all session-level events even for inactive sessions; debounce incremental refreshes; remove deleted sessions immediately.
- Add reconnect resync event from Rust SSE loop and refresh sessions/messages on reconnect.
- Render all OpenCode v2 message types, tool states including `state.content` and errors, session usage/cost/time, and pending forms.

## 3. Full OpenCode Visual Features

### AgentView

- Session popover: search, create, select, rename, archive/unarchive, delete, fork, load more.
- Agent and model pickers from live `/api/agent`, `/api/model`, `/api/provider`, and `/api/model/default`.
- Composer:
  - Visual command menu with `/` and a Commands button.
  - Built-in and custom OpenCode commands with argument forms.
  - File attachments, file search/mention helper, agent/skill attachments.
  - Shell mode with output pane.
  - Queued inbox messages while busy with edit/cancel.
  - Compact, stop, revert stage/commit/clear, and fork actions.
- Pending forms modal with dynamic field rendering and reply/cancel.
- Permission cards plus saved-permission management.

### OpenCode Center

Lazy modal opened from Agent header and command palette with tabs:

- Overview: server status/info, config entries, reload, restart/stop, logs.
- Models & Providers.
- Agents, Commands, Skills.
- Integrations & Credentials with connect/key/oauth/command/external flows and activate/delete.
- MCP servers and resources; config editing entry point.
- Plugins list, update check, and update.
- Saved permissions.
- Config viewer and reload.
- Form/inbox/diagnostics as relevant.

### Commands

- Implement real handlers for currently no-op navigation commands (editor/workbench history where available) and expose all built-in handlers in the command registry.
- Register all Agent/OpenCode commands and wire them to visual UI.
- Command palette: disabled reasons, visible errors via toast, dynamic OpenCode commands with visual argument prompts.
- Agent command menu gives a searchable visual list for every command.

## 4. Rust Bridge and IPC

- Extend `src-tauri/src/agent/mod.rs` with query-aware session listing and typed HTTP wrappers for sessions, messages, prompts with attachments, commands, models, agents, shell, compact/fork/revert, inbox, forms, permissions, providers/models/integrations/credentials, MCP, plugins, skills, config, plugin/update check, and config reload.
- Add corresponding commands in `commands/agent_ops.rs` and register them in `main.rs`.
- Emit `agent://resync` after SSE reconnect.
- Extend browser mock in `src/lib/tauri.ts`.

## 5. Verification

- `npx tsc --noEmit`
- `cd src-tauri && cargo check`
- `cd extension-host && npx tsc --noEmit`
- `npm run build`
- Manual checks with local OpenCode v2.6.4: dark selects, prewarm/workspace switch, session list actions, streaming/tool/form/permission rendering, command menu, OpenCode center tabs.
