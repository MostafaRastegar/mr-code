# MRCode Quick Start

Get up and running with MRCode in desktop mode, browser mode, or browser + remote backend mode.

---

## 1. Desktop App in 5 Minutes

> Prerequisites: Node.js 20+, Rust/Cargo (install via [rustup](https://rustup.rs/)), and [Tauri system dependencies](installation.md#platform-specific-dependencies).

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install
npm run tauri:dev
```

MRCode opens with:

- Custom titlebar and layout controls (single/two/three columns, split editor)
- Activity Bar, Explorer, Editor Area, Panel Area, and Status Bar
- Monaco Editor and xterm.js integrated terminal
- Git, Search, Agent, and extension services backed by Rust

### Open a folder and edit

1. Click the **Open Folder** button in Explorer (folder icon).
2. Expand folders and click a file to open it in Monaco.
3. Edit the file; the tab shows an unsaved indicator.
4. Press `Ctrl+S` (`Cmd+S` on macOS) to save.
5. Use the Explorer toolbar to create files/folders, refresh, copy, paste, rename, or delete.

### Command Palette and Quick Open

- `Ctrl/Cmd+Shift+P` opens the Command Palette (save, layout presets, split editor, terminal, agent commands, settings, zoom, etc.).
- `Ctrl/Cmd+P` opens Quick Open to search files in the workspace.
- `Ctrl/Cmd+Shift+O` opens symbol search.
- `Ctrl/Cmd+Shift+E` / `F` / `G` / `X` focus Explorer, Search, Source Control, and Extensions.

### Terminal

Press the backquote shortcut (``Ctrl+` `` on Windows/Linux, ``Cmd+` `` on macOS) or use the terminal icon in the status bar.

- Terminals are real PTY sessions rendered by xterm.js.
- Use the `+` button in the terminal tabs to create multiple terminals.
- Terminal themes and fonts follow MRCode settings.
- Closing a terminal shuts down its PTY cleanly.

### Search and replace

1. Open the Search view from the Activity Bar (`Ctrl/Cmd+Shift+F`).
2. Type a query and choose case-sensitive, whole-word, regex, and include/exclude filters.
3. Click a result to open the file at the matching line.
4. Enter replacement text and use **Replace All**.

### Git

1. Open a repository folder and select **Source Control** (`Ctrl/Cmd+Shift+G`).
2. Review changed files, stage/unstage individual files or all changes.
3. Enter a commit message and commit.
4. Use branch controls to list, create, switch, or delete branches.
5. Push/pull through the configured `origin` remote (pull supports fast-forward merges).
6. Open the **Git History** panel for recent commits and click a changed file to view its diff.

### Agent (OpenCode)

MRCode integrates with the OpenCode CLI:

- Requires `opencode` >= 2.6.0 on `PATH`, or set `OPENCODE_BINARY` / configure the path in Agent settings.
- Open Agent from the Activity Bar.
- MRCode detects and starts the OpenCode server, streams session events, and exposes sessions, permissions, models, commands, shells, and configuration.
- Agent server startup/shutdown is managed per workspace and stops when the app shuts down.

---

## 2. Browser Mode (Local Files)

```bash
npm run dev
# open http://localhost:1420
```

The browser build uses the same UI. Commands normally sent to Tauri are routed by `src/lib/tauri.ts` to the browser backend.

### Open local files

1. Click **Open Folder** in Explorer.
2. Select a folder in the browser's directory picker (Chromium-based browsers).
3. If the picker is unavailable, MRCode opens the OPFS workspace `/browser/BrowserWorkspace` instead.
4. Create/edit/save files, rename, delete, copy, search, and replace locally in the browser.

Local files stay in the browser/OS filesystem handles:

- Handles are stored in IndexedDB (`mrcode-browser-db`).
- Workspace metadata is stored in `localStorage`.
- OPFS workspaces restore automatically after reload.
- Real folder handles may ask for permission again after a full browser restart.

### Local browser limits

- File watching is not available in browser filesystem APIs.
- Git and Agent cannot read local browser files. Use a remote workspace.
- Directory/file pickers require Chromium on `localhost` or HTTPS.

---

## 3. Remote Backend (Terminal, Git, Agent, Remote Workspaces)

Start the server:

```bash
npm run server
# default: http://127.0.0.1:7331
```

With a token:

```bash
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331 --token YOUR_TOKEN
```

Then in the browser:

1. Click the **Remote Server** button (plug icon in Explorer or **Offline** in the status bar).
2. Enter the server URL, optional token, and click **Connect**.
3. Enter a folder path on the server (or use **Server CWD** / **Home** shortcuts).
4. Click **Open Remote Folder**.

Now the workspace path is a server path (for example `/home/user/project`):

- Explorer and editor read/write files through `POST /rpc`.
- Search and replace run on the server.
- Terminal sessions run on the server and start in the remote workspace path.
- Source Control runs `git2` operations on the server repository.
- Agent runs OpenCode on the server in the workspace.

Remote event streams use `GET /events` (Server-Sent Events). Terminal output arrives as `terminal-data:<id>`; Agent events arrive as `agent://...`.

### Remote server options

```bash
mrcode-server [--host 127.0.0.1] [--port 7331] [--token TOKEN]
```

Environment: `MRCODE_SERVER_TOKEN` (default token), `OPENCODE_BINARY` (agent binary override), `RUST_LOG` (server logging).

### Remote security

- Default bind is `127.0.0.1` only.
- Use `--token` when binding to non-loopback addresses.
- The server uses HTTP/SSE; use an SSH tunnel or TLS reverse proxy for untrusted networks.
- The server account can access files and spawn shells on the server machine.

---

## 4. Testing and Checks

```bash
# Frontend checks
npx tsc --noEmit
npm test
npm run build

# Rust checks and tests
cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
cargo build -p mrcode-remote
```

Manual quick check for the remote server:

```bash
curl http://127.0.0.1:7331/health
curl -X POST http://127.0.0.1:7331/rpc \
  -H 'Content-Type: application/json' \
  -d '{"command":"server_info","args":{}}'
```

---

## 5. Troubleshooting

**Monaco not loading in browser** — Clear `node_modules` and reinstall, then run `npm run dev`; check DevTools console for asset errors.

**Tauri fails to start** — Ensure platform dependencies (WebKitGTK 4.1 on Linux, Xcode tools on macOS, MSVC + WebView2 on Windows) are installed.

**Rust compilation errors** — Run `cd src-tauri && cargo clean && cargo build`, and confirm Rust 1.78+.

**Browser terminal/Git/Agent not working** — Connect to `mrcode-server` from the Remote Server dialog. Git additionally requires a remote workspace folder, not `/browser/...`.

**Remote connection refused** — Check the server is listening on the expected host/port, the URL is reachable from the browser, and the token matches.

---

## 6. Documentation

- [Installation Guide](installation.md)
- [Features Overview](features.md)
- [Browser and Remote Backend](../architecture/remote-development.md)
- [Architecture Overview](../architecture/overview.md)
- [Library Guide](../library-guide.md)
- [Documentation Index](../README.md)
