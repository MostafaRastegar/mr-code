---
name: mrc-agent-extension
description: Develop and maintain the mrc-agent extension (OpenCode sidebar + Agent Center) in MRCode. Use when changing agent sessions, SSE sync, model/effort/agent selection, Agent Center tabs, RPC methods, shared OpenCode service integration, or packaging the VSIX.
---

# MRCode Agent Extension Development

## Orientation

- Extension root: `extensions/mrc-agent/`.
- Host entry: `src/extension.ts` → `src/rpc.ts` (`src/rpc/*`) → `src/opencode/manager.ts` → `src/opencode/runtime.ts` + `src/opencode/api/*`.
- Webview entry: `webview/src/main.tsx` → `AgentView.tsx` / `AgentCenter.tsx` → `webview/src/lib/agent/controller/*`.
- OpenCode shared service discovery: `src/opencode/service.ts` (reads `~/.local/state/opencode/service.json`, starts `opencode serve --service` when missing, never kills the shared service on stop).
- Session state is server-sourced. SSE events are handled in `controller/events.ts`; never overwrite fresh server state with stale optimistic state.

## Rules

- Keep browser webview changes standard so the extension still works in VS Code; use `request(...)` RPCs for host actions.
- Preserve RPC names/payloads and public controller exports unless implementing a coordinated change.
- Keep session updates immutable (`state.sessions = state.sessions.map(...)`) so zustand re-renders.
- Add tests for controller event handling and text direction behavior (`test/`), and run all gates before packaging.
- Update release notes for every user-visible change and version bump: `extensions/mrc-agent/CHANGELOG.md`, root `CHANGELOG.md`, and `documentation/docs/changelog.md` must stay in sync so release notes never lag behind.
- Update `.opencode/plans/extension-compat-plan.md` only when working on the broader MRCode extension compatibility plan.

## References

- `references/architecture.md` — module layout and data flow.
- `references/development.md` — how to add RPCs, events, panels, and skills mapping.
- `references/testing.md` — build/test/smoke checklist.
