use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::Arc;
use std::time::Duration;
use tauri::{AppHandle, Emitter};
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
const SUPPORTED_MAJOR_VERSION: u64 = 2;
const MIN_OPENCODE_VERSION: (u64, u64, u64) = (2, 6, 0);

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
    version: Option<String>,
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
    app: AppHandle,
    inner: Arc<Mutex<AgentInner>>,
    permissions: Arc<Mutex<HashMap<String, AgentPermission>>>,
    client: reqwest::Client,
    start_lock: Arc<Mutex<()>>,
}

impl AgentManager {
    pub fn new(app: AppHandle) -> Self {
        Self {
            app,
            inner: Arc::new(Mutex::new(AgentInner {
                process: None,
                status: AgentStatus::default(),
                sse_handle: None,
                generation: 0,
                restart_attempts: 0,
            })),
            permissions: Arc::new(Mutex::new(HashMap::new())),
            client: reqwest::Client::new(),
            start_lock: Arc::new(Mutex::new(())),
        }
    }

    pub async fn status(&self) -> AgentStatus {
        self.inner.lock().await.status.clone()
    }

    async fn set_status(&self, status: AgentStatus) -> AgentStatus {
        {
            let mut inner = self.inner.lock().await;
            inner.status = status.clone();
        }
        let _ = self.app.emit("agent://status", &status);
        status
    }

    pub async fn detect(&self, binary_path: Option<String>) -> AgentDetection {
        let binary = match resolve_binary(binary_path.as_deref()) {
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
        match version_output(&binary).await {
            Ok(version) => match validate_version(&version) {
                Ok(()) => AgentDetection {
                    available: true,
                    binary: Some(binary_text),
                    version: Some(version),
                    error: None,
                },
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
        let _ = self.app.emit("agent://status", &status);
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

        let binary = match resolve_binary(binary_path.as_deref()) {
            Ok(Some(binary)) => binary,
            Ok(None) => {
                let message = "OpenCode binary not found. Install opencode or set its path in Settings > Agent.".to_string();
                self.set_status_if_current(
                    generation,
                    AgentStatus {
                        state: "error".to_string(),
                        error: Some(message.clone()),
                        workspace: workspace.clone(),
                        ..AgentStatus::default()
                    },
                )
                .await;
                return Err(message);
            }
            Err(message) => {
                self.set_status_if_current(
                    generation,
                    AgentStatus {
                        state: "error".to_string(),
                        error: Some(message.clone()),
                        workspace: workspace.clone(),
                        ..AgentStatus::default()
                    },
                )
                .await;
                return Err(message);
            }
        };

        let binary_text = binary.to_string_lossy().to_string();
        let binary_version = match version_output(&binary).await {
            Ok(version) => match validate_version(&version) {
                Ok(()) => Some(version),
                Err(message) => {
                    self.set_status_if_current(
                        generation,
                        AgentStatus {
                            state: "error".to_string(),
                            binary: Some(binary_text.clone()),
                            version: Some(version),
                            workspace: workspace.clone(),
                            error: Some(message.clone()),
                            ..AgentStatus::default()
                        },
                    )
                    .await;
                    return Err(message);
                }
            },
            Err(message) => {
                self.set_status_if_current(
                    generation,
                    AgentStatus {
                        state: "error".to_string(),
                        binary: Some(binary_text.clone()),
                        workspace: workspace.clone(),
                        error: Some(message.clone()),
                        ..AgentStatus::default()
                    },
                )
                .await;
                return Err(message);
            }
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
                    AgentStatus {
                        state: "error".to_string(),
                        binary: Some(binary_text.clone()),
                        workspace: workspace.clone(),
                        error: Some(message.clone()),
                        ..AgentStatus::default()
                    },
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

        let mut child = match command.spawn() {
            Ok(child) => child,
            Err(error) => {
                let message = format!("Failed to start OpenCode: {error}");
                self.set_status_if_current(
                    generation,
                    AgentStatus {
                        state: "error".to_string(),
                        binary: Some(binary_text.clone()),
                        workspace: workspace.clone(),
                        error: Some(message.clone()),
                        ..AgentStatus::default()
                    },
                )
                .await;
                return Err(message);
            }
        };

        if let Some(stdout) = child.stdout.take() {
            let app = self.app.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stdout).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    info!("[opencode stdout] {line}");
                    let _ = app.emit(
                        "agent://log",
                        json!({ "stream": "stdout", "line": line }),
                    );
                }
            });
        }
        if let Some(stderr) = child.stderr.take() {
            let app = self.app.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    warn!("[opencode stderr] {line}");
                    let _ = app.emit(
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
                    AgentStatus {
                        state: "error".to_string(),
                        binary: Some(binary_text.clone()),
                        workspace: workspace.clone(),
                        error: Some(message.clone()),
                        ..AgentStatus::default()
                    },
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
                    AgentStatus {
                        state: "error".to_string(),
                        binary: Some(binary_text.clone()),
                        workspace: workspace.clone(),
                        error: Some(message.clone()),
                        ..AgentStatus::default()
                    },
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
                AgentStatus {
                    state: "error".to_string(),
                    binary: Some(binary_text.clone()),
                    version: binary_version,
                    workspace: workspace.clone(),
                    error: Some(message.clone()),
                    ..AgentStatus::default()
                },
            )
            .await;
            return Err(message);
        };
        if let Err(message) = validate_version(&server_version) {
            let _ = child.kill().await;
            self.set_status_if_current(
                generation,
                AgentStatus {
                    state: "error".to_string(),
                    binary: Some(binary_text.clone()),
                    version: Some(server_version),
                    workspace: workspace.clone(),
                    error: Some(message.clone()),
                    ..AgentStatus::default()
                },
            )
            .await;
            return Err(message);
        }
        if let Err(message) = probe_protocol(&self.client, port, &password).await {
            let _ = child.kill().await;
            self.set_status_if_current(
                generation,
                AgentStatus {
                    state: "error".to_string(),
                    binary: Some(binary_text.clone()),
                    version: Some(server_version),
                    workspace: workspace.clone(),
                    error: Some(message.clone()),
                    ..AgentStatus::default()
                },
            )
            .await;
            return Err(message);
        }

        let sse_handle = tokio::spawn(run_sse_loop(
            self.app.clone(),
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
                version: status.version.clone(),
            });
            inner.status = status.clone();
            if !auto_restart {
                inner.restart_attempts = 0;
            }
        }

        self.permissions.lock().await.clear();
        let _ = self.app.emit("agent://status", &status);
        info!("OpenCode server ready on 127.0.0.1:{port}");
        Ok((status, Some(generation)))
    }

    pub async fn stop_server(&self) -> Result<AgentStatus, String> {
        let mut inner = self.inner.lock().await;
        inner.generation = inner.generation.wrapping_add(1);
        inner.restart_attempts = 0;
        if let Some(handle) = inner.sse_handle.take() {
            handle.abort();
        }
        if let Some(mut process) = inner.process.take() {
            if let Err(error) = process.child.kill().await {
                debug!("OpenCode process already stopped: {error}");
            }
            let _ = process.child.wait().await;
        }
        let status = AgentStatus::default();
        inner.status = status.clone();
        drop(inner);
        self.permissions.lock().await.clear();
        let _ = self.app.emit("agent://status", &status);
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

    pub async fn list_sessions(&self) -> Result<Value, String> {
        self.api_request(reqwest::Method::GET, "/api/session", None).await
    }

    pub async fn create_session(
        &self, title: Option<String>, agent: Option<String>,
    ) -> Result<Value, String> {
        let mut body = serde_json::Map::new();
        if let Some(title) = title {
            body.insert("title".to_string(), Value::String(title));
        }
        if let Some(agent) = agent {
            body.insert("agent".to_string(), Value::String(agent));
        }
        self.api_request(
            reqwest::Method::POST,
            "/api/session",
            Some(Value::Object(body)),
        )
        .await
    }

    pub async fn get_messages(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::GET,
            &format!("/api/session/{session_id}/message"),
            None,
        )
        .await
    }

    pub async fn send_prompt(&self, session_id: &str, text: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/prompt"),
            Some(json!({ "text": text })),
        )
        .await
    }

    pub async fn set_session_agent(
        &self, session_id: &str, agent: &str,
    ) -> Result<Value, String> {
        if !matches!(agent, "build" | "plan") {
            return Err(format!("Invalid agent mode: {agent}"));
        }
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/agent"),
            Some(json!({ "agent": agent })),
        )
        .await
    }

    pub async fn abort_session(&self, session_id: &str) -> Result<Value, String> {
        self.api_request(
            reqwest::Method::POST,
            &format!("/api/session/{session_id}/abort"),
            Some(json!({})),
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

        self.permissions.lock().await.remove(request_id);
        let _ = self.app.emit(
            "agent://permission-resolved",
            json!({ "requestId": request_id }),
        );
        Ok(result)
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

fn resolve_binary(configured: Option<&str>) -> Result<Option<PathBuf>, String> {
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
    Ok(find_binary())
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

fn find_binary() -> Option<PathBuf> {
    if let Ok(configured) = std::env::var("OPENCODE_BINARY") {
        let trimmed = configured.trim();
        if !trimmed.is_empty() {
            let path = normalize_configured_path(trimmed);
            if path.is_file() {
                return Some(path);
            }
        }
    }

    let mut directories: Vec<PathBuf> = std::env::var_os("PATH")
        .map(|value| std::env::split_paths(&value).collect())
        .unwrap_or_default();

    if let Ok(home) = std::env::var("HOME") {
        directories.push(PathBuf::from(home).join(".opencode/bin"));
    }
    if let Some(home) = std::env::var_os("USERPROFILE") {
        directories.push(PathBuf::from(home).join(".opencode").join("bin"));
    }
    directories.push(PathBuf::from("/usr/local/bin"));
    directories.push(PathBuf::from("/usr/bin"));

    directories
        .into_iter()
        .flat_map(|directory| {
            let names: &[&str] = if cfg!(windows) {
                &["opencode.exe", "opencode.cmd", "opencode.bat", "opencode"]
            } else {
                &["opencode"]
            };
            names
                .iter()
                .map(move |name| directory.join(name))
                .collect::<Vec<_>>()
        })
        .find(|candidate| candidate.is_file())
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
        let previous = &inner.status;
        inner.status = AgentStatus {
            state: "error".to_string(),
            binary: previous.binary.clone(),
            version: previous.version.clone(),
            workspace: workspace.clone(),
            port: None,
            error: Some(error),
        };
        let status = inner.status.clone();
        drop(inner);
        manager.permissions.lock().await.clear();
        let _ = manager.app.emit("agent://status", &status);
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

fn drain_sse_events(buffer: &mut String) -> Vec<Value> {
    let mut events = Vec::new();
    while let Some(index) = buffer.find('\n') {
        let line = buffer[..index].trim_end_matches('\r').to_string();
        buffer.drain(..=index);
        let Some(data) = line.strip_prefix("data:") else {
            continue;
        };
        let data = data.trim();
        if data.is_empty() {
            continue;
        }
        if let Ok(payload) = serde_json::from_str::<Value>(data) {
            events.push(payload);
        }
    }
    events
}

async fn run_sse_loop(
    app: AppHandle, port: u16, password: String,
    permissions: Arc<Mutex<HashMap<String, AgentPermission>>>,
) {
    let client = reqwest::Client::new();
    let url = format!("http://127.0.0.1:{port}/api/event");
    let mut backoff = Duration::from_secs(1);

    loop {
        let response = client
            .get(&url)
            .basic_auth(APP_SERVER_USER, Some(&password))
            .send()
            .await;

        match response {
            Ok(mut response) if response.status().is_success() => {
                backoff = Duration::from_secs(1);
                let mut buffer = String::new();
                while let Ok(Some(chunk)) = response.chunk().await {
                    buffer.push_str(&String::from_utf8_lossy(&chunk));
                    for payload in drain_sse_events(&mut buffer) {
                        handle_agent_event(&app, &permissions, &payload).await;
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
    app: &AppHandle, permissions: &Arc<Mutex<HashMap<String, AgentPermission>>>, payload: &Value,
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
            let _ = app.emit("agent://permission", &permission);
        }
    } else if event_type.starts_with("permission.") {
        let data = payload.get("data").unwrap_or(payload);
        if let Some(request_id) = data
            .get("requestID")
            .or_else(|| data.get("requestId"))
            .or_else(|| data.get("id"))
            .and_then(Value::as_str)
        {
            permissions.lock().await.remove(request_id);
            let _ = app.emit(
                "agent://permission-resolved",
                json!({ "requestId": request_id }),
            );
        }
    }

    let _ = app.emit("agent://event", payload);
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
        let mut buffer = String::from(
            ": heartbeat\ndata: {\"type\":\"server.connected\",\"data\":{}}\ndata: {\"type\":\"partial",
        );
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["type"], "server.connected");
        assert_eq!(buffer, "data: {\"type\":\"partial");

        buffer.push_str("\",\"data\":{}}\n");
        let events = drain_sse_events(&mut buffer);
        assert_eq!(events.len(), 1);
        assert_eq!(events[0]["type"], "partial");
        assert!(buffer.is_empty());
    }

    #[test]
    fn sse_buffer_ignores_invalid_json_and_blank_data() {
        let mut buffer = String::from("data: not-json\ndata:   \ndata: {\"ok\":true}\r\n");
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
