# Agent context-menu actions plan

Status: Implemented (automated verification passed; manual GUI smoke pending)
Date: 2026-12-27
Extension: `extensions/mrc-agent` (`mrcode.mrc-agent`)

## Goal

Add Fix, Explain, Code Review, Refactor, Debug, and Deep Plan actions to the editor and Explorer context menus. Each action transfers the target file/selection plus type/lint diagnostics into the chat composer; the user confirms with Enter. Built-in OpenCode commands/skills are installed globally for all workspaces.

## Decisions

- Menu actions prefill the composer and focus it; the user presses Enter to send.
- Built-in commands/skills are installed globally under `~/.config/opencode`.
- Diagnostics sync from MRCode to the extension host is implemented first.

## Phase 1 — Diagnostics sync to extension-host

Files: `src/lib/extension-diagnostics-sync-core.ts`, `src/lib/extension-diagnostics-sync.ts`, `src/components/AppShell.tsx`, `src/lib/browser/backend.ts`, `src-tauri/src/commands/session_ops.rs`, `src-tauri/src/session/documents.rs`, `src-tauri/src/main.rs`, `extension-host/src/bridge.ts`, `extension-host/src/api/languages.ts`

- [x] Sync Monaco markers (`editor.onDidChangeMarkers`) to extension-host as VS Code diagnostics (0-based ranges, severity 0-3) via a new `editor_diagnostics_changed` Tauri command and `workspaceDiagnosticsChanged` IPC message.
- [x] Store external/workspace diagnostics in `LanguagesAPI`, merge with extension diagnostic collections in `languages.getDiagnostics`, dedupe exact duplicates, and fire `onDidChangeDiagnostics`.
- [x] Add extension-host tests for injected diagnostics, merge/dedupe, and change events.
- [x] Add frontend unit tests for marker-to-diagnostic conversion and diffing.

Acceptance: `vscode.languages.getDiagnostics(uri)` from `mrc-agent` returns MRCode TypeScript/lint diagnostics.

## Phase 2 — Built-in OpenCode commands and skills (global)

Files: `extensions/mrc-agent/builtin/opencode/commands/*.md`, `extensions/mrc-agent/builtin/opencode/skills/*/SKILL.md`, `extensions/mrc-agent/src/extension/builtinOpenCode.ts`, `extensions/mrc-agent/src/extension.ts`, `extensions/mrc-agent/package.json`

- [x] Add `mrc-fix` (build), `mrc-explain` (plan), `mrc-review` (plan), `mrc-refactor` (build), `mrc-debug` (build), `mrc-deep-plan` (plan) commands and matching skills.
- [x] Install bundled files into `~/.config/opencode/commands` and `~/.config/opencode/skills` on activation with a manifest, version tracking, and no overwrite of user files.
- [x] Reload OpenCode config after installation and on server ready when files changed.
- [x] Add tests for installer behavior (fresh install, update, user-modified file preserved, stale removal).
- [x] Verify VSIX includes `builtin/opencode/**`.

Acceptance: `/mrc-*` commands and `mrc-*` skills are globally available to OpenCode in any workspace.

## Phase 3 — Context-menu actions and composer flow

Files: `extensions/mrc-agent/package.json`, `extensions/mrc-agent/src/extension.ts`, `extensions/mrc-agent/webview/src/components/AgentView.tsx`, `extensions/mrc-agent/webview/src/components/agent/helpers.ts`

- [x] Contribute six `mrc-agent.*` commands and menu items in `editor/context` (group `6_agent`) and `explorer/context`; keep existing Add Selection/File to Chat items.
- [x] Resolve selection-vs-file scope, selection line range, and diagnostics in the extension host; ignore folders and do not leak the active editor selection into Explorer clicks.
- [x] In the webview, format `/mrc-<action>` + file/selection/diagnostics context into the composer, attach the file and matching skill, focus the composer, and send via the existing slash-command path on Enter.
- [x] Fallback to a plain prompt when the command is not yet available.
- [x] Add tests for action prompt and diagnostic formatting.

Acceptance: Right-click on selection/file in editor or Explorer shows actions; clicking one prefills chat with context and diagnostics; Enter runs the appropriate agent.

## Phase 4 — Verification

- [x] `cd extension-host && npx tsc --noEmit && npm test` (14 suites, 158 tests)
- [x] `cd extensions/mrc-agent && npm run typecheck && npm test && npm run build && npm run package` (41 tests; VSIX rebuilt with builtin assets)
- [x] `cd src-tauri && cargo check`
- [x] `npx tsc --noEmit` and `npm run build` at repo root
- [ ] Manual smoke: selection with type error, whole file, Explorer file, command/skill presence in Agent Center.
