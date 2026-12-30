# mrcode-remote

Remote backend server for MRCode browser clients.

This crate builds the `mrcode-server` binary. It exposes terminals, Git operations, the OpenCode Agent, remote filesystem/search operations, and workspace helpers over an HTTP JSON RPC endpoint and a Server-Sent Events stream.

## Build and run

```bash
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

With authentication:

```bash
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN
# or
MRCODE_SERVER_TOKEN=YOUR_TOKEN cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331
```

Release binary:

```bash
cargo build -p mrcode-remote --release
./target/release/mrcode-server --help
```

## CLI

```
mrcode-server [--host 127.0.0.1] [--port 7331] [--token TOKEN]
```

- `--host` — bind address, default `127.0.0.1`
- `--port` — TCP port, default `7331`
- `--token` — optional bearer token (also read from `MRCODE_SERVER_TOKEN`)
- `--help`, `-h` — show usage

## Endpoints

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/rpc` | Execute a command: `{ "command": "...", "args": {...} }` |
| `GET` | `/events` | SSE stream of `{ "event": "...", "payload": ... }` frames |
| `GET` | `/health` | Health check `{ "ok": true, "name": "mrcode-server", "version": "0.3.0" }` |

When a token is configured, send `Authorization: Bearer <token>` (or `?token=<token>` on `/events`). CORS preflight (`OPTIONS`) is supported for browser clients.

## Commands

### Terminal

`create_terminal`, `create_terminal_with_options`, `terminal_ready`, `write_to_terminal`, `resize_terminal`, `close_terminal`, `list_terminals`, `register_terminal_profile`, `unregister_terminal_profile`, `get_terminal_profile`, `list_terminal_profiles`

Events: `terminal-data:<id>`, `terminal-closed:<id>`

### Filesystem and search

`read_file`, `write_file`, `read_directory`, `read_directory_tree`, `list_directory`, `create_file`, `create_folder`, `delete_file`, `delete_folder`, `rename_path`, `copy_path`, `get_file_language`, `search_files`, `search_in_files`, `replace_in_files`, `workspace_find_files`, `workspace_find_text`

### Git

`git_status`, `git_get_diff`, `git_get_file_at_head`, `git_stage_file`, `git_stage_all`, `git_unstage_file`, `git_commit`, `git_push`, `git_set_upstream`, `git_pull`, `git_fetch`, `git_discard_file`, `git_discard_all`, `git_log`, `git_list_branches`, `git_checkout_branch`, `git_create_branch`, `git_delete_branch`, `git_stash_save`, `git_stash_list`, `git_stash_pop`, `git_stash_drop`

### Agent

All frontend `agent_*` commands. Backed by `mrcode-agent::AgentManager` and requires an `opencode` binary (minimum version 2.6.0; override with `OPENCODE_BINARY`).

### Server

`server_info`, `get_platform`, `get_app_version`, `get_resource_metrics`

## Example RPC

```bash
curl -X POST http://127.0.0.1:7331/rpc \
  -H 'Content-Type: application/json' \
  -H 'Authorization: Bearer YOUR_TOKEN' \
  -d '{"command":"read_file","args":{"path":"/home/user/project/README.md"}}'
```

## Security

- Defaults to loopback (`127.0.0.1`) only
- Supports bearer-token authentication
- Transport is HTTP/SSE; use an SSH tunnel, VPN, or TLS reverse proxy for untrusted networks
- Runs commands and PTYs with the privileges of the server account

## Used by

- MRCode browser mode (`src/lib/browser/remote.ts`, `src/components/RemoteDialog.tsx`)

## License

MIT
