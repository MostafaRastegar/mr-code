---
title: Browser Mode and Remote Backend
description: Local browser editing with the File System Access API and remote terminal, Git, Agent, and workspace access through mrcode-server.
---

# Browser Mode and Remote Backend

MRCode can run in the browser using the same Next.js/React frontend as the desktop application. It also supports remote workspaces from the desktop app via the built-in Remote/SSH dialog.

Remote development combines two capabilities:

1. **Local browser editing** — open and edit real local files from the browser.
2. **Remote backend** — connect to `mrcode-server` for a real PTY terminal, Git, the OpenCode Agent, remote workspaces, search, and file operations.

The desktop application uses Tauri IPC for local workspaces, and can route remote-workspace operations to a connected `mrcode-server` (Direct URL or built-in SSH tunnel).

See also: [Remote SSH / Remote Server Guide](../guides/remote-ssh.md).

---

## Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                  Browser (Next.js static export)             │
│  Monaco · xterm.js · React shell · Zustand stores            │
│                                                              │
│  src/lib/tauri.ts                                            │
│    ├── Tauri runtime? ──► Tauri invoke/listen/open/save      │
│    └── Browser runtime ──► src/lib/browser/backend.ts        │
│                              ├── /browser/... paths          │
│                              │     File System Access API    │
│                              │     + OPFS fallback           │
│                              │     + IndexedDB handle cache  │
│                              └── other paths / remote cmds   │
│                                    HTTP RPC + SSE            │
└──────────────────────────────┬───────────────────────────────┘
                               │ POST /rpc, GET /events
┌──────────────────────────────▼───────────────────────────────┐
│                      mrcode-server                            │
│  crates/mrcode-remote                                         │
│  ├── TerminalManager (portable-pty + PTY reader threads)      │
│  ├── Git operations (git2)                                    │
│  ├── AgentManager (mrcode-agent → OpenCode server + SSE)      │
│  ├── File operations, search, replace, workspace helpers      │
│  └── EventBus → SSE subscribers                               │
└──────────────────────────────────────────────────────────────┘
```

The browser backend decides where a command runs:

- Commands with a `/browser/...` path use the local browser filesystem.
- Git, terminal, Agent, and remote-workspace commands use the configured `mrcode-server`.
- Local-workspace terminal requests send `cwd: null` because the server cannot access files chosen through the browser's file picker.
- Git commands on a local `/browser/...` workspace return a clear error asking you to connect to a server and open a remote folder.

---

## Local Browser Editing

### Requirements

- A Chromium-based browser (Chrome, Chromium, Edge) for the File System Access API.
- A secure context: `http://localhost` / `http://127.0.0.1` during development, or HTTPS in production.
- Browsers without `showDirectoryPicker` fall back to an OPFS workspace under `/browser/BrowserWorkspace`.

### How it works

`src/lib/browser/fs.ts` implements file operations over browser filesystem handles:

- **Roots** are registered directory/file handles stored in IndexedDB (`mrcode-browser-db`).
- Workspace paths use the prefix `/browser/<root-id>`, for example `/browser/my-project`.
- The OPFS workspace uses the fixed path `/browser/BrowserWorkspace`.
- Files can be opened, read, written, created, deleted, renamed, copied, searched, and replaced.
- Root metadata and recent workspace state are stored in `localStorage`.
- Handles can be compared with `isSameEntry` so re-picking the same folder reuses the existing root.
- Read/write permission is checked with `queryPermission`; re-opening a stored folder may require picking it again so the browser can grant permission.

### Supported local operations

| Operation | Implementation |
|---|---|
| Open folder | `showDirectoryPicker({ mode: 'readwrite' })` or OPFS fallback |
| Open file | `showOpenFilePicker` or `<input type="file">` import fallback |
| Save As | `showSaveFilePicker` or OPFS fallback |
| Read/write file | FileSystemFileHandle `getFile()` / `createWritable()` |
| Create file/folder | Directory handle `getFileHandle` / `getDirectoryHandle` |
| Delete | `removeEntry` (recursive for folders) |
| Rename/copy | Copy handles to target name then remove old entry where needed |
| Search files | Recursive handle walk with ignored directories skipped |
| Search/replace in files | Regex or literal search over readable text files |
| Workspace restore | IndexedDB handles + `localStorage` session metadata |

### Limits

- Browser APIs cannot spy on arbitrary filesystem changes; file watching commands are no-ops in browser mode.
- `Git` cannot run against files that exist only in the browser. Use a remote workspace for Git.
- Very large folders and binary files are skipped or handled as text; search skips files containing NUL bytes.
- File handles from a previous session may require a permission gesture after a full browser restart.

---

## Remote Backend

### Building and running

From the repository root:

```bash
# Build and run the server binary
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331

# Through the npm script
npm run server

# Bind to all interfaces with authentication
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN

# Token from the environment
MRCODE_SERVER_TOKEN=YOUR_TOKEN npm run server -- --host 0.0.0.0 --port 7331
```

Binary location after building: `target/debug/mrcode-server` (or `target/release/mrcode-server`).

### CLI options

| Option | Default | Description |
|---|---|---|
| `--host <host>` | `127.0.0.1` | Interface to bind |
| `--port <port>` | `7331` | TCP port |
| `--token <token>` | unset | Require `Authorization: Bearer <token>` or `?token=<token>` for `/events` and `/rpc` |
| `--help`, `-h` | — | Show usage |

Environment variable `MRCODE_SERVER_TOKEN` provides the default token. An explicit `--token` overrides it.

### Protocol

**`POST /rpc`**

Request:

```json
{
  "command": "read_file",
  "args": { "path": "/home/user/project/README.md" }
}
```

Success response:

```json
{
  "ok": true,
  "result": "..."
}
```

Error response (HTTP 200 with `ok: false`):

```json
{
  "ok": false,
  "error": "File does not exist"
}
```

**`GET /events`**

Server-Sent Events stream. Each event frame has:

```
data: {"event":"terminal-data:terminal-1","payload":{"id":"terminal-1","data":"..."}}
```

Event names match Tauri event names used by the frontend:

- `terminal-data:<terminalId>` / `terminal-closed:<terminalId>`
- `agent://status`, `agent://event`, `agent://log`, `agent://permission`, `agent://permission-resolved`, `agent://resync`

**`GET /health`**

Returns `{ "ok": true, "name": "mrcode-server", "version": "1.0.0" }`. Health is subject to token auth when a token is configured.

CORS is enabled for browser clients (`Access-Control-Allow-Origin: *`, `OPTIONS` preflight support, `Authorization` and `Content-Type` headers).

### Supported RPC commands

#### Terminal

`create_terminal`, `create_terminal_with_options`, `terminal_ready`, `write_to_terminal`, `resize_terminal`, `close_terminal`, `list_terminals`, `register_terminal_profile`, `unregister_terminal_profile`, `get_terminal_profile`, `list_terminal_profiles`.

#### Git

`git_status`, `git_get_diff`, `git_get_file_at_head`, `git_stage_file`, `git_stage_all`, `git_unstage_file`, `git_commit`, `git_push`, `git_set_upstream`, `git_pull`, `git_fetch`, `git_discard_file`, `git_discard_all`, `git_log`, `git_list_branches`, `git_checkout_branch`, `git_create_branch`, `git_delete_branch`, `git_stash_save`, `git_stash_list`, `git_stash_pop`, `git_stash_drop`.

#### Agent

All `agent_*` commands used by the frontend, including status/detection, start/stop, sessions, messages, prompts, commands, permissions, saved permissions, models/providers/agents/commands/skills, MCP/plugins, configuration, integrations, credentials, shells, inbox, forms, and file search. These are backed by `mrcode-agent::AgentManager` and require an installed OpenCode binary (`opencode`, minimum version 2.6.0) on the server machine. Set `OPENCODE_BINARY` to override discovery.

#### Filesystem and workspace

`read_file`, `read_file_data_url`, `write_file`, `read_directory`, `read_directory_tree`, `list_directory`, `create_file`, `create_folder`, `delete_file`, `delete_folder`, `rename_path`, `copy_path`, `get_file_language`, `search_files`, `search_in_files`, `replace_in_files`, `workspace_find_files`, `workspace_find_text`, plus `server_info` and `get_platform`.

### Browser connection flow

1. Open the browser app and click the **Remote Server** button (Explorer header or status bar).
2. Enter the server URL and optional token, then click **Connect**.
3. The client checks `/health`, fetches `server_info`, and opens the `/events` stream.
4. Connection settings and token are stored in `localStorage` (`mrcode-remote-url`, `mrcode-remote-token`) and reconnect automatically on reload.
5. Enter a server folder path (absolute path on the server; relative paths are resolved against the server's working directory) and click **Open Remote Folder**.
6. Files, search, Git, terminal, and Agent operations now use the server path.

### Security considerations

- `mrcode-server` executes commands and opens PTYs on the machine where it runs.
- Default bind is loopback only (`127.0.0.1`).
- Token authentication is optional for localhost and strongly recommended for any non-loopback bind.
- The server currently uses HTTP, not TLS. Use an SSH tunnel, VPN, or TLS reverse proxy when connecting across untrusted networks.
- Remote file commands accept paths on the server machine; run the server under an account with only the filesystem access you intend to expose.
- Do not expose the server port publicly without authentication.
- Local browser files are never uploaded automatically. Only commands issued for remote paths or remote-only features are sent to the server.

---

## Remote Workspaces vs Local Browser Workspaces

| Feature | Local `/browser/...` workspace | Remote server workspace |
|---|---|---|
| Open folder | File System Access picker | Remote dialog with server path |
| File edit/save | Browser File System Access API | Server RPC |
| Search/replace | Browser handle traversal | Server `ignore` + regex |
| Terminal | Remote server terminal (starts in server cwd) | Remote server terminal (starts in workspace) |
| Git | Not available; use remote workspace | Full git2 operations |
| Agent | Remote agent runs in its own server workspace | Remote agent runs in workspace path |
| Persistence | IndexedDB handles + localStorage | Session localStorage + server filesystem |

---

## Adding a new remote command

1. Implement the operation in `crates/mrcode-remote/src/` (`fs_ops.rs`, `git_ops.rs`, `agent_ops.rs`, or `main.rs`).
2. Add the command to `dispatch` in `crates/mrcode-remote/src/main.rs`.
3. Route it from `src/lib/browser/backend.ts` (local vs remote path rules).
4. If it emits events, send them through `EventBus` so `/events` subscribers receive `{ "event", "payload" }` frames matching the frontend `listen()` names.
5. Add tests or verify with a `POST /rpc` request and an event stream check.

---

## Desktop SSH tunnel

The desktop app includes a built-in SSH tunnel mode (Remote / SSH dialog). It uses your local `ssh` client to forward a local port to `mrcode-server` on the remote host, then connects MRCode to the forwarded local URL. For Docker, publish the `mrcode-server` port and use Direct URL, or SSH to the Docker host.

See the [Remote SSH / Remote Server Guide](../guides/remote-ssh.md) for install/run/test steps.
