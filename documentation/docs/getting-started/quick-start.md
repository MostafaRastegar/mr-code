---
title: Quick Start
description: Get started with MRCode on desktop, in the browser with local files, or with the remote backend server.
---

# Quick Start

Get productive with MRCode on the desktop, in the browser, or connected to `mrcode-server`.

---

## Desktop App

<!-- SCREENSHOT: screenshots/getting-started/quick-start-desktop.png -->
!!! screenshot "Desktop → Open Folder → workspace loaded"
    Capture the Explorer with a freshly opened folder and the editor area ready.

### Launch from source

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install
npm run tauri:dev
```

### Open a folder

MRCode is project-oriented. Use one of these methods:

- Click the **Open Folder** icon in the Explorer header.
- Use **Open Folder** in the Explorer empty state or recent projects menu.
- Use the command palette command if you have a folder-dialog command/keybinding configured.

Once open, the Explorer sidebar shows the file tree. Expand folders and click a file to open it in Monaco.

### Create and edit files

- Use the Explorer toolbar for **New File**, **New Folder**, **Refresh**, **Collapse All**, copy, paste, rename, and delete.
- `Ctrl/Cmd+S` saves the current file.
- Untitled files use Save As; choose a target path and MRCode writes the content.
- Monaco provides multi-cursor, find/replace, folding, minimap, and syntax highlighting.

### Command palette and quick open

- `Ctrl/Cmd+Shift+P` opens the Command Palette.
- `Ctrl/Cmd+P` opens Quick Open for searching files by name.
- `Ctrl/Cmd+Shift+O` opens symbol search.
- Try commands such as `File: Save`, `View: Toggle Sidebar`, `View: Toggle Terminal`, `View: Toggle Panel`, `Preferences: Open Settings`, `Layout: Two Columns`, `Agent: Open Agent`.

### Integrated terminal

Open the terminal with the backquote shortcut (``Ctrl+` `` / ``Cmd+` ``) or the terminal icon in the status bar.

- Multiple terminal tabs via the **+** button.
- Real PTY sessions rendered by xterm.js.
- Closing a terminal cleans up its PTY and child process.

### Git

1. Open a Git repository folder.
2. Click the Source Control icon (or `Ctrl/Cmd+Shift+G`).
3. Stage/unstage files or stage all changes.
4. Enter a commit message and commit.
5. Use the branch switcher to list/create/switch/delete branches.
6. Push/pull against `origin` (pull supports fast-forward merges).
7. Open **Git History** panel for commit log and file diffs.

Git uses `git2`; no external `git` binary is required for these operations.

### Agent (OpenCode)

- MRCode detects and manages the `opencode` CLI (minimum version 2.6.0).
- Set `OPENCODE_BINARY` or configure the binary path in Agent settings if not on `PATH`.
- Open Agent from the Activity Bar for sessions, prompts, permissions, models, commands, shells, and configuration.

---

## Browser Mode

<!-- SCREENSHOT: screenshots/getting-started/quick-start-browser.png -->
!!! screenshot "Browser → Open Folder → local folder in Explorer"
    Capture the browser editor with a local folder opened through the File System Access picker.

```bash
npm install
npm run dev
# http://localhost:1420
```

Or test a production static export:

```bash
npm run build
npm run preview
```

### Local browser editing

1. Click **Open Folder** in Explorer.
2. Pick a real local folder in Chromium's directory picker (requires `localhost` or HTTPS).
3. If `showDirectoryPicker` is unavailable, MRCode uses the OPFS workspace `/browser/BrowserWorkspace`.
4. Create/edit/save files, rename, delete, copy, search, and replace in the browser.

Local files stay local to the browser page:

- Handles are stored in IndexedDB (`mrcode-browser-db`).
- Session/workspace metadata is stored in `localStorage`.
- Real folder handles may need permission confirmation after a full browser restart.

### Local browser limits

- File system watching is unavailable through browser APIs.
- Git and Agent cannot access local browser files; use a remote workspace.
- Directory/file pickers require Chromium on `localhost` or HTTPS.

---

## Remote Backend

<!-- SCREENSHOT: screenshots/getting-started/quick-start-remote.png -->
!!! screenshot "Remote server dialog connected and a remote terminal running"
    Capture the Remote server dialog with a connected server and the Terminal panel open on a remote workspace.

Start the server:

```bash
npm run server
# or
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

With token authentication:

```bash
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN
# or
MRCODE_SERVER_TOKEN=YOUR_TOKEN npm run server -- --host 0.0.0.0 --port 7331
```

In the browser:

1. Click the **Remote Server** button in Explorer or the **Offline** item in the status bar.
2. Enter the server URL, optional token, and click **Connect**.
3. Enter a folder path on the server (or choose **Server CWD** / **Home**).
4. Click **Open Remote Folder**.

Remote workspaces support:

- File read/write/create/delete/rename/copy
- Search and replace
- Real PTY terminal sessions starting in the workspace
- Full Git operations via `git2`
- OpenCode Agent running on the server
- Server-Sent Events for terminal output and Agent activity

Server endpoints:

| Endpoint | Purpose |
|---|---|
| `POST /rpc` | `{ "command": "...", "args": {...} }` |
| `GET /events` | SSE stream of `{ "event", "payload" }` frames |
| `GET /health` | Health check |

Security defaults: loopback bind (`127.0.0.1`), optional bearer token, HTTP/SSE transport (use SSH tunnel or TLS reverse proxy for remote access). The server can access files and spawn shells on the server machine.

See [Browser Mode and Remote Backend](../architecture/remote-development.md) for details.

---

## Essential Keyboard Shortcuts

### General

| Action | Windows / Linux | macOS |
|---|---|---|
| Command Palette | `Ctrl+Shift+P` | `Cmd+Shift+P` |
| Quick Open | `Ctrl+P` | `Cmd+P` |
| New Untitled File | `Ctrl+N` | `Cmd+N` |
| New Window | `Ctrl+Shift+N` | `Cmd+Shift+N` |
| Save | `Ctrl+S` | `Cmd+S` |
| Toggle Sidebar | `Ctrl+B` | `Cmd+B` |
| Toggle Panel | `Ctrl+J` | `Cmd+J` |
| Toggle Terminal | ``Ctrl+` `` | ``Cmd+` `` |
| Open Settings | `Ctrl+,` | `Cmd+,` |
| Zoom In / Out / Reset | `Ctrl+=` / `Ctrl+-` / `Ctrl+0` | `Cmd+=` / `Cmd+-` / `Cmd+0` |
| Explorer / Search / SCM / Extensions | `Ctrl+Shift+E` / `F` / `G` / `X` | `Cmd+Shift+E` / `F` / `G` / `X` |

### Editing

| Action | Windows / Linux | macOS |
|---|---|---|
| Toggle line comment | `Ctrl+/` | `Cmd+/` |
| Format document | `Shift+Alt+F` | `Shift+Option+F` |
| Find / Replace | `Ctrl+F` / `Ctrl+H` | `Cmd+F` / `Cmd+H` |
| Multi-cursor | `Alt+Click` | `Option+Click` |
| Navigate back / forward | `Ctrl+Alt+Left` / `Ctrl+Alt+Right` | `Ctrl+Alt+Left` / `Ctrl+Alt+Right` |

---

## Verify Your Setup

```bash
# Frontend
npx tsc --noEmit
npm test
npm run build

# Remote server
curl http://127.0.0.1:7331/health
curl -X POST http://127.0.0.1:7331/rpc \
  -H 'Content-Type: application/json' \
  -d '{"command":"server_info","args":{}}'

# Rust
cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
```

---

## Troubleshooting

**Monaco not loading** — Clear `.next/`, `out/`, and `node_modules`, reinstall, and rebuild.

**Tauri fails to start** — Install platform dependencies: WebKitGTK 4.1 packages on Linux, Xcode CLI tools on macOS, MSVC Build Tools + WebView2 on Windows.

**Browser terminal/Git/Agent not working** — Connect to `mrcode-server` in the Remote Server dialog. For Git, open a remote workspace folder rather than `/browser/...`.

**Remote connection fails** — Check `curl <server>/health`, verify the URL/token, and ensure the browser is allowed to reach the server (CORS, HTTPS mixed-content, firewall).

**Rust compilation errors** — Run `cd src-tauri && cargo clean && cargo check` and confirm Rust 1.78+.

See [Troubleshooting](../troubleshooting.md) and [Browser Mode and Remote Backend](../architecture/remote-development.md).
