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
