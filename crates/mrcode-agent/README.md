# mrcode-agent

OpenCode agent server manager for [MRCode](https://github.com/dmware-net/mrcode).

This crate manages the `opencode` process lifecycle (detect, start, health monitor, stop), proxies its HTTP API, consumes its SSE event stream, and forwards Agent events through a framework-agnostic `EventEmitter` callback.

## Features

- OpenCode binary discovery and version validation (major version 2, minimum 2.6.0)
- `opencode serve` process lifecycle with health monitoring and bounded automatic restarts
- HTTP API client for sessions, messages, prompts, commands, permissions, models, providers, agents, skills, MCP, plugins, integrations, credentials, shells, inbox, and forms
- SSE event ingestion for `agent://event`, `agent://status`, `agent://log`, `agent://permission`, `agent://permission-resolved`, and `agent://resync`
- Framework-independent `EventEmitter` allowing Tauri events, browser SSE, logs, or custom transports
- Graceful stop/shutdown behavior

## Usage

```rust
use mrcode_agent::{AgentManager, EventEmitter};
use serde_json::Value;

#[tokio::main]
async fn main() -> Result<(), String> {
    let manager = AgentManager::new(EventEmitter::new(|event, payload: Value| {
        println!("{event}: {payload}");
    }));

    let detection = manager.detect(None).await;
    println!("available={} version={:?}", detection.available, detection.version);

    let status = manager.start_server(Some(".".to_string()), None).await?;
    println!("state={} port={:?}", status.state, status.port);

    let sessions = manager
        .list_sessions(Some(".".to_string()), None, None, None, Some(20), None, None)
        .await?;
    println!("{}", serde_json::to_string_pretty(&sessions).unwrap());

    manager.stop_server().await?;
    Ok(())
}
```

Use in a Tauri application:

```rust
use mrcode_agent::{AgentManager, EventEmitter};

let app_handle = app.handle().clone();
let manager = AgentManager::new(EventEmitter::new(move |event, payload| {
    use tauri::Emitter;
    let _ = app_handle.emit(event, payload);
}));
app.manage(manager);
```

## Requirements

- `opencode` binary on `PATH` or set `OPENCODE_BINARY`
- Workspace path must be a valid directory for the agent working directory

## Used by

- MRCode desktop app (`src-tauri`)
- `mrcode-server` remote backend (`crates/mrcode-remote`)

## License

MIT
