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
