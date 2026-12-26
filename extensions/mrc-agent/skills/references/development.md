# Development Guide

## Add or change an RPC method

1. Implement the method on `AgentManager` (or the relevant `src/opencode/api/*` client).
2. Add a route under the matching `src/rpc/*.ts` file using `async (args, deps) => ...`.
3. If host UI is needed, add a callback to `HostDeps` (`src/rpc/types.ts`) and implement it in `src/extension/hostDeps.ts` + `ExtensionController`.
4. Add the webview wrapper in `webview/src/lib/agent/api/*.ts`.
5. For user-visible failures, surface them through controller `state.error`/toast patterns.

## Add or change SSE handling

- Put pure session updates in `controller/events.ts` (`handleSessionListEvent` / `handleAgentEvent`).
- Keep array updates immutable. For model selections preserve `variant` (effort).
- Schedule refreshes via `controller/state.ts` (`scheduleMessagesRefresh`, `scheduleSessionsRefresh`, `scheduleCatalogsRefresh`, ...).
- Terminal events (`session.idle`, `execution.succeeded/failed/aborted/interrupted`, `session.error`) must clear streaming and mark the session idle.
- `sendPrompt`/`runCommandOnSession` track an event sequence to avoid resetting `streaming=true` after a fast terminal event; preserve this race guard.

## UI changes

- Reuse existing child components and hooks; avoid duplicating state in multiple components.
- New Agent Center tab: add entry in `components/center/helpers.ts` (`TABS`), loader branch in `useAgentCenterData.ts`, panel component in `components/center/`, and render in `AgentCenter.tsx`.
- Fullscreen uses a host-created webview panel (`host_open_agent_fullscreen` / `host_close_agent_fullscreen`) so it can escape the sidebar iframe. Keep the CSS fallback for environments without panel support.
- Preserve RTL behavior: `AgentComposer` uses `getTextDirection`/`textLang`; code and tool cards stay LTR.

## Skills

- Skill discovery comes from OpenCode `/api/skill`; mention with `@name`; toggles map to `policies` via `lib/agent/jsonc.ts`.
- To add a bundled development skill: create `skills/<name>/SKILL.md` with frontmatter and keep references in `skills/references/`; mirror discoverable skills under `.opencode/skills/` if needed.
- Update `skills/README.md` when mapper behavior changes.

## Build and package

```bash
cd extensions/mrc-agent
npm run typecheck
npm test
npm run build
npm run package
```

For MRCode extension-host changes also run `cd extension-host && npm run build` so `extension-host/dist/main.js` (the runtime entry) is updated.

## Auto Approve changes

- Update the pure evaluator and safe-command rules in `src/autoApprove.ts`; add cases to `test/auto-approve.test.ts`.
- Add new OpenCode permission actions in `evaluateAutoApproval`; keep the default fallback as ask unless YOLO Mode is enabled.
- Auto approval, pending-request evaluation, notifications, and long-running shell timers live in `src/extension.ts`. Do not move auto-approval back into the webview.
- UI state lives in `webview/src/lib/settings-store.ts`. Workspace-scoped toggles and saved OpenCode project permissions are managed by `components/agent/WorkspacePermissionsMenu.tsx` near the composer; global toggles live in `center/PermissionsPanel.tsx`. Settings are written through `host_update_auto_approve` and broadcast via `host/config`.
- `src/extension/workspace.ts` reads workspace keys from the workspace configuration layer (and global keys from the global layer). `updateAutoApproveSettings` writes workspace keys to ConfigurationTarget.Workspace and global keys to ConfigurationTarget.Global.
