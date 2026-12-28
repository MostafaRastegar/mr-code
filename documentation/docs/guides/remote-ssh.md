---
title: Remote SSH / Remote Server Guide
description: How to install mrcode-server on a remote machine or container and connect from MRCode desktop or browser.
---

# Remote SSH / Remote Server Guide

This guide explains how to use MRCode against a remote machine (SSH server or Docker container) so you can edit files, run terminals, use Git, search, and run the Agent on the remote host while using MRCode locally.

## How it works

MRCode remote development has two parts:

1. **`mrcode-server`** (runs on the remote machine) — a small HTTP RPC + SSE server from this repo (`crates/mrcode-remote`). It exposes filesystem, terminal (PTY), Git, search, and Agent operations.
2. **MRCode client** (your local desktop/web app) — connects to `mrcode-server` and routes remote workspace operations to it.

Transport/protocol:
- `POST /rpc` — JSON command request/response
- `GET /events` — SSE event stream (terminal output, agent events, etc.)
- `GET /health` — health check

Desktop (Tauri) now supports remote workspaces built in: when a remote workspace is opened, file/git/terminal/agent/search commands are routed to the connected `mrcode-server`. The desktop app can also create an **SSH tunnel** to the remote server for you.

## Prerequisites

Remote machine:
- Linux x86_64 (tested). The prebuilt binary must match the remote OS/arch/glibc.
- `mrcode-server` binary available on the remote.
- Optional: `opencode` (v2.6.0+) on the remote if you want the MRCode Agent to work remotely.

Local machine:
- MRCode desktop app (for built-in SSH Tunnel mode) or browser build.
- `ssh` client (for SSH Tunnel mode).

## 1. Build `mrcode-server`

`mrcode-server` is not a separate installer; build it from this repository.

### Option A — Build on the remote machine

```bash
git clone <this-repo>
cd mr-code
cargo build -p mrcode-remote --release
sudo install -m 755 ./target/release/mrcode-server /usr/local/bin/mrcode-server
```

Or run without installing:

```bash
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

### Option B — Build locally and copy the binary (recommended)

On your local machine (same target OS/arch as the server):

```bash
cargo build -p mrcode-remote --release
scp target/release/mrcode-server user@SERVER:~/.local/bin/mrcode-server
ssh user@SERVER 'chmod +x ~/.local/bin/mrcode-server'
```

The built binary is `target/release/mrcode-server`.

## 2. Run `mrcode-server` on the remote

For SSH-tunnel use (recommended), bind to loopback on the remote:

```bash
mrcode-server --host 127.0.0.1 --port 7331 --token <strong-token>
```

Or with an environment variable:

```bash
export MRCODE_SERVER_TOKEN=<strong-token>
mrcode-server --host 127.0.0.1 --port 7331
```

Check it:

```bash
curl -s http://127.0.0.1:7331/health
# with token:
curl -s -H 'Authorization: Bearer <strong-token>' http://127.0.0.1:7331/health
```

Expected:

```json
{"name":"mrcode-server","ok":true,"version":"0.4.0"}
```

### Optional: keep it running with systemd (user service)

`~/.config/systemd/user/mrcode-server.service`:

```ini
[Unit]
Description=MRCode remote server

[Service]
ExecStart=%h/.local/bin/mrcode-server --host 127.0.0.1 --port 7331 --token <strong-token>
Restart=on-failure
RestartSec=2

[Install]
WantedBy=default.target
```

Then:

```bash
systemctl --user daemon-reload
systemctl --user enable --now mrcode-server
systemctl --user status mrcode-server
```

## 3. Connect from MRCode

<!-- SCREENSHOT: screenshots/guides/remote-ssh-tunnel.png -->
!!! screenshot "Remote server dialog → SSH tunnel mode with host/user/port fields filled"
    Capture the Remote server dialog in SSH tunnel mode showing the filled fields and connected status.

Open the **Remote / SSH** dialog (status bar remote button, or sidebar remote button).

### Mode A — SSH Tunnel (desktop, built in)

Best for normal SSH servers. MRCode uses your local `ssh` client to forward a local port to the remote `mrcode-server`.

Fields:
- **SSH host**: server hostname/IP
- **User / SSH port / Identity file**: optional
- **Remote mrcode-server port**: usually `7331`
- **Server token**: the token `mrcode-server` was started with
- **Remote start command** (optional): e.g. `mrcode-server --host 127.0.0.1 --port 7331 --token <token>` (runs over SSH before the tunnel; the binary must be in `PATH` on the remote)

Click **Connect SSH**. After it connects, enter the remote folder path (e.g. `/home/user/project`) and click **Open Remote Folder**.

Notes:
- Key-based auth / `ssh-agent` is recommended. Interactive password prompts are not supported by the GUI tunnel.
- MRCode opens an SSH tunnel equivalent to: `ssh -N -L <local>:127.0.0.1:<remotePort> user@host`.

### Mode B — Direct URL

Use when `mrcode-server` is already reachable (local port, Docker published port, VPN, manual SSH tunnel).

1. Start/connect the server.
2. In MRCode, choose **Direct URL**.
3. Enter URL (e.g. `http://127.0.0.1:7331`) and token.
4. Click **Connect**, then **Open Remote Folder**.

Manual SSH tunnel example:

```bash
ssh -N -L 7331:127.0.0.1:7331 user@SERVER
# then connect MRCode to http://127.0.0.1:7331
```

## 4. Docker container scenario

`mrcode-server` speaks HTTP; Docker does not provide an HTTP port-forward for running containers like SSH does. Use one of these:

### Option A — Publish a port (recommended)

Run `mrcode-server` inside the container and publish the port to localhost:

```bash
docker cp ./target/release/mrcode-server <container>:/usr/local/bin/mrcode-server
docker exec -d <container> sh -lc 'mrcode-server --host 0.0.0.0 --port 7331 --token <token> > /tmp/mrcode-server.log 2>&1'
```

If the container was started with `-p 127.0.0.1:7331:7331`, connect MRCode with **Direct URL** `http://127.0.0.1:7331`.
If not, recreate the container with a published port, or use SSH to the Docker host.

### Option B — SSH to the Docker host

If you can SSH to the machine running Docker, use **SSH Tunnel** mode and point it at the host; run/start `mrcode-server` in the container or on the host as appropriate.

### Verified example (real test)

This was verified by building the release binary and running it inside a `python:3.13-slim` container:

```bash
cargo build -p mrcode-remote --release
docker run -d --name mrcode-server-test -p 17331:7331 python:3.13-slim sleep infinity
docker cp target/release/mrcode-server mrcode-server-test:/usr/local/bin/mrcode-server
docker exec mrcode-server-test chmod +x /usr/local/bin/mrcode-server
docker exec -d mrcode-server-test sh -lc 'MRCODE_SERVER_TOKEN=testtoken mrcode-server --host 0.0.0.0 --port 7331 > /tmp/mrcode-server.log 2>&1'
curl -s -H 'Authorization: Bearer testtoken' http://127.0.0.1:17331/health
```

Result:

```json
{"name":"mrcode-server","ok":true,"version":"0.4.0"}
```

RPC file read/write round-trip also succeeded (`write_file` + `read_file`).

## 5. What works remotely

<!-- SCREENSHOT: screenshots/guides/remote-ssh-workspace.png -->
!!! screenshot "Remote workspace → Explorer remote folder + terminal + Git changes"
    Capture a remote workspace with remote Explorer, running terminal, and Source Control changes visible.

When connected to a remote workspace, MRCode routes these operations to `mrcode-server`:
- File operations (read/write/create/delete/rename/copy, read directory)
- Search / replace
- Git operations
- Terminal (real PTY on the remote)
- Agent operations (requires `opencode` on the remote)

Local-only UI/app operations remain local.

## Security

- `mrcode-server` can read/write files and execute commands/PTYs as the user running it. Treat it like remote shell access.
- Default bind is `127.0.0.1`.
- Use a strong `--token` whenever the port is reachable beyond localhost.
- Prefer SSH tunnels over exposing the port directly.
- For non-localhost exposure, use firewall/VPN/TLS reverse proxy in addition to a token (the server itself is plain HTTP).

## Troubleshooting

- **`Unauthorized`**: token missing/wrong; pass `--token` on server and token in MRCode.
- **SSH connect fails**: verify `ssh user@host` works from your terminal; use key-based auth.
- **Tunnel did not become ready**: `mrcode-server` is not running on the remote port, or SSH forwarding failed. Check `/tmp/mrcode-server.log` on the remote.
- **Binary fails to run on remote**: glibc/libssl mismatch. Build on a matching OS/arch or build on the target.
- **Agent unavailable**: install `opencode` on the remote (or set `OPENCODE_BINARY`).
- **Docker**: make sure the server listens on `0.0.0.0` inside container and the port is published.
