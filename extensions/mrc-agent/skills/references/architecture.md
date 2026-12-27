# Architecture

## Host side

- `src/extension.ts`: VS Code/MRCode activation, webview registration, commands, Agent Center panel, fullscreen Agent webview panel, status bar.
- `src/extension/workspace.ts`: workspace root and `mrc-agent.*` settings.
- `src/extension/webviewHtml.ts`: CSP HTML bootstrap (`kind`, `tab`, `fullscreen`, host config).
- `src/extension/hostDeps.ts`: implementation of host RPC callbacks (dialogs, confirm/input, files, panels).
- `src/rpc.ts` + `src/rpc/*.ts`: route table grouped by domain; all methods are `agent_*` or `host_*`.
- `src/opencode/manager.ts`: thin `AgentManager` facade exposing lifecycle + domain APIs.
- `src/opencode/runtime.ts`: process/service lifecycle, SSE loop, reconnect, health monitor, crash recovery.
- `src/opencode/api/*`: `ApiClient` (HTTP/auth/location) and domain clients (`sessions`, `permissions`, `catalog`, `integrations`, `shells`, `forms`).
- `src/opencode/service.ts`: shared OpenCode service discovery/startup and auth header.
- `src/opencode/jsonc.ts`: comment-preserving JSONC parsing/validation and config path helpers.

## Webview side

- `webview/src/main.tsx`: bootstrap (`agent` sidebar, `agent` fullscreen panel, or `center` panel).
- `AgentView.tsx`: sidebar workspace; hooks under `components/agent/use*.ts`; partial components in `components/agent/`.
- `AgentCenter.tsx`: thin shell; `center/useAgentCenterData.ts` owns data/actions; each tab is a panel in `components/center/`.
- `lib/agent/controller/`: state, SSE events, resources, lifecycle, messages, actions. Public API is re-exported from `controller/index.ts`.
- `lib/agent/api/`: domain API modules merged into `agentApi`.

## Live sync flow

1. Host runtime connects to the shared OpenCode service SSE (`/api/event`) and emits `agent://event`.
2. Webview `initializeAgent()` subscribes and forwards events to `handleAgentEvent`.
3. `session.model.selected`, `session.agent.selected`, `session.updated`, permissions, inbox, messages, usage, and terminal events update store immediately.
4. `AgentView` derives active model/variant/agent from active session state first; local tab profiles are only fallbacks/drafts.
5. `agent://resync` refreshes sessions, catalogs, forms, messages, permissions, context usage, and inbox.

## Auto Approve and notifications

- `src/autoApprove.ts` is a pure evaluator used by the extension host. It maps OpenCode permission actions (`read`, `edit`, `shell`, `webfetch`, `websearch`, MCP actions, `external_directory`, etc.) to Auto Approve categories and classifies safe shell commands without shell metacharacters or unknown binaries.
- Auto approval always replies `once` to OpenCode. OpenCode hard-deny policies and saved `always` approvals stay authoritative.
- `src/extension.ts` intercepts `permission.asked` / `agent://permission`, auto-approves eligible requests before broadcasting cards, evaluates pending requests via `GET /api/permission/request`, and suppresses auto-approved events from webviews.
- `src/extension/notifications.ts` uses `mrcode.showOsNotification` in MRCode (backed by `window-show-os-notification` in the Rust host, which invokes platform notification helpers) and VS Code notification APIs elsewhere. `session.shell.started` / `session.shell.ended` drive the 30-second auto-approved command reminder.
- Auto Approve settings are split by scope: `readProject`, `readAll`, `editProject`, `editAll`, `executeSafe`, and `executeAll` live in workspace configuration and are edited from the workspace permissions popover near the Agent composer. `browser`, `mcp`, `notifications`, and `yolo` live in user-level configuration and are edited in Agent Center → Permissions. All values are broadcast through `host/config`. Base workspace permissions (`readProject`, `editProject`, `executeSafe`) default to `true`; broader/global permissions default to `false` and explicit user settings always override defaults.
- Workspace toggles only auto-approve permission requests that OpenCode actually raises. To make toggles effective, the host injects managed `ask` rules for read/edit/shell/browser actions into session `permissions` (`PATCH /api/session/:id`), excluding actions the active agent hard-denies. Rules are synced on server ready/resync, config change, session creation, and agent switch; non-managed session rules are preserved.
- Unsent composer text/attachments/shell mode persist in `localStorage` per workspace and session via `webview/src/components/agent/composerDrafts.ts`, so remounting the sidebar webview preserves drafts.
- The composer accent uses the active OpenCode agent's declared `color` (`GET /api/agent`) through `--agent-accent`. Agents without a declared color fall back to OpenCode's categorical theme palette by visible-agent index, matching the OpenCode TUI.
