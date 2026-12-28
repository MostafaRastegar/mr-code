---
title: IPC Protocol
description: Communication layers between the MRCode frontend, desktop backend, extension host, and remote server.
---

# IPC Protocol

MRCode uses three communication paths depending on runtime mode and target process.

## 1. Frontend ↔ desktop backend (Tauri IPC)

In desktop mode, `src/lib/tauri.ts` delegates to Tauri 2 `invoke()` and `listen()`:

- Commands are JSON arguments routed to Rust `#[tauri::command]` handlers registered in `src-tauri/src/main.rs`.
- Events are emitted by Rust with `app.emit(name, payload)` and received by the frontend via `listen(name, handler)`.
- Window/dialog operations use Tauri plugins/window APIs.

```typescript
import { invoke, listen } from '../lib/tauri';

const content = await invoke<string>('read_file', { path: '/path/file.ts' });
const unlisten = await listen('terminal-data:terminal-1', (event) => {
  console.log(event.payload.data);
});
```

## 2. Backend ↔ extension host (NNG + JSON)

The extension host is a separate Node.js process. Communication uses two NNG sockets with JSON-encoded messages:

- **REP socket** in the extension host on `MRCODE_IPC_URL` — host sends requests, extension host replies.
- **REQ socket** from the extension host to `MRCODE_INCOMING_IPC_URL` — extension host sends requests (UI prompts, workspace operations, etc.) to the host.

Environment variables:

| Variable | Description |
|---|---|
| `MRCODE_IPC_URL` | URL where extension host listens (default: `ipc:///tmp/mrcode-extension-host.ipc` or Windows named pipe) |
| `MRCODE_INCOMING_IPC_URL` | URL where extension host connects to the host |
| `MRCODE_RESOURCE_PATH` | Resource directory used to locate bundled Node/extension host files |

Message envelope:

```typescript
interface IPCMessage {
  id: string;
  type: string;
  payload: any;
}
```

Example message types: `extension-host-ready`, `activate-extension`, `deactivate-extension`, `list-extensions`, `reload-extensions`, `uninstall-extension`, `signal-startup-finished`, `trigger-on-language`, `executeCommand`, `showMessage`, `workspace.findFiles`, `languages.registerHoverProvider`, and other VS Code API bridge calls.

The Node.js side runs blocking NNG receive/send in a worker thread (`extension-host/src/nng-ipc.ts`) so the event loop is never blocked. The Rust side uses `tokio::task::spawn_blocking` for NNG operations.

See the [Extension Host Protocol](https://github.com/dmware-net/mrcode/blob/main/extension-host/PROTOCOL.md) for the full message list.

## 3. Extension host IPC (Rust side)

Requests from the extension host are dispatched through `src-tauri/src/session/ipc.rs`. All filesystem operations validate paths through `PathValidator` before reading/writing, and filesystem I/O runs via `tokio::task::spawn_blocking`.

## 4. Browser backend (local + remote)

In browser mode, `src/lib/tauri.ts` routes to `src/lib/browser/backend.ts`:

- **Local filesystem commands** with `/browser/...` paths use the File System Access API, OPFS fallback, and IndexedDB handle storage.
- **Remote commands** use `mrcode-server`:
  - `POST /rpc` with `{ "command": "...", "args": {...} }` → `{ "ok": true, "result": ... }` or `{ "ok": false, "error": "..." }`
  - `GET /events` with Server-Sent Events frames `data: {"event":"...","payload":...}\n\n`
  - `GET /health` health check
  - Optional auth: `Authorization: Bearer <token>` or `?token=<token>` on `/events`
- Local browser `listen()` registrations receive both local events (for example `file-changed` and synthetic session events) and events from the remote SSE stream.

See [Browser Mode and Remote Backend](../architecture/remote-development.md) for the RPC command groups, event names, and security model.

## Serialization notes

All MRCode IPC paths use `serde_json` JSON messages for portability and debuggability. Older documentation mentioned `rkyv` zero-copy serialization as a future optimization; it is not implemented.
