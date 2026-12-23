use serde::{Deserialize, Serialize};
use std::sync::Arc;
use serde_json::{json, Value};
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::time::Duration;
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::Mutex;
use tracing::{debug, error, info, warn};
use uuid::Uuid;

const APP_SERVER_USER: &str = "opencode";
const START_TIMEOUT: Duration = Duration::from_secs(12);
const HEALTH_INTERVAL: Duration = Duration::from_secs(1);
const HEALTHY_RESET_AFTER: Duration = Duration::from_secs(30);
const MAX_AUTO_RESTARTS: u32 = 3;
const SSE_MAX_BACKOFF: Duration = Duration::from_secs(30);
const SSE_MAX_BUFFER_BYTES: usize = 4 * 1024 * 1024;
const SUPPORTED_MAJOR_VERSION: u64 = 2;
const MIN_OPENCODE_VERSION: (u64, u64, u64) = (2, 6, 0);


#[derive(Clone)]
pub struct EventEmitter {
    inner: Arc<dyn Fn(&str, Value) + Send + Sync>,
}

impl EventEmitter {
    pub fn new<F>(f: F) -> Self
    where
        F: Fn(&str, Value) + Send + Sync + 'static,
    {
        Self { inner: Arc::new(f) }
    }

    pub fn emit(&self, event: &str, payload: impl Serialize) {
        if let Ok(value) = serde_json::to_value(payload) {
            (self.inner)(event, value);
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentStatus {
    pub state: String,
    pub binary: Option<String>,
    pub version: Option<String>,
    pub workspace: Option<String>,
    pub port: Option<u16>,
    pub error: Option<String>,
}

fn error_status(
    workspace: Option<String>, binary: Option<String>, version: Option<String>, error: String,
) -> AgentStatus {
    AgentStatus {
        state: "error".to_string(),
        binary,
        version,
        workspace,
        port: None,
        error: Some(error),
    }
}

impl Default for AgentStatus {
    fn default() -> Self {
        Self {
            state: "stopped".to_string(),
            binary: None,
            version: None,
            workspace: None,
            port: None,
            error: None,
        }
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct AgentDetection {
    pub available: bool,
    pub binary: Option<String>,
    pub version: Option<String>,
    pub error: Option<String>,
}

#[derive(Clone, Debug, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AgentPermission {
    pub id: String,
    pub session_id: String,
    pub action: String,
    pub resources: Vec<String>,
    pub message: Option<String>,
    pub metadata: Option<Value>,
    pub save: Option<Vec<String>>,
}

impl AgentPermission {
    fn from_value(value: &Value) -> Option<Self> {
        let id = value.get("id")?.as_str()?.to_string();
        let session_id = value
            .get("sessionID")
            .or_else(|| value.get("sessionId"))
            .or_else(|| value.get("session_id"))?
            .as_str()?
            .to_string();
        let action = value
            .get("action")
            .and_then(Value::as_str)
            .unwrap_or("permission")
            .to_string();
        let resources = value
            .get("resources")
            .and_then(Value::as_array)
            .map(|items| {
                items
                    .iter()
                    .filter_map(Value::as_str)
                    .map(ToString::to_string)
                    .collect()
            })
            .unwrap_or_default();
        let message = value
            .get("message")
            .and_then(Value::as_str)
            .map(ToString::to_string);
        let metadata = value.get("metadata").cloned();
        let save = value.get("save").and_then(Value::as_array).map(|items| {
            items
                .iter()
                .filter_map(Value::as_str)
                .map(ToString::to_string)
                .collect()
        });

        Some(Self {
            id,
            session_id,
            action,
            resources,
            message,
            metadata,
            save,
        })
    }
}

struct RunningProcess {
    child: Child,
    port: u16,
    password: String,
    workspace: Option<String>,
}

struct AgentInner {
    process: Option<RunningProcess>,
    status: AgentStatus,
    sse_handle: Option<tokio::task::JoinHandle<()>>,
    generation: u64,
    restart_attempts: u32,
}

#[derive(Clone)]
pub struct AgentManager {
    events: EventEmitter,
    inner: Arc<Mutex<AgentInner>>,
    permissions: Arc<Mutex<HashMap<String, AgentPermission>>>,
    version_cache: Arc<Mutex<HashMap<PathBuf, String>>>,
    client: reqwest::Client,
    start_lock: Arc<Mutex<()>>,
}

impl AgentManager {
    pub fn new(events: EventEmitter) -> Self {
        Self {
            events,
            inner: Arc::new(Mutex::new(AgentInner {
                process: None,
                status: AgentStatus::default(),
                sse_handle: None,
                generation: 0,
                restart_attempts: 0,
            })),
            permissions: Arc::new(Mutex::new(HashMap::new())),
            version_cache: Arc::new(Mutex::new(HashMap::new())),
            client: reqwest::Client::new(),
            start_lock: Arc::new(Mutex::new(())),
        }
    }

    pub async fn status(&self) -> AgentStatus {
        self.inner.lock().await.status.clone()
    }

    pub async fn detect(&self, binary_path: Option<String>) -> AgentDetection {
        let binary = match resolve_binary(binary_path.as_deref()).await {
            Ok(Some(binary)) => binary,
            Ok(None) => {
                return AgentDetection {
                    available: false,
                    binary: None,
                    version: None,
                    error: Some(
                        "OpenCode binary not found. Install opencode or set its path in Settings > Agent."
                            .to_string(),
                    ),
                };
            }
            Err(error) => {
                return AgentDetection {
                    available: false,
                    binary: None,
                    version: None,
                    error: Some(error),
                };
            }
        };

        let binary_text = binary.to_string_lossy().to_string();
        let cached = self.version_cache.lock().await.get(&binary).cloned();
        let version = match cached {
            Some(version) => Ok(version),
            None => version_output(&binary).await,
        };
        match version {
            Ok(version) => match validate_version(&version) {
                Ok(()) => {
                    self.version_cache
                        .lock()
                        .await
                        .insert(binary.clone(), version.clone());
                    AgentDetection {
                        available: true,
                        binary: Some(binary_text),
                        version: Some(version),
                        error: None,
                    }
                }
                Err(error) => AgentDetection {
                    available: false,
                    binary: Some(binary_text),
                    version: Some(version),
                    error: Some(error),
                },
            },
            Err(error) => AgentDetection {
                available: false,
                binary: Some(binary_text),
                version: None,
                error: Some(error),
            },
        }
    }

    pub async fn start_server(
        &self, workspace: Option<String>, binary_path: Option<String>,
    ) -> Result<AgentStatus, String> {
        let (status, generation) = self
            .start_server_inner(workspace.clone(), binary_path.clone(), false)
            .await?;
        if let Some(generation) = generation {
            let manager = self.clone();
            tokio::spawn(run_health_monitor(manager, generation, workspace, binary_path));
        }
        Ok(status)
    }

    async fn set_status_if_current(&self, generation: u64, status: AgentStatus) -> bool {
        {
            let mut inner = self.inner.lock().await;
            if inner.generation != generation {
                return false;
            }
            inner.status = status.clone();
        }
        let _ = self.events.emit("agent://status", &status);
        true
    }

    async fn start_server_inner(
        &self,
        workspace: Option<String>,
        binary_path: Option<String>,
        auto_restart: bool,
    ) -> Result<(AgentStatus, Option<u64>), String> {
        let _start_guard = self.start_lock.lock().await;

        let existing = {
            let inner = self.inner.lock().await;
            if inner.process.is_some() {
                Some((
                    inner.process.as_ref().and_then(|process| process.workspace.clone()),
                    inner.status.state == "ready",
                    inner.generation,
                ))
            } else {
                None
            }
        };

        if let Some((existing_workspace, ready, _existing_generation)) = existing {
            if ready && existing_workspace == workspace {
                return Ok((self.status().await, None));
            }
            self.stop_server().await?;
        }

        let generation = {
            let mut inner = self.inner.lock().await;
            inner.generation = inner.generation.wrapping_add(1);
            inner.generation
        };

        let binary = match resolve_binary(binary_path.as_deref()).await {
            Ok(Some(binary)) => binary,
            Ok(None) => {
                let message = "OpenCode binary not found. Install opencode or set its path in Settings > Agent.".to_string();
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), None, None, message.clone()),
                )
                .await;
                return Err(message);
            }
            Err(message) => {
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), None, None, message.clone()),
                )
                .await;
                return Err(message);
            }
        };

        let binary_text = binary.to_string_lossy().to_string();
        let cached_version = self.version_cache.lock().await.get(&binary).cloned();
        let binary_version = match cached_version {
            Some(version) => Some(version),
            None => match version_output(&binary).await {
                Ok(version) => match validate_version(&version) {
                    Ok(()) => {
                        self.version_cache
                            .lock()
                            .await
                            .insert(binary.clone(), version.clone());
                        Some(version)
                    }
                    Err(message) => {
                        self.set_status_if_current(
                            generation,
                            error_status(workspace.clone(), Some(binary_text.clone()), Some(version), message.clone()),
                        )
                        .await;
                        return Err(message);
                    }
                },
                Err(message) => {
                    self.set_status_if_current(
                        generation,
                        error_status(workspace.clone(), Some(binary_text.clone()), None, message.clone()),
                    )
                    .await;
                    return Err(message);
                }
            },
        };

        self.set_status_if_current(
            generation,
            AgentStatus {
                state: "starting".to_string(),
                binary: Some(binary_text.clone()),
                version: binary_version.clone(),
                workspace: workspace.clone(),
                ..AgentStatus::default()
            },
        )
        .await;

        let port = match reserve_port() {
            Ok(port) => port,
            Err(message) => {
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), Some(binary_text.clone()), None, message.clone()),
                )
                .await;
                return Err(message);
            }
        };
        let password = Uuid::new_v4().simple().to_string();

        let mut command = command_for(&binary);
        command
            .args(["serve", "--hostname", "127.0.0.1", "--port", &port.to_string()])
            .env("OPENCODE_PASSWORD", &password)
            .stdin(Stdio::null())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);

        if let Some(dir) = workspace.as_deref() {
            if Path::new(dir).is_dir() {
                command.current_dir(dir);
            }
        }

        configure_process_isolation(&mut command);

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                let message = format!("Failed to start OpenCode: {error}");
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), Some(binary_text.clone()), None, message.clone()),
                )
                .await;
                return Err(message);
            }
        };

        if let Some(stdout) = child.stdout.take() {
            let events = self.events.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    info!("[opencode stdout] {line}");
                    let _ = events.emit(
                        "agent://log",
                        json!({ "stream": "stdout", "line": line }),
                    );
                }
            });
        }
        if let Some(stderr) = child.stderr.take() {
            let events = self.events.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    warn!("[opencode stderr] {line}");
                    let _ = events.emit(
                        "agent://log",
                        json!({ "stream": "stderr", "line": line }),
                    );
                }
            });
        }

        let mut version = None;
        let deadline = tokio::time::Instant::now() + START_TIMEOUT;
        loop {
            if let Ok(Some(exit)) = child.try_wait() {
                let message = format!("OpenCode exited before becoming ready ({exit})");
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), Some(binary_text.clone()), None, message.clone()),
                )
                .await;
                return Err(message);
            }

            if let Ok(info) = self
                .client
                .get(format!("http://127.0.0.1:{port}/api/info"))
                .basic_auth(APP_SERVER_USER, Some(&password))
                .timeout(Duration::from_millis(500))
                .send()
                .await
            {
                if info.status().is_success() {
                    if let Ok(value) = info.json::<Value>().await {
                        version = value
                            .get("version")
                            .and_then(Value::as_str)
                            .map(ToString::to_string);
                    }
                    break;
                }
            }

            if tokio::time::Instant::now() >= deadline {
                let _ = child.kill().await;
                let message = "Timed out waiting for OpenCode server".to_string();
                self.set_status_if_current(
                    generation,
                    error_status(workspace.clone(), Some(binary_text.clone()), None, message.clone()),
                )
                .await;
                return Err(message);
            }
            tokio::time::sleep(Duration::from_millis(120)).await;
        }

        let Some(server_version) = version else {
            let _ = child.kill().await;
            let message = "OpenCode server did not report a protocol version".to_string();
            self.set_status_if_current(
                generation,
                error_status(workspace.clone(), Some(binary_text.clone()), binary_version, message.clone()),
            )
            .await;
            return Err(message);
        };
        if let Err(message) = validate_version(&server_version) {
            let _ = child.kill().await;
            self.set_status_if_current(
                generation,
                error_status(workspace.clone(), Some(binary_text.clone()), Some(server_version), message.clone()),
            )
            .await;
            return Err(message);
        }
        if let Err(message) = probe_protocol(&self.client, port, &password).await {
            let _ = child.kill().await;
            self.set_status_if_current(
                generation,
                error_status(workspace.clone(), Some(binary_text.clone()), Some(server_version), message.clone()),
            )
            .await;
            return Err(message);
        }

        let sse_handle = tokio::spawn(run_sse_loop(
            self.events.clone(),
            self.client.clone(),
            port,
            password.clone(),
            self.permissions.clone(),
        ));

        let status = AgentStatus {
            state: "ready".to_string(),
            binary: Some(binary_text),
            version: Some(server_version),
            workspace: workspace.clone(),
            port: Some(port),
            error: None,
        };

        {
            let mut inner = self.inner.lock().await;
            if inner.generation != generation {
                drop(inner);
                sse_handle.abort();
                let _ = child.kill().await;
                return Err("OpenCode start was cancelled".to_string());
            }
            if let Some(previous) = inner.sse_handle.take() {
                previous.abort();
            }
            inner.sse_handle = Some(sse_handle);
            inner.process = Some(RunningProcess {
                child,
                port,
                password,
                workspace: workspace.clone(),
            });
            inner.status = status.clone();
            if !auto_restart {
                inner.restart_attempts = 0;
            }
        }

        self.permissions.lock().await.clear();
        let _ = self.events.emit("agent://status", &status);
        info!("OpenCode server ready on 127.0.0.1:{port}");
        Ok((status, Some(generation)))
    }

    pub async fn stop_server(&self) -> Result<AgentStatus, String> {
        let (process, sse_handle) = {
            let mut inner = self.inner.lock().await;
            inner.generation = inner.generation.wrapping_add(1);
            inner.restart_attempts = 0;
            let handle = inner.sse_handle.take();
            let process = inner.process.take();
            inner.status = AgentStatus::default();
            (process, handle)
        };
        if let Some(handle) = sse_handle {
            handle.abort();
        }
        if let Some(mut process) = process {
            #[cfg(unix)]
            if let Some(pid) = process.child.id() {
                unsafe {
                    libc::kill(-(pid as i32), libc::SIGKILL);
                }
            }
            if let Err(error) = process.child.kill().await {
                debug!("OpenCode process already stopped: {error}");
            }
            let _ = process.child.wait().await;
        }
        let status = AgentStatus::default();
        self.permissions.lock().await.clear();
        let _ = self.events.emit("agent://status", &status);
        Ok(status)
    }

    pub async fn shutdown(&self) {
        if let Err(error) = self.stop_server().await {
            error!("Failed to stop OpenCode during shutdown: {error}");
        }
    }

    async fn api_request(
        &self, method: reqwest::Method, path: &str, body: Option<Value>,
    ) -> Result<Value, String> {
        let (port, password) = {
            let inner = self.inner.lock().await;
            let Some(process) = inner.process.as_ref() else {
                return Err("OpenCode server is not running".to_string());
            };
            (process.port, process.password.clone())
        };

        let url = format!("http://127.0.0.1:{port}{path}");
        let mut request = self
            .client
            .request(method, url)
            .basic_auth(APP_SERVER_USER, Some(password))
            .timeout(Duration::from_secs(120));

        if let Some(payload) = body {
            request = request.json(&payload);
        }

        let response = request
            .send()
            .await
            .map_err(|error| format!("OpenCode request failed: {error}"))?;
        let status = response.status();
        let text = response
            .text()
            .await
            .map_err(|error| format!("Failed to read OpenCode response: {error}"))?;

        if !status.is_success() {
            return Err(format!("OpenCode API error ({status}): {text}"));
        }

        if text.trim().is_empty() {
            return Ok(Value::Null);
        }

        serde_json::from_str(&text).or(Ok(Value::String(text)))
    }

    pub async fn list_sessions(
        &self,
        directory: Option<String>,
        parent_id: Option<String>,
        archived: Option<bool>,
        search: Option<String>,
        limit: Option<u32>,
        order: Option<String>,
        cursor: Option<String>,
    ) -> Result<Value, String> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(directory) = directory.filter(|value| !value.trim().is_empty()) {
            params.push(("directory", canonicalize_directory(&directory)));
        }
        if let Some(parent_id) = parent_id {
            params.push((
                "parentID",
                if parent_id == "root" || parent_id == "null" {
                    "null".to_string()
                } else {
                    parent_id
                },
            ));
        }
        if let Some(archived) = archived {
            params.push(("archived", archived.to_string()));
        }
        if let Some(search) = search.filter(|value| !value.is_empty()) {
            params.push(("search", search));
        }
        if let Some(limit) = limit {
            params.push(("limit", limit.to_string()));
        }
        if let Some(order) = order.filter(|value| !value.is_empty()) {
            params.push(("order", order));
        }
        if let Some(cursor) = cursor.filter(|value| !value.is_empty()) {
            params.push(("cursor", cursor));
        }
        let path = if params.is_empty() {
            "/api/session".to_string()
        } else {
            format!("/api/session?{}", encode_params(&params))
        };
        self.api_request(reqwest::Method::GET, &path, None).await
    }

    pub async fn create_session(
        &self, title: Option<String>, agent: Option<String>,
        model: Option<Value>, parent_id: Option<String>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        if let Some(title) = title {
            body.insert("title".to_string(), Value::String(title));
        }
        if let Some(agent) = agent {
            body.insert("agent".to_string(), Value::String(agent));
        }
        if let Some(model) = model {
            body.insert("model".to_string(), model);
        }
        if let Some(parent_id) = parent_id {
            body.insert("parentID".to_string(), Value::String(parent_id));
        }
        self.api_request(
            reqwest::Method::POST,
            "/api/session",
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn get_session(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}"),
            None,
        )
        .await
    }

    pub async fn update_session(
        &self, session_id: &str, title: Option<String>, archived: Option<bool>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        if let Some(title) = title {
            body.insert("title".to_string(), Value::String(title));
        }
        if let Some(archived) = archived {
            body.insert("archived".to_string(), Value::Bool(archived));
        }
        self.api_request(
            reqwest::Method::PATCH,
            &format!("/api/session/{session_id}"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn delete_session(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/session/{session_id}"),
            None,
        )
        .await
    }

    pub async fn fork_session(
        &self, session_id: &str, before: Option<String>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        if let Some(before) = before {
            body.insert("before".to_string(), Value::String(before));
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/fork"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn compact_session(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/compact"),
            Some(json!({})),
        )
        .await
    }

    pub async fn revert_stage(
        &self, session_id: &str, message_id: String, files: Option<bool>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        body.insert("messageID".to_string(), Value::String(message_id));
        if let Some(files) = files {
            body.insert("files".to_string(), Value::Bool(files));
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/revert/stage"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn revert_commit(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/revert/commit"),
            None,
        )
        .await
    }

    pub async fn revert_clear(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/session/{session_id}/revert"),
            None,
        )
        .await
    }

    pub async fn get_messages(&self, session_id: &str) -> Result<Value, String> {
        let mut all = Vec::new();
        let mut cursor: Option<String> = None;
        let mut page = 0;
        loop {
            let path = match cursor.as_deref() {
                Some(cursor) => format!(
                    "/api/session/{session_id}/message?{}",
                    encode_params(&[("cursor", cursor.to_string())])
                ),
                None => format!(
                    "/api/session/{session_id}/message?{}",
                    encode_params(&[("order", "asc".to_string())])
                ),
            };
            let value = self
                .api_request(reqwest::Method::GET, &path, None)
                .await?;
            let page_data = value
                .get("data")
                .and_then(Value::as_array)
                .cloned()
                .unwrap_or_default();
            let page_len = page_data.len();
            all.extend(page_data);
            let next = value
                .pointer("/cursor/next")
                .and_then(Value::as_str)
                .filter(|cursor| !cursor.is_empty())
                .map(str::to_string);
            if next.is_none() || page_len == 0 {
                break;
            }
            cursor = next;
            page += 1;
            if page > 200 || all.len() > 50_000 {
                break;
            }
        }
        Ok(json!({
            "data": all,
            "cursor": { "previous": null, "next": null }
        }))
    }

    pub async fn send_prompt(
        &self, session_id: &str, text: &str, extra: Option<Value>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        body.insert("text".to_string(), Value::String(text.to_string()));
        if let Some(Value::Object(extra)) = extra {
            for (key, value) in extra {
                if key != "text" {
                    body.insert(key, value);
                }
            }
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/prompt"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn run_command(
        &self, session_id: &str, name: &str, text: &str, extra: Option<Value>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        body.insert("name".to_string(), Value::String(name.to_string()));
        body.insert("text".to_string(), Value::String(text.to_string()));
        if let Some(Value::Object(extra)) = extra {
            for (key, value) in extra {
                if key != "name" && key != "text" {
                    body.insert(key, value);
                }
            }
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/command"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn set_session_agent(
        &self, session_id: &str, agent: &str,
    ) -> Result<Value, String> {
        if agent.trim().is_empty() {
            return Err("Agent mode is required".to_string());
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/agent"),
            Some(json!({ "agent": agent })),
        )
        .await
    }

    pub async fn set_session_model(
        &self, session_id: &str, model: Value,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/model"),
            Some(json!({ "model": model })),
        )
        .await
    }

    pub async fn abort_session(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/interrupt"),
            None,
        )
        .await
    }

    pub async fn list_permissions(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}/permission"),
            None,
        )
        .await
    }

    pub async fn respond_permission(
        &self, session_id: &str, request_id: &str, decision: &str, message: Option<String>,
    ) -> Result<Value, String> {
        if !matches!(decision, "once" | "always" | "reject") {
            return Err(format!("Invalid permission decision: {decision}"));
        }

        let mut body = serde_json::Map::new();
        body.insert(
            "decision".to_string(),
            Value::String(decision.to_string()),
        );
        if let Some(message) = message {
            body.insert("message".to_string(), Value::String(message));
        }

        let result = self
            .api_request(
                reqwest::Method::POST,
                &format!("/api/session/{session_id}/permission/{request_id}/reply"),
                Some(Value::Object(body)),
            )
            .await?;

        let removed = self.permissions.lock().await.remove(request_id).is_some();
        if removed {
            let _ = self.events.emit(
                "agent://permission-resolved",
                json!({ "requestId": request_id }),
            );
        }
        Ok(result)
    }

    pub async fn list_saved_permissions(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/permission/saved", None)
            .await
    }

    pub async fn update_saved_permission(
        &self, permission_id: &str, action: Option<String>, resource: Option<String>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        if let Some(action) = action {
            body.insert("action".to_string(), Value::String(action));
        }
        if let Some(resource) = resource {
            body.insert("resource".to_string(), Value::String(resource));
        }
        self.api_request(
            reqwest::Method::PATCH,
            &format!("/api/permission/saved/{permission_id}"),
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn delete_saved_permission(&self, permission_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/permission/saved/{permission_id}"),
            None,
        )
        .await
    }

    pub async fn list_agents(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/agent", None).await
    }

    pub async fn list_commands(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/command", None).await
    }

    pub async fn list_models(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/model", None).await
    }

    pub async fn get_default_model(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/model/default", None)
            .await
    }

    pub async fn list_providers(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/provider", None).await
    }

    pub async fn list_skills(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/skill", None).await
    }

    pub async fn list_mcp(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/mcp", None).await
    }

    pub async fn list_mcp_resources(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/mcp/resource", None)
            .await
    }

    pub async fn list_plugins(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/plugin", None).await
    }

    pub async fn check_plugin_updates(&self, target: Option<String>) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            "/api/plugin/check",
            Some(json!({ "target": target })),
        )
        .await
    }

    pub async fn update_plugins(&self, targets: Vec<String>) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            "/api/plugin/update",
            Some(json!({ "targets": targets })),
        )
        .await
    }

    pub async fn get_config(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/config", None).await
    }

    pub async fn reload_config(&self) -> Result<Value, String> {
        let result = self
            .api_request(reqwest::Method::POST, "/api/location/reload", None)
            .await?;
        tokio::time::sleep(Duration::from_millis(1400)).await;
        Ok(result)
    }

    async fn config_file_path(&self) -> PathBuf {
        if let Ok(config) = self.get_config().await {
            if let Some(path) = find_config_document_path(&config) {
                return path;
            }
        }
        default_config_path()
    }

    pub async fn get_config_source(&self) -> Result<Value, String> {
        let path = self.config_file_path().await;
        let content = match tokio::fs::read_to_string(&path).await {
            Ok(content) => content,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => String::new(),
            Err(error) => return Err(format!("Failed to read OpenCode config: {error}")),
        };
        Ok(json!({
            "path": path.to_string_lossy().to_string(),
            "content": content,
        }))
    }

    pub async fn save_config_source(&self, content: String) -> Result<Value, String> {
        validate_jsonc_config(&content)?;
        let path = self.config_file_path().await;
        if let Some(parent) = path.parent() {
            tokio::fs::create_dir_all(parent)
                .await
                .map_err(|error| format!("Failed to create OpenCode config directory: {error}"))?;
        }
        let file_name = path
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("opencode.jsonc");
        let temp_path = path.with_file_name(format!(".{file_name}.tmp-{}", Uuid::new_v4()));
        tokio::fs::write(&temp_path, &content)
            .await
            .map_err(|error| format!("Failed to write OpenCode config: {error}"))?;
        if let Err(error) = tokio::fs::rename(&temp_path, &path).await {
            let _ = tokio::fs::remove_file(&temp_path).await;
            return Err(format!("Failed to save OpenCode config: {error}"));
        }
        self.reload_config().await?;
        Ok(json!({
            "path": path.to_string_lossy().to_string(),
            "content": content,
        }))
    }

    pub async fn list_integrations(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/integration", None)
            .await
    }

    pub async fn get_integration(&self, integration_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/integration/{integration_id}"),
            None,
        )
        .await
    }

    pub async fn connect_integration_oauth(
        &self, integration_id: &str, method_id: String, answer: Option<Value>,
        label: Option<String>,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/integration/{integration_id}/connect/oauth"),
            Some(json!({ "methodID": method_id, "answer": answer, "label": label })),
        )
        .await
    }

    pub async fn get_integration_oauth_attempt(
        &self, integration_id: &str, attempt_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/integration/{integration_id}/connect/oauth/{attempt_id}"),
            None,
        )
        .await
    }

    pub async fn complete_integration_oauth(
        &self, integration_id: &str, attempt_id: &str, code: Option<String>,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/integration/{integration_id}/connect/oauth/{attempt_id}/complete"),
            Some(json!({ "code": code })),
        )
        .await
    }

    pub async fn cancel_integration_oauth(
        &self, integration_id: &str, attempt_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/integration/{integration_id}/connect/oauth/{attempt_id}"),
            None,
        )
        .await
    }

    pub async fn connect_integration_key(
        &self, integration_id: &str, key: String, answer: Option<Value>, label: Option<String>,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/integration/{integration_id}/connect/key"),
            Some(json!({ "key": key, "answer": answer, "label": label })),
        )
        .await
    }

    pub async fn connect_integration_command(
        &self, integration_id: &str, method_id: String, label: Option<String>,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/integration/{integration_id}/connect/command"),
            Some(json!({ "methodID": method_id, "label": label })),
        )
        .await
    }

    pub async fn get_integration_command_attempt(
        &self, integration_id: &str, attempt_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/integration/{integration_id}/connect/command/{attempt_id}"),
            None,
        )
        .await
    }

    pub async fn cancel_integration_command(
        &self, integration_id: &str, attempt_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/integration/{integration_id}/connect/command/{attempt_id}"),
            None,
        )
        .await
    }

    pub async fn connect_integration_external(
        &self, integration_id: &str, method_id: String, answer: Option<Value>,
        label: Option<String>,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/integration/{integration_id}/connect/external"),
            Some(json!({ "methodID": method_id, "answer": answer, "label": label })),
        )
        .await
    }

    pub async fn list_credentials(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/credential", None)
            .await
    }

    pub async fn create_credential(&self, input: Value) -> Result<Value, String> {
        self.api_request(reqwest::Method::POST, "/api/credential", Some(input))
            .await
    }

    pub async fn update_credential(
        &self, credential_id: &str, label: String,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::PATCH,
            &format!("/api/credential/{credential_id}"),
            Some(json!({ "label": label })),
        )
        .await
    }

    pub async fn delete_credential(&self, credential_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/credential/{credential_id}"),
            None,
        )
        .await
    }

    pub async fn activate_credential(&self, credential_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/credential/{credential_id}/activate"),
            None,
        )
        .await
    }

    pub async fn run_session_shell(
        &self, session_id: &str, command: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/shell"),
            Some(json!({ "command": command })),
        )
        .await
    }

    pub async fn list_shells(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/shell", None).await
    }

    pub async fn run_shell(&self, command: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            "/api/shell",
            Some(json!({ "command": command })),
        )
        .await
    }

    pub async fn get_shell(&self, shell_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/shell/{shell_id}"),
            None,
        )
        .await
    }

    pub async fn delete_shell(&self, shell_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/shell/{shell_id}"),
            None,
        )
        .await
    }

    pub async fn get_shell_output(
        &self, shell_id: &str, cursor: Option<u64>, limit: Option<u32>,
    ) -> Result<Value, String> {
        let mut params: Vec<(&str, String)> = Vec::new();
        if let Some(cursor) = cursor {
            params.push(("cursor", cursor.to_string()));
        }
        if let Some(limit) = limit {
            params.push(("limit", limit.to_string()));
        }
        let path = if params.is_empty() {
            format!("/api/shell/{shell_id}/output")
        } else {
            format!("/api/shell/{shell_id}/output?{}", encode_params(&params))
        };
        self.api_request(reqwest::Method::GET, &path, None).await
    }

    pub async fn list_inbox(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}/inbox"),
            None,
        )
        .await
    }

    pub async fn update_inbox(
        &self, session_id: &str, inbox_id: &str, delivery: Value,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::PATCH,
            &format!("/api/session/{session_id}/inbox/{inbox_id}"),
            Some(json!({ "delivery": delivery })),
        )
        .await
    }

    pub async fn cancel_inbox(
        &self, session_id: &str, inbox_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::DELETE,
            &format!("/api/session/{session_id}/inbox/{inbox_id}"),
            None,
        )
        .await
    }

    pub async fn list_forms(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/form", None).await
    }

    pub async fn list_session_forms(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}/form"),
            None,
        )
        .await
    }

    pub async fn get_session_form(
        &self, session_id: &str, form_id: &str,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}/form/{form_id}"),
            None,
        )
        .await
    }

    pub async fn reply_form(
        &self, session_id: &str, form_id: &str, answer: Value,
    ) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/form/{form_id}/reply"),
            Some(json!({ "answer": answer })),
        )
        .await
    }

    pub async fn cancel_form(
        &self, session_id: &str, form_id: &str, message: Option<String>,
    ) -> Result<Value, String> {
        let path = match message.filter(|value| !value.is_empty()) {
            Some(message) => format!(
                "/api/session/{session_id}/form/{form_id}?{}",
                encode_params(&[("message", message)])
            ),
            None => format!("/api/session/{session_id}/form/{form_id}"),
        };
        self.api_request(reqwest::Method::DELETE, &path, None).await
    }

    pub async fn find_files(
        &self, query: &str, directory: Option<String>, file_type: Option<String>,
    ) -> Result<Value, String> {
        let mut params: Vec<(&str, String)> = Vec::new();
        params.push(("query", query.to_string()));
        if let Some(directory) = directory.filter(|value| !value.trim().is_empty()) {
            params.push(("location[directory]", canonicalize_directory(&directory)));
        }
        if let Some(file_type) = file_type.filter(|value| !value.is_empty()) {
            params.push(("type", file_type));
        }
        let path = format!("/api/fs/find?{}", encode_params(&params));
        self.api_request(reqwest::Method::GET, &path, None).await
    }
}

fn encode_component(value: &str) -> String {
    let mut out = String::new();
    for byte in value.bytes() {
        if byte.is_ascii_alphanumeric() || matches!(byte, b'-' | b'_' | b'.' | b'~') {
            out.push(byte as char);
        } else {
            out.push_str(&format!("%{byte:02X}"));
        }
    }
    out
}

fn encode_params(params: &[(&str, String)]) -> String {
    params
        .iter()
        .map(|(key, value)| format!("{}={}", encode_component(key), encode_component(value)))
        .collect::<Vec<_>>()
        .join("&")
}

fn canonicalize_directory(directory: &str) -> String {
    let trimmed = directory.trim();
    match std::fs::canonicalize(trimmed) {
        Ok(path) => path.to_string_lossy().to_string(),
        Err(_) => trimmed
            .trim_end_matches(|c| c == '/' || c == '\\')
            .to_string(),
    }
}

fn reserve_port() -> Result<u16, String> {
    let listener = std::net::TcpListener::bind("127.0.0.1:0")
        .map_err(|error| format!("Failed to reserve a local port: {error}"))?;
    let port = listener
        .local_addr()
        .map_err(|error| format!("Failed to read local port: {error}"))?
        .port();
    drop(listener);
    Ok(port)
}

fn find_config_document_path(config: &Value) -> Option<PathBuf> {
    let entries = config.as_array()?;
    entries.iter().rev().find_map(|entry| {
        if entry.get("type").and_then(Value::as_str) != Some("document") {
            return None;
        }
        entry
            .get("path")
            .and_then(Value::as_str)
            .filter(|path| !path.trim().is_empty())
            .map(PathBuf::from)
    })
}

fn default_config_path() -> PathBuf {
    if let Some(config_home) = std::env::var_os("XDG_CONFIG_HOME").filter(|value| !value.is_empty()) {
        return PathBuf::from(config_home).join("opencode").join("opencode.jsonc");
    }
    let home = std::env::var_os("HOME")
        .map(PathBuf::from)
        .unwrap_or_else(|| PathBuf::from("."));
    home.join(".config").join("opencode").join("opencode.jsonc")
}

fn validate_jsonc_config(content: &str) -> Result<(), String> {
    if content.trim().is_empty() {
        return Ok(());
    }
    let stripped = strip_jsonc(content);
    serde_json::from_str::<Value>(&stripped)
        .map(|_| ())
        .map_err(|error| format!("Invalid OpenCode config: {error}"))
}

fn strip_jsonc(input: &str) -> String {
    let bytes = input.strip_prefix('\u{feff}').unwrap_or(input).as_bytes();
    let mut no_comments: Vec<u8> = Vec::with_capacity(bytes.len());
    let mut index = 0;
    let mut in_string = false;
    let mut escaped = false;
    while index < bytes.len() {
        let byte = bytes[index];
        if in_string {
            no_comments.push(byte);
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                in_string = false;
            }
            index += 1;
            continue;
        }
        if byte == b'"' {
            in_string = true;
            no_comments.push(byte);
            index += 1;
            continue;
        }
        if byte == b'/' && index + 1 < bytes.len() && bytes[index + 1] == b'/' {
            index += 2;
            while index < bytes.len() && bytes[index] != b'\n' && bytes[index] != b'\r' {
                index += 1;
            }
            continue;
        }
        if byte == b'/' && index + 1 < bytes.len() && bytes[index + 1] == b'*' {
            index += 2;
            while index + 1 < bytes.len() && !(bytes[index] == b'*' && bytes[index + 1] == b'/') {
                index += 1;
            }
            if index + 1 < bytes.len() {
                index += 2;
            }
            no_comments.push(b' ');
            continue;
        }
        no_comments.push(byte);
        index += 1;
    }

    let mut result: Vec<u8> = Vec::with_capacity(no_comments.len());
    let mut cursor = 0;
    let mut in_string = false;
    let mut escaped = false;
    while cursor < no_comments.len() {
        let byte = no_comments[cursor];
        if in_string {
            result.push(byte);
            if escaped {
                escaped = false;
            } else if byte == b'\\' {
                escaped = true;
            } else if byte == b'"' {
                in_string = false;
            }
            cursor += 1;
            continue;
        }
        if byte == b'"' {
            in_string = true;
            result.push(byte);
            cursor += 1;
            continue;
        }
        if byte == b',' {
            let mut lookahead = cursor + 1;
            while lookahead < no_comments.len() && no_comments[lookahead].is_ascii_whitespace() {
                lookahead += 1;
            }
            if lookahead < no_comments.len()
                && (no_comments[lookahead] == b'}' || no_comments[lookahead] == b']')
            {
                cursor += 1;
                continue;
            }
        }
        result.push(byte);
        cursor += 1;
    }
    String::from_utf8_lossy(&result).to_string()
}

fn configure_process_isolation(command: &mut Command) {
    #[cfg(unix)]
    {
        command.process_group(0);
        unsafe {
            command.pre_exec(|| {
                if libc::prctl(libc::PR_SET_PDEATHSIG, libc::SIGKILL) == -1 {
                    return Err(std::io::Error::last_os_error());
                }
                Ok(())
            });
        }
    }
    #[cfg(not(unix))]
    {
        let _ = command;
    }
}

fn command_for(binary: &Path) -> Command {
    #[cfg(windows)]
    {
        let extension = binary
            .extension()
            .and_then(|value| value.to_str())
            .unwrap_or_default()
            .to_ascii_lowercase();
        if extension == "cmd" || extension == "bat" {
            let mut command = Command::new("cmd");
            command.arg("/C").arg(binary);
            return command;
        }
    }
    Command::new(binary)
}

async fn version_output(binary: &Path) -> Result<String, String> {
    let mut command = command_for(binary);
    command
        .arg("--version")
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::piped())
        .kill_on_drop(true);

    let output = tokio::time::timeout(Duration::from_secs(5), command.output())
        .await
        .map_err(|_| "Timed out running opencode --version".to_string())?
        .map_err(|error| format!("Failed to run opencode: {error}"))?;

    if !output.status.success() {
        let stderr = String::from_utf8_lossy(&output.stderr).trim().to_string();
        return Err(if stderr.is_empty() {
            format!("opencode --version exited with {}", output.status)
        } else {
            stderr
        });
    }

    let version = String::from_utf8_lossy(&output.stdout).trim().to_string();
    Ok(version)
}

fn normalize_configured_path(value: &str) -> PathBuf {
    let trimmed = value.trim();
    if let Some(rest) = trimmed.strip_prefix("~/") {
        if let Ok(home) = std::env::var("HOME") {
            return PathBuf::from(home).join(rest);
        }
    }
    PathBuf::from(trimmed)
}

async fn resolve_binary(configured: Option<&str>) -> Result<Option<PathBuf>, String> {
    if let Some(value) = configured {
        let trimmed = value.trim();
        if !trimmed.is_empty() {
            let path = normalize_configured_path(trimmed);
            if path.is_file() {
                return Ok(Some(path));
            }
            return Err(format!("Configured OpenCode binary was not found at {trimmed}"));
        }
    }

    let candidates = find_binary_candidates();
    if candidates.is_empty() {
        return Ok(None);
    }

    let mut best: Option<(PathBuf, (u64, u64, u64))> = None;
    for candidate in &candidates {
        let version = match version_output(candidate).await {
            Ok(version) => version,
            Err(_) => continue,
        };
        if validate_version(&version).is_err() {
            continue;
        }
        let Some(parsed) = parse_version(&version) else {
            continue;
        };
        if best.as_ref().map_or(true, |(_, best_version)| parsed > *best_version) {
            best = Some((candidate.clone(), parsed));
        }
    }

    if let Some((best_path, _)) = best {
        return Ok(Some(best_path));
    }

    Ok(Some(candidates[0].clone()))
}

fn parse_version(raw: &str) -> Option<(u64, u64, u64)> {
    let token = raw.split_whitespace().find(|token| {
        let trimmed = token.trim_start_matches('v');
        trimmed.chars().next().is_some_and(|c| c.is_ascii_digit())
    })?;
    let cleaned = token.trim_start_matches('v');
    let mut parts = cleaned
        .split(|c: char| !c.is_ascii_digit())
        .filter(|part| !part.is_empty());
    let major = parts.next()?.parse().ok()?;
    let minor = parts.next().unwrap_or("0").parse().ok()?;
    let patch = parts.next().unwrap_or("0").parse().ok()?;
    Some((major, minor, patch))
}

fn validate_version(raw: &str) -> Result<(), String> {
    let Some((major, minor, patch)) = parse_version(raw) else {
        return Err(format!("Could not determine OpenCode version from '{raw}'"));
    };
    if major != SUPPORTED_MAJOR_VERSION {
        return Err(format!(
            "OpenCode {raw} uses an unsupported protocol (requires major version {SUPPORTED_MAJOR_VERSION})"
        ));
    }
    if (minor, patch) < (MIN_OPENCODE_VERSION.1, MIN_OPENCODE_VERSION.2) {
        return Err(format!(
            "OpenCode {raw} is not supported; MRCode requires OpenCode >= {}.{}.{}",
            MIN_OPENCODE_VERSION.0, MIN_OPENCODE_VERSION.1, MIN_OPENCODE_VERSION.2
        ));
    }
    Ok(())
}

async fn probe_protocol(
    client: &reqwest::Client, port: u16, password: &str,
) -> Result<(), String> {
    let response = client
        .get(format!("http://127.0.0.1:{port}/api/session"))
        .basic_auth(APP_SERVER_USER, Some(password))
        .timeout(Duration::from_secs(5))
        .send()
        .await
        .map_err(|error| format!("OpenCode protocol probe failed: {error}"))?;
    let status = response.status();
    if !status.is_success() {
        return Err(format!(
            "OpenCode server protocol is incompatible (session API returned {status})"
        ));
    }
    let value: Value = response
        .json()
        .await
        .map_err(|error| format!("OpenCode server protocol is incompatible: {error}"))?;
    if !value.get("data").is_some_and(Value::is_array) {
        return Err(
            "OpenCode server protocol is incompatible (unexpected session response)".to_string(),
        );
    }
    Ok(())
}

fn collect_node_version_bin_dirs(home: &Path, directories: &mut Vec<PathBuf>) {
    let versions_dir = home.join(".nvm").join("versions").join("node");
    let Ok(entries) = std::fs::read_dir(versions_dir) else {
        return;
    };
    let mut version_dirs: Vec<PathBuf> = entries
        .flatten()
        .map(|entry| entry.path().join("bin"))
        .filter(|path| path.is_dir())
        .collect();
    version_dirs.sort();
    version_dirs.reverse();
    directories.extend(version_dirs);
}

fn find_binary_candidates() -> Vec<PathBuf> {
    if let Ok(configured) = std::env::var("OPENCODE_BINARY") {
        let trimmed = configured.trim();
        if !trimmed.is_empty() {
            let path = normalize_configured_path(trimmed);
            if path.is_file() {
                return vec![path];
            }
        }
    }

    let mut directories: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|value| std::env::split_paths(&value).collect())
        .unwrap_or_default();

    if let Ok(home) = std::env::var("HOME") {
        let home = PathBuf::from(home);
        collect_node_version_bin_dirs(&home, &mut directories);
        directories.push(home.join(".opencode").join("bin"));
        directories.push(home.join(".local").join("bin"));
        directories.push(home.join("bin"));
        directories.push(home.join(".volta").join("bin"));
        directories.push(home.join(".asdf").join("shims"));
        directories.push(home.join(".bun").join("bin"));
        directories.push(home.join(".local").join("share").join("pnpm"));
        directories.push(
            home.join(".local")
                .join("share")
                .join("fnm")
                .join("aliases")
                .join("default")
                .join("bin"),
        );
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        let home = PathBuf::from(home);
        collect_node_version_bin_dirs(&home, &mut directories);
        directories.push(home.join(".opencode").join("bin"));
        directories.push(home.join(".local").join("bin"));
        directories.push(home.join("bin"));
    }
    directories.push(PathBuf::from("/usr/local/bin"));
    directories.push(PathBuf::from("/usr/bin"));

    let names: &[&str] = if cfg!(windows) {
        &["opencode.exe", "opencode.cmd", "opencode.bat", "opencode"]
    } else {
        &["opencode"]
    };

    let mut seen = HashSet::new();
    let mut candidates = Vec::new();
    for directory in directories {
        for name in names {
            let candidate = directory.join(name);
            if candidate.is_file() && seen.insert(candidate.clone()) {
                candidates.push(candidate);
            }
        }
    }
    candidates
}

fn restart_backoff(attempt: u32) -> Duration {
    let exponent = attempt.clamp(1, 4);
    Duration::from_secs(2u64.saturating_pow(exponent)).min(SSE_MAX_BACKOFF)
}

async fn run_health_monitor(
    manager: AgentManager, mut generation: u64, workspace: Option<String>,
    binary_path: Option<String>,
) {
    loop {
        let started = tokio::time::Instant::now();
        let mut interval = tokio::time::interval(HEALTH_INTERVAL);
        interval.tick().await;

        let crash = loop {
            interval.tick().await;
            let check = {
                let mut inner = manager.inner.lock().await;
                if inner.generation != generation {
                    return;
                }
                if inner.restart_attempts > 0 && started.elapsed() >= HEALTHY_RESET_AFTER {
                    inner.restart_attempts = 0;
                }
                let Some(process) = inner.process.as_mut() else {
                    return;
                };
                match process.child.try_wait() {
                    Ok(None) => None,
                    Ok(Some(status)) => Some(format!("OpenCode exited unexpectedly ({status})")),
                    Err(error) => Some(format!("OpenCode process health check failed: {error}")),
                }
            };
            if let Some(message) = check {
                break message;
            }
        };

        let Some(backoff) =
            record_agent_crash(&manager, generation, workspace.clone(), crash).await
        else {
            return;
        };
        tokio::time::sleep(backoff).await;

        let should_restart = {
            let inner = manager.inner.lock().await;
            inner.generation == generation
                && inner.process.is_none()
                && inner.status.state == "error"
        };
        if !should_restart {
            return;
        }

        match manager
            .start_server_inner(workspace.clone(), binary_path.clone(), true)
            .await
        {
            Ok((_status, Some(new_generation))) => {
                generation = new_generation;
            }
            Ok((_status, None)) => return,
            Err(error) => {
                debug!("OpenCode automatic restart failed: {error}");
                return;
            }
        }
    }
}

async fn record_agent_crash(
    manager: &AgentManager, generation: u64, workspace: Option<String>, message: String,
) -> Option<Duration> {
    let attempts = {
        let mut inner = manager.inner.lock().await;
        if inner.generation != generation {
            return None;
        }
        inner.process = None;
        if let Some(handle) = inner.sse_handle.take() {
            handle.abort();
        }
        inner.restart_attempts = inner.restart_attempts.saturating_add(1);
        let attempts = inner.restart_attempts;
        let error = if attempts > MAX_AUTO_RESTARTS {
            format!(
                "{message}. Automatic restart limit reached; click Retry to start OpenCode again."
            )
        } else {
            message
        };
        let next_status = error_status(
            workspace.clone(),
            inner.status.binary.clone(),
            inner.status.version.clone(),
            error,
        );
        inner.status = next_status;
        let status = inner.status.clone();
        drop(inner);
        manager.permissions.lock().await.clear();
        let _ = manager.events.emit("agent://status", &status);
        attempts
    };

    if attempts > MAX_AUTO_RESTARTS {
        error!("OpenCode crashed repeatedly; automatic restarts disabled");
        return None;
    }

    let backoff = restart_backoff(attempts);
    warn!(
        "OpenCode process stopped; restarting in {}ms (attempt {attempts})",
        backoff.as_millis()
    );
    Some(backoff)
}

fn drain_sse_events(buffer: &mut Vec<u8>) -> Vec<Value> {
    let mut events = Vec::new();
    let mut start = 0usize;
    while let Some(relative) = buffer[start..].iter().position(|&byte| byte == b'\n') {
        let line_end = start + relative;
        let mut line = &buffer[start..line_end];
        if line.last() == Some(&b'\r') {
            line = &line[..line.len() - 1];
        }
        if let Some(data) = line.strip_prefix(b"data:") {
            let data = String::from_utf8_lossy(data);
            let data = data.trim();
            if !data.is_empty() {
                if let Ok(payload) = serde_json::from_str::<Value>(data) {
                    events.push(payload);
                }
            }
        }
        start = line_end + 1;
    }
    if start > 0 {
        buffer.drain(..start);
    }
    events
}

async fn run_sse_loop(
    events: EventEmitter, client: reqwest::Client, port: u16, password: String,
    permissions: Arc<Mutex<HashMap<String, AgentPermission>>>,
) {
    let url = format!("http://127.0.0.1:{port}/api/event");
    let mut backoff = Duration::from_secs(1);
    let mut connected_once = false;

    loop {
        let response = client
            .get(&url)
            .basic_auth(APP_SERVER_USER, Some(&password))
            .send()
            .await;

        match response {
            Ok(mut response) if response.status().is_success() => {
                backoff = Duration::from_secs(1);
                if connected_once {
                    let _ = events.emit("agent://resync", json!({}));
                }
                connected_once = true;
                let mut buffer: Vec<u8> = Vec::new();
                while let Ok(Some(chunk)) = response.chunk().await {
                    buffer.extend_from_slice(&chunk);
                    for payload in drain_sse_events(&mut buffer) {
                        handle_agent_event(&events, &permissions, &payload).await;
                    }
                    if buffer.len() > SSE_MAX_BUFFER_BYTES {
                        warn!("OpenCode event stream buffer exceeded limit, reconnecting");
                        break;
                    }
                }
            }
            Ok(response) => {
                debug!("OpenCode event stream returned {}", response.status());
            }
            Err(error) => {
                debug!("OpenCode event stream disconnected: {error}");
            }
        }

        tokio::time::sleep(backoff).await;
        backoff = (backoff * 2).min(SSE_MAX_BACKOFF);
    }
}

async fn handle_agent_event(
    events: &EventEmitter, permissions: &Arc<Mutex<HashMap<String, AgentPermission>>>, payload: &Value,
) {
    let event_type = payload
        .get("type")
        .and_then(Value::as_str)
        .unwrap_or_default();

    if event_type == "permission.asked" {
        let data = payload.get("data").unwrap_or(payload);
        if let Some(permission) = AgentPermission::from_value(data) {
            permissions
                .lock()
                .await
                .insert(permission.id.clone(), permission.clone());
            let _ = events.emit("agent://permission", &permission);
        }
    } else if event_type.starts_with("permission.") {
        let data = payload.get("data").unwrap_or(payload);
        if let Some(request_id) = data
            .get("requestID")
            .or_else(|| data.get("requestId"))
            .or_else(|| data.get("id"))
            .and_then(Value::as_str)
        {
            let removed = permissions.lock().await.remove(request_id).is_some();
            if removed {
                let _ = events.emit(
                    "agent://permission-resolved",
                    json!({ "requestId": request_id }),
                );
            }
        }
    }

    let _ = events.emit("agent://event", payload);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn permission_parses_api_payload() {
        let payload = json!({
            "id": "per_1",
            "sessionID": "ses_1",
            "action": "edit",
            "resources": ["src/main.rs"],
            "message": "Allow edit?"
        });
        let permission = AgentPermission::from_value(&payload).expect("permission should parse");
        assert_eq!(permission.id, "per_1");
        assert_eq!(permission.session_id, "ses_1");
        assert_eq!(permission.action, "edit");
        assert_eq!(permission.resources, vec!["src/main.rs".to_string()]);
    }

    #[test]
    fn permission_requires_id_and_session() {
        let payload = json!({ "id": "per_1", "action": "edit" });
        assert!(AgentPermission::from_value(&payload).is_none());
    }

    #[test]
    fn sse_buffer_parses_complete_lines_and_keeps_partial() {
        let mut buffer = b": heartbeat\ndata: {\"type\":\"server.connected\",\"data\":{}}\ndata: {\"type\":\"partial".to_vec();
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["type"], "server.connected");
        assert_eq!(String::from_utf8_lossy(&buffer), "data: {\"type\":\"partial");

        buffer.extend_from_slice(b"\",\"data\":{}}\n");
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["type"], "partial");
        assert!(buffer.is_empty());
    }

    #[test]
    fn sse_buffer_handles_utf8_split_across_chunks() {
        let payload = "data: {\"type\":\"message\",\"data\":{\"text\":\"سلام\"}}\n";
        let bytes = payload.as_bytes();
        let first = bytes.iter().position(|&b| b >= 0x80).unwrap() + 1;
        let mut buffer = bytes[..first].to_vec();
        assert!(drain_sse_events(&mut buffer).is_empty());
        buffer.extend_from_slice(&bytes[first..]);
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["data"]["text"], "سلام");
        assert!(buffer.is_empty());
    }

    #[test]
    fn sse_buffer_ignores_invalid_json_and_blank_data() {
        let mut buffer = b"data: not-json\ndata:   \ndata: {\"ok\":true}\r\n".to_vec();
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["ok"], true);
        assert!(buffer.is_empty());
    }

    #[test]
    fn parse_version_handles_prefixes_and_suffixes() {
        assert_eq!(parse_version("2.6.4"), Some((2, 6, 4)));
        assert_eq!(parse_version("v2.6.4"), Some((2, 6, 4)));
        assert_eq!(parse_version("opencode 2.6.4-beta.1"), Some((2, 6, 4)));
        assert_eq!(parse_version("2.7"), Some((2, 7, 0)));
        assert_eq!(parse_version("unknown"), None);
    }

    #[test]
    fn validate_version_enforces_minimum_and_major() {
        assert!(validate_version("2.6.0").is_ok());
        assert!(validate_version("v2.6.4").is_ok());
        assert!(validate_version("2.5.9").is_err());
        assert!(validate_version("1.9.0").is_err());
        assert!(validate_version("3.0.0").is_err());
        assert!(validate_version("not-a-version").is_err());
    }

    #[test]
    fn restart_backoff_grows_and_is_bounded() {
        assert_eq!(restart_backoff(1), Duration::from_secs(2));
        assert_eq!(restart_backoff(2), Duration::from_secs(4));
        assert_eq!(restart_backoff(3), Duration::from_secs(8));
        assert_eq!(restart_backoff(4), Duration::from_secs(16));
        assert_eq!(restart_backoff(10), Duration::from_secs(16));
    }
}
