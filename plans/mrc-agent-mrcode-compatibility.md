# mrc-agent × MRCode compatibility plan

Status: Implemented (automated verification passed; manual GUI smoke pending)
Date: 2026-12-26
Extension: `extensions/mrc-agent` (`mrcode.mrc-agent`)
Target version: `1.1.0`

## Goal

Make `mrcode.mrc-agent` install directly in MRCode (Install from VSIX and Import from VS Code), update without a full app restart, and behave the same in MRCode as in VS Code.

## Phase 0 — Baseline and versioning

- [x] Bump `extensions/mrc-agent/package.json` to `1.1.0` and rebuild host/webview/VSIX.
- [x] Update version references in docs/skills.
- [x] Verify extension-host dist is rebuilt before packaging.

## Phase 1 — Install, VS Code import and update lifecycle (P0)

Files: `src-tauri/src/session/extensions.rs`, `extension-host/src/extensions/manager.ts`, `src/components/ExtensionGallery.tsx`, `src/lib/contracts/commands.ts`, `src/stores/extensions.ts`

- [x] `import_vscode_extensions_from`: compare manifest versions; replace older installed copies; detect same-version content changes by directory fingerprint and update those too.
- [x] Auto-enable and activate imported/updated extensions.
- [x] Fix extension-host reload: deactivate/dispose active extensions, clear `require.cache` under the extension directory, reload changed code, and reactivate previously active extensions; support immediate and `onStartupFinished` activation after late install.
- [x] Ensure `Install from VSIX` over an active older version applies the new code without restart (host reload + fresh activation).
- [x] Clean stale command/keybinding/status bar/activation records on disable, uninstall, and reinstall (existing backend cleanup verified; host reload path updated).

Acceptance (automated): `import_vscode_extensions_from` test covers new install, update, same-version rebuild, and no-op re-import. Manual GUI smoke pending.

## Phase 2 — Runtime APIs required by mrc-agent (P0)

Files: `src-tauri/src/session/ipc.rs`, `src-tauri/src/session/mod.rs`, `extension-host/src/api/window.ts`, `extensions/mrc-agent/src/extension/notifications.ts`, `src/lib/command-dispatcher.ts`

- [x] Add `clipboardReadText` / `clipboardWriteText` IPC handlers using clipboard ops in `spawn_blocking`.
- [x] Keep native notification flow (`mrcode.showOsNotification` → `window-show-os-notification`).
- [x] Fix `notifications.ts`: non-actionable notifications use native OS notification in MRCode with toast fallback; actionable notifications use VS Code-compatible messages so action labels/callbacks are preserved without duplicate native/toast display.
- [x] Implement VS Code overloads for `show*Message(message, options?, ...items)` and `MessageItem`; pass modal/detail to Rust/UI; return the original string or `MessageItem`.
- [x] Verify `mrc-agent.autoApprove.*` defaults, persistence in `settings.json`, `onDidChangeConfiguration`, and keep extension settings when syncing effective config back into the frontend store.
- [x] Honor the query in `workbench.action.openSettings` (opens settings JSON with a query notice; extension keys are preserved).

Acceptance (automated): window message overload tests added; settings sync now retains extension keys. Manual GUI smoke pending.

## Phase 3 — Editor/workspace sync and remove mrc-agent hardcoding (P1)

Files: `src/components/AppShell.tsx`, `src/lib/extension-editor-sync.ts`, `src-tauri/src/session/documents.rs`, `src-tauri/src/session/ipc.rs`, `src-tauri/src/commands/session_ops.rs`, `extension-host/src/api/workspace.ts`, `extension-host/src/api/textDocument.ts`, `extension-host/src/api/textEditor.ts`, `extension-host/src/api/window.ts`, `src/lib/command-dispatcher.ts`

- [x] Sync open/close/change/save/active-editor state from the frontend store to Rust and the extension host; Rust keeps an open-document snapshot and replays it when the host starts.
- [x] Populate `workspace.textDocuments` with real host `TextDocument` instances and `activeTextEditor` from synced active-editor events.
- [x] Support generic `<viewId>.focus` from contributed view layouts instead of hardcoded `mrc-agent.view.focus` / `mrc-agent.openView`.
- [x] Run `mrc-agent.addSelectionToChat` / `addFileToChat` / `openView` through the extension's own command handlers using synced active-editor/selection state; removed all mrc-agent-specific branches from `command-dispatcher.ts`.
- [x] Verify `when` clauses for editor context menus and keybindings (existing context/when logic unchanged; commands now resolve via extension host).

Acceptance (automated): extension-host document sync test covers opened/changed/saved/closed normalization. Manual GUI smoke pending.

## Phase 4 — Webview/UI hardening and tests (P1)

Files: `src/components/ExtensionWebview.tsx`, `src/stores/webviews.ts`, `src/components/Sidebar.tsx`, `src-tauri/src/session/webview.rs`, `extension-host/src/api/ui.ts`

- [ ] Smoke test Activity Bar icon, sidebar webview, Agent Center and fullscreen panels in MRCode (requires GUI run).
- [x] Review `updateHtml`/resolve flow and reveal/focus handling; no additional race fix was required beyond the existing state-based implementation.
- [ ] Verify CSP/`mrcode-ext` protocol/`asWebviewUri` on Linux, Windows, macOS (manual).
- [ ] Test status bar item click → open view in GUI.
- [x] Add extension-host tests for document sync and window message overloads; existing activation/commands/workspace tests pass.

Acceptance: clean install of mrc-agent in MRCode works end-to-end (manual GUI smoke pending).

## Phase 5 — Verification, docs and distribution (P1)

- [x] `cd extension-host && npm run build && npx tsc --noEmit && npm test` (113 tests pass)
- [x] `cd extensions/mrc-agent && npm run typecheck && npm test && npm run build && npm run package` (17 tests pass; VSIX built)
- [x] `cd src-tauri && cargo check && cargo test` (46 tests pass)
- [x] Root: `npx tsc --noEmit && npm run build` (pass)
- [ ] Run manual smoke matrix in VS Code and MRCode (install/update, Auto Approve/YOLO persistence, notifications, clipboard, context menu/keybindings, reload).
- [x] Update docs (`skills/mrc-agent/references/testing.md`, plan version references).
- [x] Produce `extensions/mrc-agent/mrc-agent-1.1.0.vsix` (old 1.0.0 artifact removed); optional marketplace publication for direct in-gallery install remains optional.
