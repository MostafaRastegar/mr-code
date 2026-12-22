# MRCode Features

Status for MRCode **0.3.0**. MRCode runs as a desktop Tauri application and as a browser frontend. Browser terminals, Git, Agent, and remote workspaces use `mrcode-server`.

---

## Desktop Application

### Editor and UI

- Monaco Editor with syntax highlighting, multi-cursor editing, find/replace, folding, minimap, and tab management
- Custom compact themed titlebar with draggable window regions
- Multi-column split layout with presets (single, two, three columns), split editor right/down, and reset
- Activity Bar: Explorer, Agent, Search, Source Control, Run and Debug, Extensions
- Command Palette (`Ctrl+Shift+P`), Quick Open (`Ctrl+P`), Symbol Search (`Ctrl+Shift+O`)
- Resizable sidebar and panel areas, Problems/Output/Debug Console/Terminal/Git History panels
- Status bar with branch, language, cursor position, problems count, zoom, and terminal toggle
- CSS custom-property theming with dark, light, and high-contrast themes

### Files and workspace

- Open folder and open file dialogs
- Explorer tree with lazy directory loading, file/folder create, rename, delete, copy, paste, duplicate, refresh, collapse all, and keyboard navigation
- Multi-root workspace folders and recent projects
- File watcher for external changes on desktop
- Workspace find files and find text APIs
- Search and replace in files with case sensitivity, whole-word, regex, include/exclude patterns, and grouped results

### Terminal

- xterm.js terminal with real PTY sessions from `mrcode-terminal`
- Multiple terminal tabs
- Terminal resize propagation, web links addon, theme/font settings
- Graceful terminal shutdown with child process cleanup and poisoned-lock recovery
- Remote browser terminal support via `mrcode-server`

### Git

- Native `git2` operations: status, diff, stage/unstage file, stage all, commit, push, pull, fetch, discard, log, branch list/create/checkout/delete, stash save/list/pop/drop
- SCM sidebar with staged/unstaged changes and commit message input
- Branch switcher and Git history panel
- Diff viewer showing HEAD vs working content
- Local browser folders require a remote workspace for Git

### Agent (OpenCode)

- OpenCode binary detection, version check, and server lifecycle management in `mrcode-agent`
- Auto-restart with bounded backoff and health monitoring
- Agent sessions, messages, prompts, commands, abort, mode/model selection
- Streaming session events, permissions and saved permissions
- Models, providers, agents, commands, skills, MCP, plugins, configuration, integrations, credentials, shells, inbox, and forms APIs
- Agent Center UI and Output channel for OpenCode logs
- Browser mode reaches the agent through `mrcode-server`

### Extensions and language services

- Node.js extension host with NNG JSON IPC and worker-thread receive path
- Sandbox and permission model, rate limiting, `SecretStorage` via OS keyring
- VS Code-compatible API surface and language provider bridge
- VSIX installation and marketplace search/install
- LSP integration and Debug Adapter Protocol infrastructure
- Extension-contributed commands, keybindings, menus, status bar items, activity bar items, and tree views

### Keyboard shortcuts

- `Ctrl/Cmd+S` save, `Ctrl/Cmd+Shift+S` save all via command palette/keybindings
- `Ctrl/Cmd+N` new untitled file, `Ctrl/Cmd+Shift+N` new window
- `Ctrl/Cmd+W` close editor, `Ctrl/Cmd+B` toggle sidebar, `Ctrl/Cmd+J` toggle panel
- `Ctrl/Cmd+Shift+P` command palette, `Ctrl/Cmd+P` quick open
- Backquote toggle terminal (``Ctrl+` `` / ``Cmd+` ``), `Shift+Alt+F` format document
- `Ctrl/Cmd+Shift+E` explorer, `Ctrl/Cmd+Shift+F` search, `Ctrl/Cmd+Shift+G` source control, `Ctrl/Cmd+Shift+X` extensions
- `Ctrl/Cmd+=`, `Ctrl/Cmd+-`, `Ctrl/Cmd+0` zoom in/out/reset

---

## Browser Mode

The browser build is the same Next.js/React frontend exported statically. `src/lib/tauri.ts` detects Tauri and routes commands to the browser backend when running outside the desktop shell.

### Local browser workspaces

- Open real local folders with the File System Access API (Chromium-based browsers)
- OPFS fallback when no directory picker is available
- IndexedDB persistence of filesystem handles and localStorage workspace metadata
- File operations: read, write, create file/folder, delete, rename, copy
- Search files and search/replace in files
- Open/save individual files and Save As via browser pickers
- Restore recent/opened OPFS workspace after reload

### Local browser limitations

- File watching is not available through browser filesystem APIs
- Git and Agent cannot access local browser files; connect to `mrcode-server` and open a remote folder
- Persisted handles may require permission confirmation after a full browser restart
- Directory picker requires a secure context (`localhost` or HTTPS)

---

## Remote Backend (`mrcode-server`)

`crates/mrcode-remote` builds the `mrcode-server` binary and exposes:

- `POST /rpc` JSON command endpoint
- `GET /events` Server-Sent Events stream
- `GET /health` health check
- Optional bearer-token authentication via `--token` or `MRCODE_SERVER_TOKEN`
- CORS support for browser clients

Supported command groups:

- **Terminal** — create/ready/write/resize/close/list terminals and profiles
- **Git** — status, diff, file-at-HEAD, staging, commit, push, pull, fetch, discard, log, branches, stash
- **Agent** — all frontend `agent_*` commands
- **Filesystem** — read/write file, directory listing/tree, create/delete/rename/copy, language detection
- **Search** — file search, text search with regex/globs, replace in files
- **Workspace helpers** — `workspace_find_files`, `workspace_find_text`
- **Server info** — version, cwd, home, platform

See [Browser and Remote Backend](../architecture/remote-development.md) for protocol and security details.

---

## Current Known Limitations

- Browser local workspace Git is unavailable by design; use a remote workspace.
- Remote server transport is HTTP/SSE; TLS must be provided by a reverse proxy or SSH tunnel.
- Remote file watching is not implemented; remote workspace refreshes occur through explicit user actions and Agent `filesystem.changed` events.
- Git pull supports fast-forward merges; diverged branches require the terminal.
- DAP step commands and some advanced extension APIs remain incomplete.
- Extension API coverage is broad but not 100% of VS Code.
