---
title: CLI Reference
description: Command-line entry points for the MRCode desktop app, browser frontend, and mrcode-server remote backend.
---

# CLI Reference

MRCode has three command-line entry points:

1. Desktop app binary (`mrcode`) built with `npm run tauri:build`
2. Browser frontend development/build commands (`npm run dev`, `npm run build`)
3. Remote backend server (`mrcode-server`) from `crates/mrcode-remote`

The desktop binary currently does not implement a custom flag parser for flags such as `--install-extension`, `--goto`, or `--wait`. Use the UI and the commands below.

---

## Desktop app

```bash
npm run tauri:dev      # development with Next.js hot reload and Tauri window
npm run tauri:build    # production bundles under src-tauri/target/release/bundle/
```

Linux build requirements include `libwebkit2gtk-4.1-dev` (not 4.0), `libjavascriptcoregtk-4.1-dev`, `libsoup-3.0-dev`, `libgtk-3-dev`, `libssl-dev`, `libayatana-appindicator3-dev`, and `librsvg2-dev`. macOS requires Xcode Command Line Tools; Windows requires MSVC Build Tools and WebView2.

Optional extension-host Node binaries:

```bash
npm run download-node        # current host platform
npm run download-node:all    # all supported platforms
```

---

## Browser frontend

```bash
npm run dev        # Next.js dev server on http://localhost:1420
npm run build      # static export to out/
npm run preview    # serve the static out/ directory
```

Browser mode:

- **Open Folder** uses the File System Access API (Chromium, secure context) or OPFS fallback.
- **Remote Server** connects to `mrcode-server` for terminal, Git, Agent, and remote workspaces.

---

## Remote server (`mrcode-server`)

Built from `crates/mrcode-remote`:

```bash
npm run server
# or
cargo run -p mrcode-remote -- [OPTIONS]

# release binary
cargo build -p mrcode-remote --release
./target/release/mrcode-server [OPTIONS]
```

### Options

| Option | Default | Description |
|---|---|---|
| `--host <host>` | `127.0.0.1` | Interface to bind |
| `--port <port>` | `7331` | TCP port |
| `--token <token>` | unset | Require bearer token for `/rpc` and `/events`; overrides `MRCODE_SERVER_TOKEN` |
| `--help`, `-h` | — | Print usage and exit |

Examples:

```bash
# Localhost, no auth (suitable for local development)
mrcode-server

# Expose on LAN with token auth
mrcode-server --host 0.0.0.0 --port 7331 --token "$(openssl rand -hex 24)"

# Port from environment variable
MRCODE_SERVER_TOKEN=secret mrcode-server --host 0.0.0.0 --port 7331
```

### HTTP endpoints

| Method | Path | Description |
|---|---|---|
| `POST` | `/rpc` | Execute `{ "command": "...", "args": {...} }` |
| `GET` | `/events` | Server-Sent Events stream |
| `GET` | `/health` | `{ "ok": true, "name": "mrcode-server", "version": "1.0.0" }` |
| `OPTIONS` | any | CORS preflight response |

Example:

```bash
curl http://127.0.0.1:7331/health

curl -X POST http://127.0.0.1:7331/rpc \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer secret' \
  -d '{"command":"server_info","args":{}}'
```

### RPC command groups

- **Terminal:** `create_terminal`, `terminal_ready`, `write_to_terminal`, `resize_terminal`, `close_terminal`, `list_terminals`, terminal profile commands
- **Git:** `git_status`, `git_get_diff`, `git_get_file_at_head`, `git_stage_file`, `git_stage_all`, `git_unstage_file`, `git_commit`, `git_push`, `git_pull`, `git_fetch`, `git_discard_file`, `git_discard_all`, `git_log`, branch commands, stash commands
- **Agent:** all `agent_*` commands used by the frontend (requires `opencode` >= 2.6.0 on the server)
- **Filesystem/search:** `read_file`, `read_file_data_url`, `write_file`, `read_directory`, `read_directory_tree`, `list_directory`, `create_file`, `create_folder`, `delete_file`, `delete_folder`, `rename_path`, `copy_path`, `get_file_language`, `search_files`, `search_in_files`, `replace_in_files`, `workspace_find_files`, `workspace_find_text`
- **Server:** `server_info`, `get_platform`, `get_app_version`, `get_resource_metrics`

See [Browser Mode and Remote Backend](../architecture/remote-development.md) for the protocol, event names, and security model.

---

## Environment variables

| Variable | Used by | Description |
|---|---|---|
| `MRCODE_SERVER_TOKEN` | `mrcode-server` | Default authentication token |
| `OPENCODE_BINARY` | `mrcode-agent` (desktop and server) | Path to the OpenCode CLI binary |
| `MRCODE_EXTENSIONS_DIR` | `mrcode-core` | Override extensions directory |
| `MRCODE_SKIP_NODE_VERIFY` | extension host | Skip vendored Node.js hash verification for development |
| `MRCODE_SKIP_VSX_VERIFY` | VSIX installer | Skip VSIX verification (development only; avoid in production) |
| `RUST_LOG` | desktop/server | Tracing filter when logging is initialized (for example `RUST_LOG=debug`) |
| `RUSTC_WRAPPER` | builds | Optional compiler wrapper such as `sccache` |
| `HTTP_PROXY` / `HTTPS_PROXY` / `NO_PROXY` | reqwest clients (marketplace, Agent HTTP) | Standard proxy variables read by the underlying HTTP client |
| `SHELL` | `mrcode-terminal` | Default shell on Unix when no shell is specified |

---

## Development and test commands

```bash
npx tsc --noEmit          # TypeScript check
npm test                  # Vitest
npm run lint              # ESLint
npm run build             # Next.js production export

cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
cargo check -p mrcode-remote
```

---

## See Also

- [Installation](../getting-started/installation.md)
- [Browser Mode and Remote Backend](../architecture/remote-development.md)
- [Configuration Options](configuration-options.md)
- [Keyboard Shortcuts Reference](keyboard-shortcuts-reference.md)
