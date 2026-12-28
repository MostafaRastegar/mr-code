---
title: Remote Server
description: Run mrcode-server and connect from MRCode desktop or the browser for remote terminals, Git, workspaces, search, and Agent sessions.
---

# Remote Server

`mrcode-server` is the remote backend for MRCode. It exposes HTTP RPC and Server-Sent Events so a desktop or browser MRCode client can work on a machine or container over the network.

---

## Start the server

From the repository root:

```bash
# build and run on loopback
npm run server
# equivalent to:
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331

# require a bearer token
cargo run -p mrcode-remote -- --host 0.0.0.0 --port 7331 --token YOUR_TOKEN

# or via environment
MRCODE_SERVER_TOKEN=YOUR_TOKEN npm run server -- --host 127.0.0.1 --port 7331
```

For a release binary:

```bash
cargo build -p mrcode-remote --release
./target/release/mrcode-server --host 127.0.0.1 --port 7331
```

| Option | Default | Description |
|---|---|---|
| `--host <host>` | `127.0.0.1` | Interface to bind |
| `--port <port>` | `7331` | TCP port |
| `--token <token>` | unset | Require bearer token for `/rpc` and `/events` |
| `--help`, `-h` | — | Show usage |

---

## Endpoints

| Endpoint | Purpose |
|---|---|
| `POST /rpc` | JSON command request/response (terminals, Git, Agent, filesystem, search) |
| `GET /events` | Server-Sent Events stream (terminal output, Agent events, status updates) |
| `GET /health` | Health check |

---

## Connect from MRCode

### Desktop app

Open the **Remote server** dialog from the Explorer plug icon or the status bar, then either:

- **Direct URL** — enter the server URL and optional token.
- **SSH tunnel** — enter the SSH host, user, port, identity file, remote server port, optional server token, and optional start command. The desktop app creates the tunnel and connects through it.

Then open the **Server folder path** on the server.

### Browser

Use the same dialog from the Explorer plug icon or the status bar **Offline** indicator. The browser connects directly over HTTP/SSE, so the server must be reachable from the browser (use an SSH tunnel or TLS reverse proxy if needed).

<!-- SCREENSHOT: screenshots/remote/remote-dialog-desktop.png -->
!!! screenshot "Explorer → plug icon (or status bar Remote/SSH) → Remote server dialog in desktop app"
    Capture the dialog with the Direct URL and SSH tunnel modes visible (SSH fields: host, user, port, identity file, remote port, token, start command) and the Remote Workspace section.

<!-- SCREENSHOT: screenshots/remote/remote-connected.png -->
!!! screenshot "Status bar connected to a remote server and Explorer showing a remote folder"
    Capture the status bar remote indicator showing the connected server URL/workspace and the Explorer with the remote workspace root.

<!-- SCREENSHOT: screenshots/remote/terminal-remote.png -->
!!! screenshot "Remote workspace → Terminal panel with a running remote PTY terminal"
    Capture an integrated terminal running a command on the remote host, with the remote indicator in the status bar.

---

## Security

The server exposes filesystem and PTY access on the machine where it runs. For untrusted networks:

- Bind to `127.0.0.1` unless you intentionally need remote access.
- Use `--token` or `MRCODE_SERVER_TOKEN` whenever the server is reachable beyond localhost.
- Prefer an SSH tunnel or TLS reverse proxy.

See [Remote SSH / Remote Server guide](../guides/remote-ssh.md) and [Remote Development](../architecture/remote-development.md) for details and protocol documentation.

---

## Next steps

- [Remote SSH guide](../guides/remote-ssh.md)
- [Browser mode](browser-mode.md)
- [Remote development architecture](../architecture/remote-development.md)
