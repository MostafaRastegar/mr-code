# MRCode Agent – VS Code Extension Plan

## Goal
Create an installable VS Code extension in `vscode-extension/` that provides the MRCode Agent experience (sidebar Agent panel plus the full OpenCode Center panel) with the same UI, styling, and OpenCode workflow as MRCode 0.4.0.

## Deliverables
- Standalone VS Code extension package `mrcode.mrcode-agent` version `0.4.0`.
- Activity Bar container "MRCode Agent" with a webview sidebar view using the MRCode `AgentView` UI.
- Command `MRCode Agent: Open OpenCode Center` opening `AgentCenter` in a separate webview panel.
- Commands for new session, stop current run, toggle Build/Plan mode, start/stop server, refresh, and open settings.
- Status bar item showing OpenCode server state.
- Package artifact: `vscode-extension/mrcode-agent-0.4.0.vsix`.

## Architecture
### Extension host (`vscode-extension/src/`)
- `opencode/discovery.ts`: TypeScript port of OpenCode binary discovery and version validation from `crates/mrcode-agent` (PATH, nvm, `~/.opencode/bin`, local/volta/asdf/bun/pnpm/fnm locations, supported version `>= 2.6.0` major 2, highest valid version selection).
- `opencode/manager.ts`: lifecycle manager spawning `opencode serve --hostname 127.0.0.1 --port <port>` with `OPENCODE_PASSWORD`, workspace cwd, readiness + protocol probing, SSE event loop with resync, permissions tracking, request helper, auto-restart health monitor, graceful shutdown. Mirrors all `agent_*` commands from `crates/mrcode-agent` and `src-tauri/src/commands/agent_ops.rs`.
- `rpc.ts`: maps webview request messages to manager methods and host operations (file dialog, settings, center panel, notifications).
- `extension.ts`: activation, webview view provider, center webview panel, commands, configuration, workspace/editor/config change events, status bar, deactivation cleanup.

### Webview UI (`vscode-extension/webview/src/`)
- Reuse MRCode agent UI files from `src/` (AgentView, AgentCenter, AgentMarkdown, VirtualMessageList, CSS, agent store/controller/api/streaming/permissions) through `scripts/sync-ui.mjs` to keep appearance and behavior identical.
- Local adapters/shims replace Tauri and MRCode app stores:
  - `lib/tauri.ts`: `invoke`/`listen` over VS Code webview messaging; file dialog via host.
  - `lib/settings-store.ts`, `stores/workspace.ts`, `stores/editor.ts`: populated from extension host config/open editors.
  - `stores/windowPrompt.ts`: native VS Code confirm/input prompts through host RPC.
  - `lib/error-handler.ts`: in-webview toast matching MRCode look.
  - `lib/contracts/events.ts`: open center/open settings routed to host.
  - `components/DiffViewer.tsx`: lightweight read-only diff renderer (no Monaco dependency) using the same diff CSS.
- Theme tokens from `src/app.css` (dark MRCode palette) scoped inside the webview.
- `main.tsx` mounts `AgentView` for the sidebar view and `AgentCenter` for the center panel, initializes the agent controller, and handles host actions.

## Build & Packaging
- `build.mjs` using esbuild: bundles extension host (`dist/extension.js`, external `vscode`) and webview (`dist/webview.js`, `dist/webview.css`).
- `scripts/sync-ui.mjs` copies the shared agent UI files from MRCode into the extension.
- `package.json` contributes views container, webview view, commands, configuration (`mrcodeAgent.binaryPath`).
- Package with `@vscode/vsce` to `mrcode-agent-0.4.0.vsix`.

## Validation
- Unit tests for version parsing/validation, binary discovery selection, SSE buffer parsing, permission normalization.
- TypeScript checks, esbuild bundle, VSIX contents check.
- Extension host service test with clean PATH confirming it selects `opencode v2.6.6` from nvm and starts a real OpenCode server.
- Install VSIX locally with `code --install-extension`.
