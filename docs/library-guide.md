# Building with MRCode Libraries

MRCode is composed from reusable Rust crates. You can use them independently of the desktop application.

## Minimal Text Editor

A single-file editor with LSP support in under 50 lines of Rust:

```rust
use mrcode_core::TextBuffer;
use mrcode_lsp::{LspServerPool, LspServerStrategy};
use url::Url;

#[tokio::main]
async fn main() -> Result<(), Box<dyn std::error::Error>> {
    let source = std::fs::read_to_string("src/main.rs")?;
    let buffer = TextBuffer::new(&source);

    let pool = LspServerPool::new(LspServerStrategy::OnePerLanguage);
    pool.register_server(
        "rust".to_string(),
        "rust-analyzer".to_string(),
        vec!["--stdio".to_string()],
    )
    .await;

    let client = pool.get_server("rust", None).await?;
    let hover = client.hover(Url::parse("file:///src/main.rs")?, 10, 5).await?;
    println!("{:?}", hover);

    println!("{}", buffer.get_text());
    Ok(())
}
```

## Embedding the Terminal

Use `mrcode-terminal` in your own Tauri app, CLI tool, or network server:

```rust
use mrcode_terminal::{TerminalEventSender, TerminalManager};

struct Logger;

impl TerminalEventSender for Logger {
    fn send_output(&self, id: &str, data: &str) {
        println!("[{id}] {data}");
    }

    fn send_close(&self, id: &str) {
        println!("[{id}] closed");
    }
}

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let manager = TerminalManager::new(Box::new(Logger));
    let id = manager.create_terminal(None, None, None)?;
    manager.start_reading(&id)?;
    manager.write_to_terminal(&id, "cargo test\n")?;
    Ok(())
}
```

For Tauri integration, enable the `tauri` feature and use `TauriEventSender`:

```toml
[dependencies]
mrcode-terminal = { version = "0.3", features = ["tauri"] }
tauri = { version = "2" }
```

```rust
use mrcode_terminal::{TauriEventSender, TerminalManager};
use tauri::AppHandle;

fn setup_terminal(app: AppHandle) {
    let sender = TauriEventSender::new(app);
    let manager = TerminalManager::new(Box::new(sender));
    let _ = manager;
}
```

The same crate powers terminal sessions inside the `mrcode-server` remote backend.

## Using the OpenCode Agent Manager

`mrcode-agent` manages the OpenCode server process and forwards its events through an `EventEmitter` callback. This keeps the agent logic independent from Tauri.

```rust
use mrcode_agent::{AgentManager, EventEmitter};
use serde_json::json;

#[tokio::main]
async fn main() -> Result<(), String> {
    let manager = AgentManager::new(EventEmitter::new(|event, payload| {
        println!("{event}: {payload}");
    }));

    let detection = manager.detect(None).await;
    if !detection.available {
        return Err(detection.error.unwrap_or_else(|| "OpenCode not found".to_string()));
    }

    let status = manager.start_server(Some(".".to_string()), None).await?;
    println!("Agent ready on port {:?}", status.port);

    let sessions = manager.list_sessions(
        Some(".".to_string()),
        None,
        None,
        None,
        Some(20),
        None,
        None,
    ).await?;
    println!("{}", serde_json::to_string_pretty(&sessions).unwrap());

    manager.stop_server().await?;
    Ok(())
}
```

Requirements:

- `opencode` binary available on `PATH`, or set `OPENCODE_BINARY`
- OpenCode protocol major version 2 and minimum version 2.6.0

The desktop app adapts `EventEmitter` to Tauri events, while `mrcode-server` adapts it to Server-Sent Events.

## Remote Backend Server

`crates/mrcode-remote` builds the `mrcode-server` binary used by browser clients. It composes `mrcode-terminal`, `mrcode-agent`, `git2`, filesystem operations, and search behind HTTP RPC and SSE.

```bash
cargo run -p mrcode-remote -- --host 127.0.0.1 --port 7331
```

```json
POST /rpc
{
  "command": "read_file",
  "args": { "path": "/path/to/file" }
}
```

See [Browser and Remote Backend](architecture/remote-development.md) for the protocol and command list.

## Headless Session for CI

Run extension scanning and workspace analysis without a UI:

```rust
use mrcode_session::ConfigurationStore;
use std::path::PathBuf;

fn main() -> Result<(), Box<dyn std::error::Error>> {
    let config = ConfigurationStore::new(PathBuf::from("/repo/.mrcode/settings.json"))?;
    let settings = config.snapshot(None);
    println!("Settings: {:?}", settings);
    Ok(())
}
```

## Custom Extension Host

If you want to replace the Node.js extension host with your own runtime:

1. Implement the IPC protocol (length-prefixed JSON over Unix sockets or your chosen transport).
2. Use `mrcode_extension_host::IpcManager` to handle connections.
3. Set up `PathValidator` and `ExtensionPermissions` for security.
4. Bridge events to your UI or session layer.

See the [mrcode-extension-host README](../crates/mrcode-extension-host/README.md) for details.

## Further Reading

- [mrcode-core README](../crates/mrcode-core/README.md)
- [mrcode-lsp README](../crates/mrcode-lsp/README.md)
- [mrcode-dap README](../crates/mrcode-dap/README.md)
- [mrcode-extension-host README](../crates/mrcode-extension-host/README.md)
- [mrcode-terminal README](../crates/mrcode-terminal/README.md)
- [mrcode-session README](../crates/mrcode-session/README.md)
- [mrcode-agent README](../crates/mrcode-agent/README.md)
- [mrcode-remote README](../crates/mrcode-remote/README.md)
- [Architecture Overview](architecture/overview.md)
