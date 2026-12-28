# Testing Checklist

## Automated

```bash
cd extensions/mrc-agent
npm run typecheck   # host + webview tsconfigs
npm test            # node:test: controller pending/stop, RTL, JSONC
npm run build
npm run package
```

## Runtime smoke

- Shared OpenCode service discovered on existing port (from `~/.local/state/opencode/service.json`); fallback standalone only if shared service fails.
- TUI ↔ extension sync: new/rename/delete session, streaming messages, model/provider variant (effort), agent, permissions replied in TUI, inbox queue/cancel.
- Send prompt: pending state clears, Stop interrupts active run and cancels inbox items.
- Fullscreen menu item opens the Agent webview panel; Exit fullscreen/Escape closes it.
- RTL: Persian messages/composer right aligned; shell/code stay LTR.
- Agent Center tabs load and Skills toggle updates OpenCode config policies.
- Reload window keeps working and does not kill the shared OpenCode service.

## Compatibility (broader MRCode)

- Run `npm run scan:extensions` from repo root.
- Extension host: `cd extension-host && npx tsc --noEmit && npm test && npm run build`.
- Rust: `cd src-tauri && cargo check`.

## Install / update smoke

- Install `extensions/mrc-agent/mrc-agent-1.1.0.vsix` from MRCode → Extensions, then replace an active 1.0.0 install with it and confirm the new code is active without restarting MRCode.
- Mirror the extension in VS Code, run Import from VS Code in MRCode, confirm the newer version replaces the stale copy and is enabled/activated; re-import should report no changes.
- Verify extension webview state, editor open/dirty lists, context-menu/keybinding chat actions, clipboard copy, confirm modals, and notifications.

## Auto Approve smoke

- Verify workspace toggles persist in workspace settings, global toggles persist in user settings, and both survive reload in VS Code and MRCode.
- Verify workspace permissions and saved workspace permissions are managed from the composer popover, while browser/MCP/notifications/YOLO stay in Agent Center → Permissions.
- Confirm an eligible OpenCode permission request is answered with `once` without creating saved permissions.
- Confirm OpenCode hard-deny policies still block actions with YOLO Mode enabled.
- Confirm notifications fire for pending approvals, and for auto-approved shell commands running past 30 seconds in MRCode/VS Code.
- Toggle edit/read/shell permissions off/on and confirm the agent prompts when off and proceeds silently when on; verify agent hard-deny policies (e.g. Plan agent edits) and saved always-allow rules still hold.
- Type an unsent draft, switch to another sidebar activity and back, switch sessions, and reload: the draft must be restored per session and cleared after send.
- Switch agents (including a custom `.opencode/agents` color) and confirm the composer border/focus/tint uses the agent's declared `color`.
