mod agent_ops;
mod fs_ops;
mod git_ops;

use mrcode_agent::{AgentManager, EventEmitter};
use mrcode_terminal::{TerminalEventSender, TerminalManager};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::io::{Read, Write};
use std::net::{TcpListener, TcpStream};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Clone, Default)]
struct EventBus {
    subscribers: Arc<Mutex<Vec<Sender<Value>>>>,
}

impl EventBus {
    fn subscribe(&self) -> Receiver<Value> {
        let (tx, rx) = mpsc::channel();
        let mut subscribers = self.subscribers.lock().unwrap_or_else(|e| e.into_inner());
        subscribers.push(tx);
        rx
    }

    fn emit_value(&self, event: &str, payload: Value) {
        let message = json!({ "event": event, "payload": payload });
        let mut subscribers = self.subscribers.lock().unwrap_or_else(|e| e.into_inner());
        subscribers.retain(|sender| sender.send(message.clone()).is_ok());
    }

    fn emit(&self, event: &str, payload: impl serde::Serialize) {
        if let Ok(value) = serde_json::to_value(payload) {
            self.emit_value(event, value);
        }
    }
}

struct RemoteTerminalSender {
    bus: EventBus,
}

impl TerminalEventSender for RemoteTerminalSender {
    fn send_output(&self, terminal_id: &str, data: &str) {
        self.bus.emit(
            &format!("terminal-data:{}", terminal_id),
            json!({ "id": terminal_id, "data": data }),
        );
    }

    fn send_close(&self, terminal_id: &str) {
        self.bus.emit(
            &format!("terminal-closed:{}", terminal_id),
            json!({ "id": terminal_id }),
        );
    }
}

#[derive(Clone)]
struct ServerState {
    bus: EventBus,
    terminals: Arc<Mutex<TerminalManager>>,
    agent: AgentManager,
    runtime: tokio::runtime::Handle,
    token: Option<String>,
}

fn arg<'a>(args: &'a Value, key: &str) -> Option<&'a Value> {
    args.get(key)
}

fn arg_str(args: &Value, key: &str) -> Result<String, String> {
    arg(args, key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("Missing argument: {key}"))
}

fn opt_str(args: &Value, key: &str) -> Option<String> {
    arg(args, key).and_then(Value::as_str).filter(|v| !v.is_empty()).map(ToString::to_string)
}

fn dispatch_terminal(state: &ServerState, command: &str, args: &Value) -> Result<Value, String> {
    let manager = state.terminals.lock().map_err(|e| e.to_string())?;
    match command {
        "create_terminal" => {
            let id = manager.create_terminal(
                opt_str(args, "name"),
                opt_str(args, "shell"),
                opt_str(args, "cwd"),
            )?;
            Ok(Value::String(id))
        }
        "create_terminal_with_options" => {
            let options: mrcode_terminal::TerminalOptions =
                serde_json::from_value(arg(args, "options").cloned().unwrap_or(Value::Null))
                    .map_err(|e| e.to_string())?;
            Ok(Value::String(manager.create_terminal_with_options(options)?))
        }
        "terminal_ready" => {
            manager.start_reading(&arg_str(args, "terminalId")?)?;
            Ok(Value::Null)
        }
        "write_to_terminal" => {
            manager.write_to_terminal(&arg_str(args, "terminalId")?, &arg_str(args, "data")?)?;
            Ok(Value::Null)
        }
        "resize_terminal" => {
            let cols = arg(args, "cols").and_then(Value::as_u64).unwrap_or(80) as u16;
            let rows = arg(args, "rows").and_then(Value::as_u64).unwrap_or(24) as u16;
            manager.resize_terminal(&arg_str(args, "terminalId")?, cols, rows)?;
            Ok(Value::Null)
        }
        "close_terminal" => {
            manager.close_terminal(&arg_str(args, "terminalId")?)?;
            Ok(Value::Null)
        }
        "list_terminals" => Ok(serde_json::to_value(manager.list_terminals()).map_err(|e| e.to_string())?),
        "register_terminal_profile" => {
            let profile: mrcode_terminal::TerminalProfile =
                serde_json::from_value(arg(args, "profile").cloned().unwrap_or(Value::Null))
                    .map_err(|e| e.to_string())?;
            Ok(Value::String(manager.register_profile(profile)?))
        }
        "unregister_terminal_profile" => {
            manager.unregister_profile(&arg_str(args, "profileId")?)?;
            Ok(Value::Null)
        }
        "get_terminal_profile" => {
            let profile = manager.get_profile(&arg_str(args, "profileId")?)?;
            Ok(serde_json::to_value(profile).map_err(|e| e.to_string())?)
        }
        "list_terminal_profiles" => Ok(serde_json::to_value(manager.list_profiles()).map_err(|e| e.to_string())?),
        _ => Err(format!("Unknown terminal command: {command}")),
    }
}

fn dispatch(state: &ServerState, command: &str, args: &Value) -> Result<Value, String> {
    match command {
        "server_info" => {
            let cwd = std::env::current_dir().map(|p| p.to_string_lossy().to_string()).unwrap_or_default();
            let home = std::env::var("HOME").unwrap_or_default();
            Ok(json!({
                "version": env!("CARGO_PKG_VERSION"),
                "cwd": cwd,
                "home": home,
                "platform": std::env::consts::OS,
            }))
        }
        "get_platform" => Ok(Value::String(std::env::consts::OS.to_string())),
        "get_app_version" => Ok(Value::String(env!("CARGO_PKG_VERSION").to_string())),
        "get_resource_metrics" => Ok(json!({
            "timestamp": SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0),
            "main_process": { "cpu_percent": 0.0, "memory_mb": 0.0, "pid": std::process::id() },
            "extension_host": null,
            "system": { "total_cpu_percent": 0.0, "total_memory_mb": 0.0, "used_memory_mb": 0.0, "cpu_count": 1 },
        })),
        cmd if cmd.starts_with("git_") => git_ops::dispatch(cmd, args),
        cmd if cmd.starts_with("agent_") => {
            let agent = state.agent.clone();
            let args = args.clone();
            let command = cmd.to_string();
            let handle = state
                .runtime
                .spawn(async move { agent_ops::dispatch(agent, &command, &args).await });
            state.runtime.block_on(handle).map_err(|e| e.to_string())?
        }
        "create_terminal"
        | "create_terminal_with_options"
        | "terminal_ready"
        | "write_to_terminal"
        | "resize_terminal"
        | "close_terminal"
        | "list_terminals"
        | "register_terminal_profile"
        | "unregister_terminal_profile"
        | "get_terminal_profile"
        | "list_terminal_profiles" => dispatch_terminal(state, command, args),
        _ => match command {
            "read_file" => fs_ops::read_file(args),
            "read_file_data_url" => fs_ops::read_file_data_url(args),
            "write_file" => fs_ops::write_file(args),
            "read_directory" => fs_ops::read_directory(args),
            "read_directory_tree" => fs_ops::read_directory_tree(args),
            "list_directory" => fs_ops::list_directory(args),
            "get_file_language" => fs_ops::get_file_language(args),
            "create_file" => fs_ops::create_file(args),
            "create_folder" => fs_ops::create_folder(args),
            "delete_file" => fs_ops::delete_file(args),
            "delete_folder" => fs_ops::delete_folder(args),
            "rename_path" => fs_ops::rename_path(args),
            "copy_path" => fs_ops::copy_path(args),
            "move_path" => fs_ops::move_path(args),
            "search_files" => fs_ops::search_files(args),
            "search_in_files" => fs_ops::search_in_files(args),
            "replace_in_files" => fs_ops::replace_in_files(args),
            "workspace_find_files" => fs_ops::workspace_find_files(args),
            "workspace_find_text" => fs_ops::workspace_find_text(args),
            _ => Err(format!("Unknown remote command: {command}")),
        },
    }
}

fn percent_decode(input: &str) -> String {
    let bytes = input.as_bytes();
    let mut out = Vec::with_capacity(bytes.len());
    let mut i = 0;
    while i < bytes.len() {
        if bytes[i] == b'%' && i + 2 < bytes.len() {
            let hex = &input[i + 1..i + 3];
            if let Ok(value) = u8::from_str_radix(hex, 16) {
                out.push(value);
                i += 3;
                continue;
            }
        }
        if bytes[i] == b'+' {
            out.push(b' ');
        } else {
            out.push(bytes[i]);
        }
        i += 1;
    }
    String::from_utf8_lossy(&out).to_string()
}

fn query_params(path: &str) -> HashMap<String, String> {
    let mut params = HashMap::new();
    if let Some(index) = path.find('?') {
        for pair in path[index + 1..].split('&') {
            if let Some((key, value)) = pair.split_once('=') {
                params.insert(percent_decode(key), percent_decode(value));
            }
        }
    }
    params
}

fn path_without_query(path: &str) -> &str {
    path.split('?').next().unwrap_or(path)
}

struct HttpRequest {
    method: String,
    path: String,
    headers: HashMap<String, String>,
    body: Vec<u8>,
}

fn read_http_request(stream: &mut TcpStream) -> Result<HttpRequest, String> {
    let mut buffer = Vec::new();
    let mut chunk = [0u8; 4096];
    let header_end;
    loop {
        let read = stream.read(&mut chunk).map_err(|e| e.to_string())?;
        if read == 0 {
            return Err("Connection closed".to_string());
        }
        buffer.extend_from_slice(&chunk[..read]);
        if let Some(position) = buffer.windows(4).position(|w| w == b"\r\n\r\n") {
            header_end = position + 4;
            break;
        }
        if buffer.len() > 1024 * 1024 {
            return Err("Request headers too large".to_string());
        }
    }
    let head = String::from_utf8_lossy(&buffer[..header_end - 4]).to_string();
    let mut lines = head.split("\r\n");
    let request_line = lines.next().ok_or_else(|| "Invalid request".to_string())?;
    let mut parts = request_line.split_whitespace();
    let method = parts.next().unwrap_or("").to_string();
    let path = parts.next().unwrap_or("/").to_string();
    let mut headers = HashMap::new();
    for line in lines {
        if let Some((key, value)) = line.split_once(':') {
            headers.insert(key.trim().to_lowercase(), value.trim().to_string());
        }
    }
    let content_length = headers
        .get("content-length")
        .and_then(|value| value.parse::<usize>().ok())
        .unwrap_or(0);
    let mut body = buffer[header_end..].to_vec();
    while body.len() < content_length {
        let read = stream.read(&mut chunk).map_err(|e| e.to_string())?;
        if read == 0 {
            break;
        }
        body.extend_from_slice(&chunk[..read]);
    }
    body.truncate(content_length);
    Ok(HttpRequest { method, path, headers, body })
}

fn write_json(stream: &mut TcpStream, status: u16, body: &Value) {
    let payload = serde_json::to_string(body).unwrap_or_else(|_| "{\"ok\":false,\"error\":\"serialize\"}".to_string());
    let status_text = match status {
        200 => "OK",
        204 => "No Content",
        400 => "Bad Request",
        401 => "Unauthorized",
        404 => "Not Found",
        405 => "Method Not Allowed",
        _ => "OK",
    };
    let response = format!(
        "HTTP/1.1 {status} {status_text}\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: {}\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type, Authorization\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nConnection: close\r\n\r\n{}",
        payload.len(),
        payload
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn write_empty(stream: &mut TcpStream, status: u16) {
    let response = format!(
        "HTTP/1.1 {status} No Content\r\nAccess-Control-Allow-Origin: *\r\nAccess-Control-Allow-Headers: Content-Type, Authorization\r\nAccess-Control-Allow-Methods: GET, POST, OPTIONS\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
    );
    let _ = stream.write_all(response.as_bytes());
    let _ = stream.flush();
}

fn is_authorized(state: &ServerState, request: &HttpRequest) -> bool {
    let Some(token) = state.token.as_deref() else {
        return true;
    };
    if let Some(header) = request.headers.get("authorization") {
        if header == &format!("Bearer {token}") || header == token {
            return true;
        }
    }
    if let Some(query) = query_params(&request.path).get("token") {
        return query == token;
    }
    false
}

fn handle_sse(state: &ServerState, mut stream: TcpStream) {
    let headers = "HTTP/1.1 200 OK\r\nContent-Type: text/event-stream\r\nCache-Control: no-cache\r\nAccess-Control-Allow-Origin: *\r\nConnection: keep-alive\r\n\r\n";
    if stream.write_all(headers.as_bytes()).is_err() {
        return;
    }
    let _ = stream.write_all(b": connected\n\n");
    let _ = stream.flush();
    let receiver = state.bus.subscribe();
    loop {
        match receiver.recv_timeout(Duration::from_secs(15)) {
            Ok(value) => {
                if value.is_null() {
                    continue;
                }
                let frame = format!("data: {}\n\n", value);
                if stream.write_all(frame.as_bytes()).is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Timeout) => {
                if stream.write_all(b": ping\n\n").is_err() || stream.flush().is_err() {
                    break;
                }
            }
            Err(mpsc::RecvTimeoutError::Disconnected) => break,
        }
    }
}

fn handle_connection(state: &ServerState, mut stream: TcpStream) {
    let _ = stream.set_read_timeout(Some(Duration::from_secs(30)));
    let _ = stream.set_write_timeout(Some(Duration::from_secs(30)));
    let request = match read_http_request(&mut stream) {
        Ok(request) => request,
        Err(_) => return,
    };
    if request.method == "OPTIONS" {
        write_empty(&mut stream, 204);
        return;
    }
    let path = path_without_query(&request.path);
    if !is_authorized(state, &request) {
        write_json(&mut stream, 401, &json!({ "ok": false, "error": "Unauthorized: invalid or missing token" }));
        return;
    }
    if request.method == "GET" && path == "/health" {
        write_json(&mut stream, 200, &json!({
            "ok": true,
            "name": "mrcode-server",
            "version": env!("CARGO_PKG_VERSION"),
        }));
        return;
    }
    if request.method == "GET" && path == "/events" {
        handle_sse(state, stream);
        return;
    }
    if request.method == "POST" && path == "/rpc" {
        let payload: Value = match serde_json::from_slice(&request.body) {
            Ok(value) => value,
            Err(error) => {
                write_json(&mut stream, 400, &json!({ "ok": false, "error": format!("Invalid JSON: {error}") }));
                return;
            }
        };
        let command = payload.get("command").and_then(Value::as_str).unwrap_or("").to_string();
        let args = payload.get("args").cloned().unwrap_or_else(|| json!({}));
        let result = dispatch(state, &command, &args);
        match result {
            Ok(value) => write_json(&mut stream, 200, &json!({ "ok": true, "result": value })),
            Err(error) => write_json(&mut stream, 200, &json!({ "ok": false, "error": error })),
        }
        return;
    }
    write_json(&mut stream, 404, &json!({ "ok": false, "error": "Not found" }));
}

fn main() {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::from_default_env()).init();

    let mut host = "127.0.0.1".to_string();
    let mut port: u16 = 7331;
    let mut token = std::env::var("MRCODE_SERVER_TOKEN").ok().filter(|v| !v.is_empty());
    let mut args_iter = std::env::args().skip(1);
    while let Some(arg) = args_iter.next() {
        match arg.as_str() {
            "--host" => host = args_iter.next().unwrap_or(host),
            "--port" => {
                if let Some(value) = args_iter.next() {
                    port = value.parse().unwrap_or(port);
                }
            }
            "--token" => token = args_iter.next().filter(|v| !v.is_empty()),
            "--help" | "-h" => {
                println!("Usage: mrcode-server [--host 127.0.0.1] [--port 7331] [--token TOKEN]");
                return;
            }
            _ => {}
        }
    }

    let runtime = tokio::runtime::Builder::new_multi_thread()
        .enable_all()
        .build()
        .expect("failed to create tokio runtime");

    let bus = EventBus::default();
    let terminal_sender = RemoteTerminalSender { bus: bus.clone() };
    let terminal_manager = TerminalManager::new(Box::new(terminal_sender));
    let agent_bus = bus.clone();
    let agent_manager = AgentManager::new(EventEmitter::new(move |event, payload| {
        agent_bus.emit_value(event, payload);
    }));

    let state = ServerState {
        bus,
        terminals: Arc::new(Mutex::new(terminal_manager)),
        agent: agent_manager,
        runtime: runtime.handle().clone(),
        token,
    };

    let address = format!("{host}:{port}");
    let listener = TcpListener::bind(&address).unwrap_or_else(|error| {
        eprintln!("Failed to bind {address}: {error}");
        std::process::exit(1);
    });
    println!("MRCode remote server listening on http://{address}");
    println!("RPC endpoint: POST http://{address}/rpc");
    println!("Events stream: GET http://{address}/events");

    for incoming in listener.incoming() {
        match incoming {
            Ok(stream) => {
                let state = state.clone();
                std::thread::spawn(move || handle_connection(&state, stream));
            }
            Err(error) => tracing::warn!("Connection failed: {error}"),
        }
    }
}
