# Getting Started with MRCode Development

This guide covers setting up the MRCode development environment and understanding the project structure.

## Prerequisites

- **Rust** 1.78+ via [rustup](https://rustup.rs/)
- **Node.js** 20+ and **npm**
- **Git**
- Tauri 2 platform dependencies:
  - **Linux (Ubuntu/Debian):**

    ```bash
    sudo apt update
    sudo apt install -y \
      libwebkit2gtk-4.1-dev \
      libjavascriptcoregtk-4.1-dev \
      libsoup-3.0-dev \
      build-essential \
      curl \
      wget \
      file \
      libssl-dev \
      libgtk-3-dev \
      libayatana-appindicator3-dev \
      librsvg2-dev \
      pkg-config
    ```

  - **macOS:** `xcode-select --install`
  - **Windows:** Microsoft Visual C++ Build Tools and WebView2

## Clone and Install

```bash
git clone https://github.com/dmware-net/mrcode.git
cd mrcode
npm install
```

Optionally download bundled Node.js binaries for the extension host:

```bash
npm run download-node:all
```

## Running the Project

### Desktop development

```bash
npm run tauri:dev
```

This starts the Next.js dev server on `http://localhost:1420`, compiles the Rust backend, and opens the Tauri window.

### Browser development

```bash
npm run dev
# http://localhost:1420
```

The browser frontend uses the same React/Monaco/xterm code. Without Tauri, `src/lib/tauri.ts` routes calls to `src/lib/browser/backend.ts`:

- `/browser/...` paths use File System Access API / OPFS / IndexedDB
- Terminal, Git, Agent, and remote workspace commands use `mrcode-server`

### Remote server development

```bash
npm run server
# or
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

### Production builds

```bash
npm run build          # Next.js static export to out/
npm run tauri:build    # Tauri desktop bundles
cargo build -p mrcode-remote --release  # mrcode-server binary
```

## Project Structure

```
mrcode/
├── src/                          # Next.js 16 + React 19 frontend
│   ├── app/                      # App Router entry (layout, page, globals.css)
│   ├── components/               # React components + CSS
│   ├── lib/
│   │   ├── tauri.ts              # Desktop/browser IPC switch
│   │   ├── browser/              # Browser FS, remote client, built-ins, events
│   │   ├── agent/                # Frontend Agent API/controller/streaming
│   │   ├── contracts/            # Command contracts and event names
│   │   └── command-dispatcher.ts # Built-in UI command handlers
│   └── stores/                   # Zustand-backed stores
│
├── src-tauri/                    # Tauri 2 desktop shell
│   ├── src/
│   │   ├── main.rs               # Entry point and command registration
│   │   ├── bootstrap.rs          # App setup and state registration
│   │   ├── commands/             # Tauri command handlers and registries
│   │   └── session/              # SessionManager and extension IPC
│   └── tauri.conf.json
│
├── crates/
│   ├── mrcode-core/              # TextBuffer, AppDirectories, core errors
│   ├── mrcode-lsp/               # LSP client/manager/pool
│   ├── mrcode-dap/               # Debug Adapter Protocol
│   ├── mrcode-extension-host/    # Extension host process, IPC, sandbox
│   ├── mrcode-terminal/          # PTY terminal manager
│   ├── mrcode-session/           # Session crate
│   ├── mrcode-agent/             # OpenCode server manager + event emitter
│   └── mrcode-remote/            # mrcode-server remote backend binary
│
├── extension-host/               # Node.js extension host runtime
├── monaco-wasm/                  # WASM tokenizer for Monaco
├── packages/                     # npm and PyPI wrapper packages
├── docs/                         # Detailed documentation
└── documentation/                # MkDocs site
```

## Key Technologies

### Frontend

- **Next.js 16** App Router with static export (`output: 'export'`)
- **React 19** and TypeScript
- **Zustand** vanilla stores exposed through `useStoreValue`/`useStoreSelector`
- **Monaco Editor** and **xterm.js**
- **CSS custom properties** for VS Code-compatible theming (no Tailwind)

### Desktop backend

- **Tauri 2** with async Tauri commands
- **NNG** JSON IPC to extension host/LSP
- **git2**, **portable-pty**, **ropey**, **tracing**, **thiserror**
- **OS keyring-backed** secret storage

### Browser backend

- **File System Access API** for local folders/files
- **OPFS** fallback and **IndexedDB** handle persistence
- **HTTP JSON RPC + SSE** client for `mrcode-server`

### Remote backend

- `crates/mrcode-remote` binary (`mrcode-server`)
- Reuses `mrcode-terminal` and `mrcode-agent`
- Implements Git via `git2` and filesystem/search RPC methods

## Making Changes

### Adding a Tauri command

1. Add the handler in `src-tauri/src/commands/`.
2. Register it in `src-tauri/src/main.rs` inside `tauri::generate_handler![...]`.
3. Add a wrapper/contract in `src/lib/contracts/commands.ts` or call `invoke` from `src/lib/tauri.ts`.
4. If browser mode also needs the command, route it in `src/lib/browser/backend.ts` and, for remote operations, add it to `crates/mrcode-remote/src/main.rs`.

```rust
#[tauri::command]
pub async fn my_command(arg: String) -> Result<String, String> {
    Ok(format!("Hello, {arg}!"))
}
```

```typescript
import { invoke } from '../lib/tauri';

const result = await invoke<string>('my_command', { arg: 'World' });
```

### Adding a frontend component

Create a React component and co-located CSS in `src/components/`:

```tsx
'use client';

export default function MyComponent({ label }: { label: string }) {
  return <div className="my-component">{label}</div>;
}
```

Subscribe to stores with `useStoreValue` or `useStoreSelector` from `src/lib/hooks.ts`, and clean up listeners/timers in `useEffect` cleanup.

### Adding a remote command

1. Implement logic in `crates/mrcode-remote/src/` (`fs_ops.rs`, `git_ops.rs`, `agent_ops.rs`, or `main.rs`).
2. Add a match arm in `dispatch` in `crates/mrcode-remote/src/main.rs`.
3. Route it from `src/lib/browser/backend.ts`.
4. If it produces events, emit them through `EventBus` using the same event name the frontend `listen()` expects.

## Testing

```bash
# Frontend
npx tsc --noEmit
npm test
npm run lint
npm run build

# Rust
cd src-tauri && cargo check
cargo test -p mrcode
cargo test -p mrcode-agent
cargo test -p mrcode-terminal
cargo check -p mrcode-remote
```

Manual remote smoke test:

```bash
npm run server &
curl http://127.0.0.1:7331/health
curl -X POST http://127.0.0.1:7331/rpc \
  -H 'Content-Type: application/json' \
  -d '{"command":"server_info","args":{}}'
```

## Debugging

### Frontend

- Browser/WebView DevTools console; run `npm run dev` and inspect `http://localhost:1420`
- Check the **Remote Server** connection state and browser console for CORS/SSE errors

### Backend

- Use `RUST_LOG=debug npm run tauri:dev` or `RUST_LOG=debug npm run server`
- Use `tracing` logs in Rust code
- For browser mode, verify network requests to `/rpc`, `/events`, and `/health` in DevTools

## Common Tasks

### Open a file through the backend abstraction

```typescript
import { invoke } from '../lib/tauri';

async function openFile(path: string) {
  const content = await invoke<string>('read_file', { path });
  const language = await invoke<string>('get_file_language', { path });
  return { content, language };
}
```

### Listen for events in desktop or browser mode

```typescript
import { listen } from '../lib/tauri';

const unlisten = await listen('terminal-data:terminal-1', (event: any) => {
  console.log(event.payload.data);
});
```

In browser mode, `listen` receives local events and events forwarded from `mrcode-server` SSE.

## Next Steps

- [Features](../getting-started/features.md)
- [Architecture Overview](../architecture/overview.md)
- [Browser and Remote Backend](../architecture/remote-development.md)
- [Library Guide](../library-guide.md)
- [Documentation Index](../README.md)

## Troubleshooting

### Monaco editor not loading

- Check DevTools console for asset/MIME errors
- Clear `.next/` and `out/`, reinstall dependencies, and rebuild

### Tauri commands not working

- Confirm the command is registered in `src-tauri/src/main.rs`
- Check argument names match camelCase/serde expectations
- Check Rust compilation errors and Tauri capability permissions in `src-tauri/tauri.conf.json`

### Build failures

- `rm -rf node_modules .next out && npm install`
- `cd src-tauri && cargo clean && cargo check`
- Ensure platform dependencies match version requirements (WebKitGTK 4.1 on Linux)

## Resources

- [Tauri 2 Documentation](https://tauri.app/guides/)
- [Next.js Documentation](https://nextjs.org/docs)
- [Monaco Editor API](https://microsoft.github.io/monaco-editor/api/index.html)
- [MRCode Architecture](../architecture/overview.md)
