use super::{SessionEvent, SessionManager, TextEditPayload};
use crate::commands::{
    CommandInfo, CommandRegistry, DebugAdapterDescriptorFactory, DebugConfigurationProvider,
    DebugConfigurationRegistry, LanguageFeaturesRegistry,
};
use mrcode_dap::{DebugAdapterPool, DebugManager, DebugState};
use mrcode_extension_host::IncomingRequestHandler;
use mrcode_extension_host::PathValidator;
use mrcode_terminal::{TerminalManager, TerminalOptions};
use serde_json::{json, Map, Value};
use std::collections::HashMap;
use std::fs;
use std::io;
use std::path::PathBuf;
use std::process::{Command, Stdio};
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::path::BaseDirectory;
use tauri::{Emitter, Manager};
use tokio::sync::oneshot;
use tokio::time::{sleep, Duration};
use tracing::{debug, error, info, warn};
use uuid::Uuid;

/// Maximum age for a pending request before it's considered stale (5 minutes).
const STALE_REQUEST_TIMEOUT_SECS: u64 = 300;

/// Maximum time a blocking file I/O operation is allowed to run.
/// Prevents hung filesystems (NFS, FUSE) from blocking a tokio worker thread
/// indefinitely.
pub(super) const FILE_IO_TIMEOUT_SECS: u64 = 30;

/// Remove orphaned mrcode-*.sock files from /tmp that belong to previous sessions.
pub fn cleanup_stale_sockets() {
    #[cfg(target_family = "unix")]
    {
        use std::os::unix::net::UnixStream;
        let socket_dir = std::path::Path::new("/tmp");
        let mut cleaned = 0;
        if let Ok(entries) = fs::read_dir(socket_dir) {
            for entry in entries.flatten() {
                let name = entry.file_name();
                let name_str = name.to_string_lossy();
                if name_str.starts_with("mrcode-") && name_str.ends_with(".sock") {
                    let path = entry.path();
                    match UnixStream::connect(&path) {
                        Ok(_) => continue,
                        Err(e)
                            if matches!(
                                e.kind(),
                                io::ErrorKind::ConnectionRefused | io::ErrorKind::NotFound
                            ) =>
                        {
                            if let Err(e) = fs::remove_file(&path) {
                                warn!("Failed to remove stale socket {:?}: {}", path, e);
                            } else {
                                cleaned += 1;
                            }
                        }
                        Err(_) => continue,
                    }
                }
            }
        }
        if cleaned > 0 {
            info!("Cleaned up {} stale IPC socket(s)", cleaned);
        }
    }
}

fn uri_scheme(value: &str) -> Option<String> {
    if value.len() >= 2 && value.as_bytes()[1] == b':' && value.as_bytes()[0].is_ascii_alphabetic() && value.len() == 2 || (value.len() >= 3 && value.as_bytes()[1] == b':' && matches!(value.as_bytes()[2], b'/' | b'\\')) {
        return None;
    }
    let colon = value.find(':')?;
    let scheme = &value[..colon];
    if scheme.is_empty()
        || !scheme.chars().all(|character| character.is_ascii_alphanumeric() || matches!(character, '+' | '-' | '.'))
    {
        return None;
    }
    if value[..colon].chars().all(|character| character.is_ascii_alphabetic()) && colon == 1 {
        return None;
    }
    Some(scheme.to_ascii_lowercase())
}

fn classify_io_error(error: &io::Error) -> &'static str {
    match error.kind() {
        io::ErrorKind::NotFound => "EntryNotFound",
        io::ErrorKind::PermissionDenied => "NoPermissions",
        io::ErrorKind::AlreadyExists => "EntryExists",
        io::ErrorKind::IsADirectory => "EntryIsADirectory",
        io::ErrorKind::NotADirectory => "EntryNotADirectory",
        _ => "Unavailable",
    }
}

fn fs_error(code: &str, message: &str) -> String {
    format!("{}: {}", code, message)
}

pub(crate) fn open_external_target(target: &str) -> Result<(), String> {
    #[cfg(target_os = "linux")]
    let mut command = {
        let mut command = Command::new("xdg-open");
        command.arg(target);
        command
    };
    #[cfg(target_os = "macos")]
    let mut command = {
        let mut command = Command::new("open");
        command.arg(target);
        command
    };
    #[cfg(target_os = "windows")]
    let mut command = {
        let mut command = Command::new("cmd");
        command.args(["/C", "start", "", target]);
        command
    };
    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = target;
        return Err("Opening external URIs is not supported on this platform".to_string());
    }
    command
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map(|_| ())
        .map_err(|e| format!("Failed to open external target: {}", e))
}

async fn purge_stale_requests<T>(
    pending: &tokio::sync::RwLock<HashMap<String, (oneshot::Sender<T>, tokio::time::Instant)>>,
    cutoff: tokio::time::Instant,
) -> usize {
    let mut map = pending.write().await;
    let before = map.len();
    map.retain(|_, (_, created)| *created > cutoff);
    before - map.len()
}

fn apply_environment_mutations(target: &mut HashMap<String, String>, entries: Option<&Value>) {
    let Some(Value::Array(items)) = entries else {
        return;
    };
    for item in items {
        let Some(pair) = item.as_array() else {
            continue;
        };
        let Some(name) = pair.first().and_then(|value| value.as_str()) else {
            continue;
        };
        let Some(mutator) = pair.get(1) else {
            continue;
        };
        let kind = mutator.get("type").and_then(|value| value.as_u64()).unwrap_or(1);
        let Some(value) = mutator.get("value").and_then(|value| value.as_str()) else {
            continue;
        };
        match kind {
            2 => {
                let existing = target
                    .get(name)
                    .cloned()
                    .or_else(|| std::env::var(name).ok())
                    .unwrap_or_default();
                target.insert(name.to_string(), format!("{}{}", existing, value));
            }
            3 => {
                let existing = target
                    .get(name)
                    .cloned()
                    .or_else(|| std::env::var(name).ok())
                    .unwrap_or_default();
                target.insert(name.to_string(), format!("{}{}", value, existing));
            }
            _ => {
                target.insert(name.to_string(), value.to_string());
            }
        }
    }
}

impl SessionManager {
    /// Spawn a background task that periodically removes stale pending requests.
    ///
    /// If the frontend doesn't respond to a pending request within the timeout
    /// (5 minutes by default), the oneshot::Sender is dropped, causing the
    /// Receiver to get a RecvError. This prevents memory leaks from orphaned
    /// pending requests when the frontend disconnects or hangs.
    pub fn start_pending_request_cleanup(&self) {
        let pending_message = Arc::clone(&self.pending_message_requests);
        let pending_quick_pick = Arc::clone(&self.pending_quick_pick_requests);
        let pending_execute_cmd = Arc::clone(&self.pending_execute_command_requests);
        let pending_input = Arc::clone(&self.pending_input_requests);
        let shutdown = Arc::clone(&self.shutdown_notify);

        tokio::spawn(async move {
            let interval = Duration::from_secs(60);
            let max_age = Duration::from_secs(STALE_REQUEST_TIMEOUT_SECS);
            loop {
                tokio::select! {
                    _ = sleep(interval) => {}
                    _ = shutdown.notified() => break,
                }

                let cutoff = tokio::time::Instant::now() - max_age;

                let purged = purge_stale_requests(&pending_message, cutoff).await;
                if purged > 0 {
                    warn!("Cleaned up {} stale pending message request(s)", purged);
                }

                let purged = purge_stale_requests(&pending_quick_pick, cutoff).await;
                if purged > 0 {
                    warn!("Cleaned up {} stale pending quick pick request(s)", purged);
                }

                let purged = purge_stale_requests(&pending_execute_cmd, cutoff).await;
                if purged > 0 {
                    warn!("Cleaned up {} stale pending execute command request(s)", purged);
                }

                let purged = purge_stale_requests(&pending_input, cutoff).await;
                if purged > 0 {
                    warn!("Cleaned up {} stale pending input request(s)", purged);
                }
            }
        });
    }

    /// Start the Extension Host with bidirectional NNG IPC
    pub(super) async fn start_extension_host(&self) -> Result<(), String> {
        {
            let mut manager = self.extension_host.lock().await;
            manager.check_and_update_state();
            if manager.state() == mrcode_extension_host::ExtensionHostState::Running {
                if self.ipc_manager.is_connected("main").await {
                    debug!("[SessionManager] Extension Host already running, skipping");
                    return Ok(());
                }
                warn!("[SessionManager] Extension Host marked running but IPC is disconnected; restarting");
                let _ = manager.stop();
            }
        }

        let session_id = Uuid::new_v4();
        let outgoing_socket = Self::build_ipc_url("ext-out", &session_id)?;
        let incoming_socket = Self::build_ipc_url("ext-in", &session_id)?;

        let session_manager = self.clone_for_handler();
        let handler: IncomingRequestHandler =
            Arc::new(move |msg_type: String, payload: serde_json::Value| {
                let sm = session_manager.clone();
                Box::pin(async move { sm.handle_incoming_request(&msg_type, payload).await })
            });

        self.ipc_manager.setup_incoming("main", &incoming_socket, handler).await?;

        let extension_host_main = self.resolve_extension_host_entry()?;
        let extension_host_main_str = extension_host_main.to_string_lossy().to_string();

        {
            let mut entry = self.extension_host_entry.write().await;
            *entry = Some(extension_host_main_str.clone());
        }

        let mut manager = self.extension_host.lock().await;
        manager.start(&extension_host_main_str, &outgoing_socket, &incoming_socket)?;
        drop(manager);

        {
            let mut outgoing = self.outgoing_socket.write().await;
            *outgoing = Some(outgoing_socket.clone());
        }
        {
            let mut incoming = self.incoming_socket.write().await;
            *incoming = Some(incoming_socket.clone());
        }

        if let Err(err) = self.ipc_manager.connect_outgoing("main", &outgoing_socket).await {
            let mut manager = self.extension_host.lock().await;
            let _ = manager.stop();
            return Err(err);
        }

        info!("[SessionManager] Extension Host started successfully");
        Ok(())
    }

    pub async fn is_extension_host_running(&self) -> bool {
        let mut manager = self.extension_host.lock().await;
        manager.check_and_update_state();
        manager.state() == mrcode_extension_host::ExtensionHostState::Running
    }

    pub async fn ensure_extension_host_running(&self) -> Result<(), String> {
        if !self.is_extension_host_running().await
            || !self.ipc_manager.is_connected("main").await
        {
            let _guard = self.extension_host_start_lock.lock().await;
            if !self.is_extension_host_running().await
                || !self.ipc_manager.is_connected("main").await
            {
                info!("Starting Extension Host on demand...");
                self.start_extension_host().await?;
                match tokio::time::timeout(
                    Duration::from_secs(30),
                    self.extension_host_ready.notified(),
                )
                .await
                {
                    Ok(_) => info!("Extension host is ready"),
                    Err(_) => {
                        return Err("Extension host failed to start within timeout".to_string());
                    }
                }
            }
        }
        Ok(())
    }

    pub async fn ensure_extension_host_started(&self) -> Result<(), String> {
        self.ensure_extension_host_running().await?;

        if self.auto_start_loaded.load(Ordering::SeqCst) {
            return Ok(());
        }

        let _guard = self.auto_start_lock.lock().await;
        if self.auto_start_loaded.load(Ordering::SeqCst) {
            return Ok(());
        }

        self.load_auto_start_extensions().await?;
        self.auto_start_loaded.store(true, Ordering::SeqCst);
        Ok(())
    }

    pub async fn request_extension_host(
        &self, msg_type: &str, payload: Value,
    ) -> Result<Value, String> {
        self.ensure_extension_host_started().await?;
        self.ipc_manager.request("main", msg_type, payload).await
    }

    /// Clone for handler callback
    pub fn clone_for_handler(&self) -> Arc<Self> {
        Arc::new(Self {
            app_handle: self.app_handle.clone(),
            state: Arc::clone(&self.state),
            extension_host: Arc::clone(&self.extension_host),
            ipc_manager: Arc::clone(&self.ipc_manager),
            lsp_pool: Arc::clone(&self.lsp_pool),
            debug_pool: Arc::clone(&self.debug_pool),
            app_dirs: self.app_dirs.clone(),
            command_map: Arc::clone(&self.command_map),
            status_bar_items: Arc::clone(&self.status_bar_items),
            pending_message_requests: Arc::clone(&self.pending_message_requests),
            pending_quick_pick_requests: Arc::clone(&self.pending_quick_pick_requests),
            pending_execute_command_requests: Arc::clone(&self.pending_execute_command_requests),
            pending_input_requests: Arc::clone(&self.pending_input_requests),
            status_messages: Arc::clone(&self.status_messages),
            output_channels: Arc::clone(&self.output_channels),
            active_output_channel: Arc::clone(&self.active_output_channel),
            configuration: Arc::clone(&self.configuration),
            document_versions: Arc::clone(&self.document_versions),
            open_documents: Arc::clone(&self.open_documents),
            active_editor: Arc::clone(&self.active_editor),
            editor_decorations: Arc::clone(&self.editor_decorations),
            decoration_types: Arc::clone(&self.decoration_types),
            extension_watchers: Arc::clone(&self.extension_watchers),
            workspace_configurations: Arc::clone(&self.workspace_configurations),
            file_decoration_providers: Arc::clone(&self.file_decoration_providers),
            file_decorations: Arc::clone(&self.file_decorations),
            file_decorations_by_uri: Arc::clone(&self.file_decorations_by_uri),
            extension_host_ready: Arc::clone(&self.extension_host_ready),
            shutdown_notify: Arc::clone(&self.shutdown_notify),
            shutdown_once: Arc::clone(&self.shutdown_once),
            initialized: Arc::clone(&self.initialized),
            lifecycle: Arc::clone(&self.lifecycle),
            secrets: Arc::clone(&self.secrets),
            path_validator: Arc::clone(&self.path_validator),
            outgoing_socket: Arc::clone(&self.outgoing_socket),
            incoming_socket: Arc::clone(&self.incoming_socket),
            extension_host_entry: Arc::clone(&self.extension_host_entry),
            extension_host_start_lock: Arc::clone(&self.extension_host_start_lock),
            auto_start_loaded: Arc::clone(&self.auto_start_loaded),
            auto_start_lock: Arc::clone(&self.auto_start_lock),
            webview_views: Arc::clone(&self.webview_views),
            webview_panels: Arc::clone(&self.webview_panels),
            extension_terminals: Arc::clone(&self.extension_terminals),
            extension_env_collections: Arc::clone(&self.extension_env_collections),
        })
    }

    fn resolve_extension_host_entry(&self) -> Result<PathBuf, String> {
        let mut candidates: Vec<PathBuf> = Vec::new();
        let resolver = self.app_handle.path();

        if let Ok(path) = resolver.resolve("extension-host/dist/main.js", BaseDirectory::Resource) {
            candidates.push(path);
        }

        if let Ok(path) = resolver.resolve("extension-host/main.js", BaseDirectory::Resource) {
            candidates.push(path);
        }

        if let Ok(path) = resolver.resolve("_up_/extension-host/dist/main.js", BaseDirectory::Resource) {
            candidates.push(path);
        }

        if let Some(parent_dir) = self.app_dirs.extensions_dir.parent() {
            candidates.push(parent_dir.join("extension-host/dist/main.js"));
            candidates.push(parent_dir.join("extension-host/main.js"));
        }

        if let Ok(cwd) = std::env::current_dir() {
            candidates.push(cwd.join("extension-host/dist/main.js"));
            candidates.push(cwd.join("extension-host/main.js"));
            let mut dir = cwd.as_path();
            for _ in 0..5 {
                if let Some(parent) = dir.parent() {
                    candidates.push(parent.join("extension-host/dist/main.js"));
                    candidates.push(parent.join("extension-host/main.js"));
                    dir = parent;
                } else {
                    break;
                }
            }
        }

        if let Ok(exe_path) = std::env::current_exe() {
            let mut dir = exe_path.as_path();
            for _ in 0..6 {
                if let Some(parent) = dir.parent() {
                    candidates.push(parent.join("extension-host/dist/main.js"));
                    dir = parent;
                } else {
                    break;
                }
            }
        }

        for candidate in &candidates {
            if candidate.exists() {
                debug!("[SessionManager] Resolved extension host entry to {:?}", candidate);
                return Ok(candidate.clone());
            }
        }

        error!(
            "[SessionManager] Extension host entry not found. Checked {} candidates",
            candidates.len()
        );
        Err("Unable to locate extension host entry point".to_string())
    }

    fn build_ipc_url(kind: &str, session_id: &Uuid) -> Result<String, String> {
        #[cfg(target_family = "unix")]
        {
            let socket_dir = std::path::Path::new("/tmp");
            let socket_path = socket_dir.join(format!("mrcode-{}-{}.sock", kind, session_id));
            if socket_path.exists() {
                if let Err(err) = fs::remove_file(&socket_path) {
                    warn!(
                        "[SessionManager] Failed to remove stale socket {:?}: {}",
                        socket_path, err
                    );
                }
            }
            return Ok(format!("ipc://{}", socket_path.to_string_lossy()));
        }

        #[cfg(target_family = "windows")]
        {
            return Ok(format!(r"\\.\pipe\mrcode-{}-{}", kind, session_id));
        }

        #[allow(unreachable_code)]
        {
            Err("Unsupported platform for IPC".to_string())
        }
    }

    /// Handle incoming requests from Extension Host
    ///
    /// Pending request lifecycle:
    ///   1. Request ID generated (UUID)
    ///   2. oneshot::Sender inserted into pending map (under write lock)
    ///   3. Event emitted to frontend (UI prompt shown)
    ///   4. User interacts with UI, frontend calls resolve_* IPC command
    ///   5. resolve_* removes Sender from map, sends value through channel
    ///   6. Original awaiter receives value
    ///
    /// Failure modes:
    ///   - Frontend disconnects: Sender stays in map forever (memory leak).
    ///     TODO: Add periodic cleanup of stale pending requests (>5 min).
    ///   - Frontend sends response for unknown ID: logged and ignored.
    ///   - Two responses for same ID: second one finds no Sender, logged.
    ///   - Session shutdown during pending: Senders dropped, Receivers get RecvError.
    async fn handle_incoming_request(
        &self, msg_type: &str, payload: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        debug!("[SessionManager] Handling incoming request: {}", msg_type);

        // Guard: reject requests if session is not ready.
        // During initialization, the extension host may send "extension-host-ready"
        // which must be allowed through. All other requests require Ready state.
        // This prevents race conditions where requests arrive before state is
        // fully initialized (e.g., extensions loaded, commands registered).
        //
        // We also allow requests during Initializing for bootstrap messages
        // (extension-host-ready, get-extensions-dir, get-extension-storage)
        // that are part of the initialization handshake.
        // TODO: Replace with manager.state() check once ExtensionHostState enum is available
        // (see src-tauri/src/extension_host/manager.rs for the new state machine)
        {
            let current = *self.lifecycle.read().await;
            let is_bootstrap_message = matches!(
                msg_type,
                "extension-host-ready"
                    | "get-extensions-dir"
                    | "get-enabled-extensions"
                    | "get-extension-storage"
            );
            if !is_bootstrap_message
                && !matches!(
                    current,
                    super::SessionLifecycle::Ready | super::SessionLifecycle::Initializing
                )
            {
                return Err(format!(
                    "Session not ready (current state: {:?}), rejecting request: {}",
                    current, msg_type
                ));
            }
        }

        if let Some(result) = self.handle_webview_incoming(msg_type, payload.clone()).await {
            return result;
        }

        match msg_type {
            "extension-host-ready" => {
                info!("[SessionManager] Extension host ready signal received");
                self.extension_host_ready.notify_one();
                Ok(json!({"success": true}))
            }
            "get-extensions-dir" => {
                let extensions_dir = self
                    .app_dirs
                    .extensions_dir
                    .canonicalize()
                    .unwrap_or_else(|_| self.app_dirs.extensions_dir.clone());
                debug!("[SessionManager] Extensions directory: {:?}", extensions_dir);
                Ok(json!(extensions_dir.to_string_lossy().to_string()))
            }
            "get-enabled-extensions" => {
                let state = self.state.read().await;
                let ids: Vec<String> = state
                    .installed_extensions
                    .iter()
                    .filter(|ext| ext.enabled)
                    .map(|ext| ext.id.clone())
                    .collect();
                Ok(json!(ids))
            }
            "get-extension-storage" => {
                let extension_id = payload
                    .get("extensionId")
                    .and_then(|v| v.as_str())
                    .ok_or("Missing extensionId in request")?;

                let storage_root = self.app_dirs.storage_dir.join(extension_id);
                let global_dir = storage_root.join("global");
                let workspace_dir = storage_root.join("workspace");
                let logs_dir = self.app_dirs.logs_dir.join(extension_id);

                if let Err(e) = std::fs::create_dir_all(&global_dir) {
                    if e.kind() != std::io::ErrorKind::AlreadyExists {
                        return Err(format!(
                            "Failed to prepare global storage for {}: {}",
                            extension_id, e
                        ));
                    }
                }
                if let Err(e) = std::fs::create_dir_all(&workspace_dir) {
                    if e.kind() != std::io::ErrorKind::AlreadyExists {
                        return Err(format!(
                            "Failed to prepare workspace storage for {}: {}",
                            extension_id, e
                        ));
                    }
                }
                if let Err(e) = std::fs::create_dir_all(&logs_dir) {
                    if e.kind() != std::io::ErrorKind::AlreadyExists {
                        return Err(format!(
                            "Failed to prepare logs directory for {}: {}",
                            extension_id, e
                        ));
                    }
                }

                Ok(json!({
                    "global": global_dir.to_string_lossy().to_string(),
                    "workspace": workspace_dir.to_string_lossy().to_string(),
                    "logs": logs_dir.to_string_lossy().to_string(),
                }))
            }
            "registerTreeDataProvider" => Ok(json!({ "success": true })),
            "registerWebviewViewProvider" => {
                if let Some(view_id) = payload
                    .get("viewId")
                    .and_then(Value::as_str)
                    .filter(|id| !id.is_empty())
                    .map(ToString::to_string)
                {
                    let has_existing = {
                        let views = self.webview_views.read().await;
                        views
                            .get(&view_id)
                            .is_some_and(|state| !state.html.is_empty())
                    };
                    if has_existing {
                        {
                            let mut views = self.webview_views.write().await;
                            views.remove(&view_id);
                        }
                        self.emit_event(SessionEvent::WebviewViewDisposed {
                            view_id: view_id.clone(),
                        });
                        let ipc_manager = Arc::clone(&self.ipc_manager);
                        tokio::spawn(async move {
                            match ipc_manager
                                .request(
                                    "main",
                                    "webviewView:resolve",
                                    json!({ "viewId": view_id }),
                                )
                                .await
                            {
                                Ok(response)
                                    if response
                                        .get("success")
                                        .and_then(Value::as_bool)
                                        .unwrap_or(false) => {}
                                Ok(response) => warn!(
                                    "[SessionManager] Failed to revive webview view: {}",
                                    response
                                        .get("error")
                                        .and_then(serde_json::Value::as_str)
                                        .unwrap_or("unknown error")
                                ),
                                Err(err) => warn!(
                                    "[SessionManager] Failed to revive webview view: {}",
                                    err
                                ),
                            }
                        });
                    }
                }
                Ok(json!({ "success": true }))
            }
            "unregisterWebviewViewProvider" => Ok(json!({ "success": true })),
            "updateStatusBarItem" => {
                let id = payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing status bar item id".to_string())?;
                let owner = payload
                    .get("owner")
                    .and_then(|v| v.as_str())
                    .unwrap_or(Self::CORE_COMMAND_OWNER);

                self.upsert_status_bar_item(id, owner, &payload).await?;
                Ok(json!({"success": true}))
            }
            "hideStatusBarItem" => {
                let id = payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing status bar item id".to_string())?;
                let owner = payload
                    .get("owner")
                    .and_then(|v| v.as_str())
                    .unwrap_or(Self::CORE_COMMAND_OWNER);

                self.hide_status_bar_item(owner, id).await?;
                Ok(json!({"success": true}))
            }
            "disposeStatusBarItem" => {
                let id = payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing status bar item id".to_string())?;
                let owner = payload
                    .get("owner")
                    .and_then(|v| v.as_str())
                    .unwrap_or(Self::CORE_COMMAND_OWNER);

                self.dispose_status_bar_item(owner, id).await?;
                Ok(json!({"success": true}))
            }
            "command-registered" => {
                if let Some(command) = payload.get("command").and_then(|v| v.as_str()) {
                    let owner = payload
                        .get("owner")
                        .and_then(|v| v.as_str())
                        .unwrap_or(Self::CORE_COMMAND_OWNER);

                    self.add_command_owner(command, owner).await;
                    self.publish_command_list().await;

                    if let Some(registry) = self.app_handle.try_state::<CommandRegistry>() {
                        let existing = registry.get_command(command);
                        if existing.is_some() || owner == Self::CORE_COMMAND_OWNER {
                            let cmd_info = CommandInfo {
                                id: command.to_string(),
                                label: existing
                                    .as_ref()
                                    .map(|info| info.label.clone())
                                    .unwrap_or_else(|| command.to_string()),
                                category: existing
                                    .as_ref()
                                    .and_then(|info| info.category.clone())
                                    .or_else(|| Some(owner.to_string())),
                                owner: owner.to_string(),
                                keybinding: existing.as_ref().and_then(|info| info.keybinding.clone()),
                                when: existing.as_ref().and_then(|info| info.when.clone()),
                            };
                            let _ = registry.register_command(cmd_info);
                        }
                    }

                    Ok(json!({"success": true}))
                } else {
                    Err("Missing command name".to_string())
                }
            }
            "command-unregistered" => {
                if let Some(command) = payload.get("command").and_then(|v| v.as_str()) {
                    let owner = payload
                        .get("owner")
                        .and_then(|v| v.as_str())
                        .unwrap_or(Self::CORE_COMMAND_OWNER);

                    self.remove_command_owner(command, owner).await;
                    self.publish_command_list().await;

                    if let Some(registry) = self.app_handle.try_state::<CommandRegistry>() {
                        let _ = registry.unregister_command(command, owner);
                    }

                    Ok(json!({"success": true}))
                } else {
                    Err("Missing command name".to_string())
                }
            }
            "window-show-os-notification" => {
                let title = payload
                    .get("title")
                    .and_then(|v| v.as_str())
                    .unwrap_or("MRCode")
                    .to_string();
                let body = payload
                    .get("body")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let level = payload
                    .get("level")
                    .and_then(|v| v.as_str())
                    .unwrap_or("info")
                    .to_string();
                self.show_os_notification(title, body, level).await?;
                Ok(json!({"success": true}))
            }
            "clipboardReadText" => {
                let text = tokio::task::spawn_blocking(crate::commands::read_clipboard_text)
                    .await
                    .map_err(|e| format!("Clipboard task failed: {}", e))?
                    .map_err(|e| format!("Failed to read clipboard: {}", e))?;
                Ok(json!({"text": text}))
            }
            "clipboardWriteText" => {
                let text = payload.get("text").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                tokio::task::spawn_blocking(move || crate::commands::write_clipboard_text(text))
                    .await
                    .map_err(|e| format!("Clipboard task failed: {}", e))?
                    .map_err(|e| format!("Failed to write clipboard: {}", e))?;
                Ok(json!({"success": true}))
            }
            "updateEnvironmentVariableCollection" => {
                let extension_id = payload
                    .get("extensionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if extension_id.is_empty() {
                    return Err("Missing extensionId".to_string());
                }
                let collection = payload.get("collection").cloned().unwrap_or(Value::Null);
                let has_global = collection
                    .get("global")
                    .and_then(|v| v.as_array())
                    .map(|entries| !entries.is_empty())
                    .unwrap_or(false);
                let has_scoped = collection
                    .get("scoped")
                    .and_then(|v| v.as_object())
                    .map(|entries| {
                        entries.values().any(|value| {
                            value.as_array().map(|items| !items.is_empty()).unwrap_or(false)
                        })
                    })
                    .unwrap_or(false);
                let mut collections = self.extension_env_collections.write().await;
                if has_global || has_scoped {
                    collections.insert(extension_id, collection);
                } else {
                    collections.remove(&extension_id);
                }
                Ok(json!({"success": true}))
            }
            "window-show-message" => {
                let message =
                    payload.get("message").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let level =
                    payload.get("type").and_then(|v| v.as_str()).unwrap_or("info").to_string();
                self.emit_event(SessionEvent::WindowMessage { level, message, actions: None });
                Ok(json!({"success": true}))
            }
            "window-show-message-with-actions" => {
                let message =
                    payload.get("message").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let level =
                    payload.get("type").and_then(|v| v.as_str()).unwrap_or("info").to_string();
                let detail = payload
                    .get("detail")
                    .and_then(|v| v.as_str())
                    .filter(|value| !value.is_empty())
                    .map(|value| value.to_string());
                let modal = payload.get("modal").and_then(|v| v.as_bool()).unwrap_or(false);
                let actions_vec: Vec<String> = payload
                    .get("actions")
                    .and_then(|v| v.as_array())
                    .map(|arr| {
                        arr.iter().filter_map(|item| item.as_str().map(|s| s.to_string())).collect()
                    })
                    .unwrap_or_default();

                let has_actions = !actions_vec.is_empty();

                if !has_actions && !modal {
                    self.emit_event(SessionEvent::WindowMessage {
                        level,
                        message,
                        actions: None,
                    });
                    return Ok(json!({"action": null}));
                }

                let (tx, rx) = oneshot::channel();
                let request_id = Uuid::new_v4().to_string();
                let request_key = request_id.clone();
                {
                    let mut pending = self.pending_message_requests.write().await;
                    pending.insert(request_id.clone(), (tx, tokio::time::Instant::now()));
                }

                self.emit_event(SessionEvent::WindowActionRequest {
                    id: request_id,
                    level: level.clone(),
                    message: message.clone(),
                    actions: actions_vec.clone(),
                    detail,
                    modal,
                });

                let result = match tokio::time::timeout(
                    Duration::from_secs(STALE_REQUEST_TIMEOUT_SECS),
                    rx,
                )
                .await
                {
                    Ok(Ok(action)) => Ok(json!({"action": action})),
                    _ => Ok(json!({"action": null})),
                };

                {
                    let mut pending = self.pending_message_requests.write().await;
                    pending.remove(&request_key);
                }

                result
            }
            "window-set-status-bar-message" => {
                let id = payload.get("id").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let text =
                    payload.get("text").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let timeout_ms = payload
                    .get("timeout")
                    .and_then(|v| v.as_f64())
                    .map(|val| val.max(0.0).round() as u64);

                self.show_status_bar_message(&id, &text).await?;

                if let Some(ms) = timeout_ms {
                    if ms > 0 {
                        let session = self.clone_for_handler();
                        let id_clone = id.clone();
                        tokio::spawn(async move {
                            sleep(Duration::from_millis(ms)).await;
                            let _ = session.clear_status_bar_message(&id_clone).await;
                        });
                    }
                }

                Ok(json!({"success": true}))
            }
            "window-clear-status-bar-message" => {
                if let Some(id) = payload.get("id").and_then(|v| v.as_str()) {
                    self.clear_status_bar_message(id).await?;
                }
                Ok(json!({"success": true}))
            }
            "openSettings" | "openSettingsJson" => {
                self.emit_event(SessionEvent::OpenSettings);
                Ok(json!({"success": true}))
            }
            "openExternal" => {
                let target = payload
                    .get("uri")
                    .or_else(|| payload.get("url"))
                    .and_then(|v| v.as_str())
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .ok_or_else(|| "Missing external URI".to_string())?;
                tokio::time::timeout(
                    Duration::from_secs(5),
                    tokio::task::spawn_blocking(move || open_external_target(&target)),
                )
                .await
                .map_err(|_| "Unavailable: Open external URI timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))??;
                Ok(json!({"success": true}))
            }
            "openTextDocument" => {
                let path = payload
                    .get("path")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document path".to_string())?;
                self.open_text_document(path).await
            }
            "saveDocument" => {
                let path = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document uri".to_string())?;
                if let Some(content) = payload.get("content").and_then(|v| v.as_str()) {
                    let version = self.persist_document(path, content).await?;
                    Ok(json!({ "success": true, "version": version, "content": content }))
                } else {
                    Ok(json!({ "success": true }))
                }
            }
            "applyEdits" => {
                let path = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document uri".to_string())?;
                let edits_value = payload
                    .get("edits")
                    .cloned()
                    .ok_or_else(|| "Missing edits payload".to_string())?;
                let mut edits: Vec<TextEditPayload> = serde_json::from_value(edits_value)
                    .map_err(|e| format!("Invalid edits payload: {}", e))?;
                let end_of_line =
                    payload.get("endOfLine").and_then(|v| v.as_i64()).map(|v| v as i32);
                let base_content = payload.get("baseContent").and_then(|v| v.as_str());
                let in_memory =
                    payload.get("inMemory").and_then(|v| v.as_bool()).unwrap_or(false);

                let (updated, version) = self
                    .apply_document_edits(path, base_content, &mut edits, end_of_line, in_memory)
                    .await?;

                Ok(json!({ "success": true, "version": version, "content": updated }))
            }
            "insertSnippet" => {
                let path = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document uri".to_string())?;
                let snippet = payload.get("snippet").and_then(|v| v.as_str()).unwrap_or("");
                let locations = Self::parse_snippet_locations(payload.get("location"));

                let plain = Self::snippet_to_plain(snippet);
                let mut edits: Vec<TextEditPayload> = locations
                    .into_iter()
                    .map(|range| TextEditPayload { range, new_text: plain.clone() })
                    .collect();

                let base_content = payload.get("baseContent").and_then(|v| v.as_str());
                let in_memory =
                    payload.get("inMemory").and_then(|v| v.as_bool()).unwrap_or(false);
                let (updated, version) = self
                    .apply_document_edits(path, base_content, &mut edits, None, in_memory)
                    .await?;

                Ok(json!({ "success": true, "version": version, "content": updated }))
            }
            "setDecorations" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing decoration uri".to_string())?;
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing decoration key".to_string())?;
                let decorations =
                    payload.get("decorations").cloned().unwrap_or(Value::Array(Vec::new()));

                self.update_decorations(uri, key, decorations).await?;
                Ok(json!({"success": true}))
            }
            "disposeDecorationType" => {
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing decoration key".to_string())?;
                {
                    let mut types = self.decoration_types.write().await;
                    types.remove(key);
                }
                self.dispose_decorations(key).await?;
                Ok(json!({"success": true}))
            }
            "registerDecorationType" => {
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing decoration key".to_string())?;
                let options = payload.get("options").cloned().unwrap_or(Value::Object(Map::new()));
                {
                    let mut types = self.decoration_types.write().await;
                    types.insert(key.to_string(), options);
                }
                Ok(json!({"success": true}))
            }
            "workspace-register-watcher" => {
                let id = payload
                    .get("id")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing watcher id".to_string())?;
                let pattern = payload.get("globPattern").and_then(|v| v.as_str()).unwrap_or("**/*");
                let ignore_create =
                    payload.get("ignoreCreateEvents").and_then(|v| v.as_bool()).unwrap_or(false);
                let ignore_change =
                    payload.get("ignoreChangeEvents").and_then(|v| v.as_bool()).unwrap_or(false);
                let ignore_delete =
                    payload.get("ignoreDeleteEvents").and_then(|v| v.as_bool()).unwrap_or(false);

                self.register_file_system_watcher(
                    id,
                    pattern,
                    ignore_create,
                    ignore_change,
                    ignore_delete,
                )
                .await?;
                Ok(json!({"success": true}))
            }
            "workspace-unregister-watcher" => {
                if let Some(id) = payload.get("id").and_then(|v| v.as_str()) {
                    self.unregister_file_system_watcher(id).await;
                }
                Ok(json!({"success": true}))
            }
            "revealTreeItem" => {
                let view_id =
                    payload.get("viewId").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let element = payload.get("element").cloned().unwrap_or(Value::Null);
                let options = payload.get("options").cloned().unwrap_or(Value::Null);

                self.emit_event(SessionEvent::TreeViewReveal { view_id, element, options });

                Ok(json!({"success": true}))
            }
            "window-show-open-dialog" => {
                use tauri_plugin_dialog::DialogExt;
                let can_select_folders = payload
                    .get("canSelectFolders")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let can_select_many = payload
                    .get("canSelectMany")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let title = payload
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let app_handle = self.app_handle.clone();
                let uris: Vec<String> = tokio::task::spawn_blocking(move || {
                    let mut builder = app_handle.dialog().file();
                    if let Some(title) = title {
                        builder = builder.set_title(title);
                    }
                    let mut picked_paths: Vec<String> = Vec::new();
                    if can_select_folders {
                        if can_select_many {
                            if let Some(folders) = builder.blocking_pick_folders() {
                                for folder in folders {
                                    if let Ok(path) = folder.into_path() {
                                        picked_paths.push(path.to_string_lossy().to_string());
                                    }
                                }
                            }
                        } else if let Some(folder) = builder.blocking_pick_folder() {
                            if let Ok(path) = folder.into_path() {
                                picked_paths.push(path.to_string_lossy().to_string());
                            }
                        }
                    } else if can_select_many {
                        if let Some(files) = builder.blocking_pick_files() {
                            for file in files {
                                if let Ok(path) = file.into_path() {
                                    picked_paths.push(path.to_string_lossy().to_string());
                                }
                            }
                        }
                    } else if let Some(file) = builder.blocking_pick_file() {
                        if let Ok(path) = file.into_path() {
                            picked_paths.push(path.to_string_lossy().to_string());
                        }
                    }
                    picked_paths
                })
                .await
                .unwrap_or_default();

                if uris.is_empty() {
                    Ok(Value::Null)
                } else {
                    Ok(json!({ "uris": uris }))
                }
            }
            "window-show-save-dialog" => {
                use tauri_plugin_dialog::DialogExt;
                let title = payload
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let default_name = payload
                    .get("defaultUri")
                    .and_then(|v| v.as_str())
                    .and_then(|uri| uri.rsplit('/').next())
                    .filter(|name| !name.is_empty() && !name.contains(':'))
                    .map(|name| name.to_string());
                let app_handle = self.app_handle.clone();
                let picked = tokio::task::spawn_blocking(move || {
                    let mut builder = app_handle.dialog().file();
                    if let Some(title) = title {
                        builder = builder.set_title(title);
                    }
                    if let Some(name) = default_name {
                        builder = builder.set_file_name(name);
                    }
                    builder
                        .blocking_save_file()
                        .and_then(|file| file.into_path().ok())
                })
                .await
                .unwrap_or(None);

                match picked {
                    Some(path) => Ok(json!({ "uri": path.to_string_lossy().to_string() })),
                    None => Ok(Value::Null),
                }
            }
            "window-show-quick-pick" => {
                let items =
                    payload.get("items").and_then(|v| v.as_array()).cloned().unwrap_or_default();
                let options =
                    payload.get("options").and_then(|v| v.as_object()).cloned().unwrap_or_default();

                let can_pick_many =
                    options.get("canPickMany").and_then(|v| v.as_bool()).unwrap_or(false);
                let place_holder =
                    options.get("placeHolder").and_then(|v| v.as_str()).map(|s| s.to_string());
                let title = options.get("title").and_then(|v| v.as_str()).map(|s| s.to_string());
                let match_on_description =
                    options.get("matchOnDescription").and_then(|v| v.as_bool()).unwrap_or(false);
                let match_on_detail =
                    options.get("matchOnDetail").and_then(|v| v.as_bool()).unwrap_or(false);
                let value = options.get("value").and_then(|v| v.as_str()).map(|s| s.to_string());
                let buttons = options
                    .get("buttons")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();
                let active_indices = options
                    .get("activeIndices")
                    .and_then(|v| v.as_array())
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(|value| value.as_u64().map(|n| n as usize))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let selected_indices = options
                    .get("selectedIndices")
                    .and_then(|v| v.as_array())
                    .map(|values| {
                        values
                            .iter()
                            .filter_map(|value| value.as_u64().map(|n| n as usize))
                            .collect::<Vec<_>>()
                    })
                    .unwrap_or_default();
                let busy = options.get("busy").and_then(|v| v.as_bool()).unwrap_or(false);
                let enabled = options.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let step = options.get("step").and_then(|v| v.as_u64()).map(|v| v as u32);
                let total_steps =
                    options.get("totalSteps").and_then(|v| v.as_u64()).map(|v| v as u32);
                let ignore_focus_out =
                    options.get("ignoreFocusOut").and_then(|v| v.as_bool()).unwrap_or(false);
                let host_mode = options.get("hostMode").and_then(|v| v.as_bool()).unwrap_or(false);

                let (tx, rx) = oneshot::channel();
                let request_id = payload
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .filter(|value| !value.is_empty())
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| Uuid::new_v4().to_string());
                {
                    let mut pending = self.pending_quick_pick_requests.write().await;
                    pending.insert(request_id.clone(), (tx, tokio::time::Instant::now()));
                }

                self.emit_event(SessionEvent::QuickPickRequest {
                    id: request_id.clone(),
                    items,
                    can_pick_many,
                    place_holder,
                    title,
                    match_on_description,
                    match_on_detail,
                    value,
                    buttons,
                    active_indices,
                    selected_indices,
                    busy,
                    enabled,
                    step,
                    total_steps,
                    ignore_focus_out,
                    host_mode,
                });

                let selection = match tokio::time::timeout(
                    Duration::from_secs(STALE_REQUEST_TIMEOUT_SECS),
                    rx,
                )
                .await
                {
                    Ok(Ok(value)) => value.unwrap_or(Value::Null),
                    _ => Value::Null,
                };

                {
                    let mut pending = self.pending_quick_pick_requests.write().await;
                    pending.remove(&request_id);
                }

                Ok(json!({ "selected": selection }))
            }
            "window-update-quick-pick" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let state = payload.get("state").cloned().unwrap_or(Value::Null);
                let is_pending =
                    self.pending_quick_pick_requests.read().await.contains_key(&request_id);
                if is_pending && !request_id.is_empty() {
                    self.emit_event(SessionEvent::QuickPickUpdated {
                        id: request_id,
                        state,
                    });
                }
                Ok(json!({ "success": true }))
            }
            "window-show-input-box" => {
                let prompt = payload.get("prompt").and_then(|v| v.as_str()).map(|s| s.to_string());
                let place_holder = payload
                    .get("placeHolder")
                    .or_else(|| payload.get("placeholder"))
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let value = payload.get("value").and_then(|v| v.as_str()).map(|s| s.to_string());
                let password = payload.get("password").and_then(|v| v.as_bool()).unwrap_or(false);
                let value_selection =
                    payload.get("valueSelection").and_then(|v| v.as_array()).and_then(|arr| {
                        if arr.len() == 2 {
                            let start = arr[0].as_u64().map(|v| v as usize)?;
                            let end = arr[1].as_u64().map(|v| v as usize)?;
                            Some((start, end))
                        } else {
                            None
                        }
                    });
                let validation_message = payload
                    .get("validationMessage")
                    .and_then(|v| v.as_str())
                    .map(|s| s.to_string());
                let title = payload.get("title").and_then(|v| v.as_str()).map(|s| s.to_string());
                let step = payload.get("step").and_then(|v| v.as_u64()).map(|v| v as u32);
                let total_steps = payload
                    .get("totalSteps")
                    .and_then(|v| v.as_u64())
                    .map(|v| v as u32);
                let busy = payload.get("busy").and_then(|v| v.as_bool()).unwrap_or(false);
                let enabled = payload.get("enabled").and_then(|v| v.as_bool()).unwrap_or(true);
                let ignore_focus_out = payload
                    .get("ignoreFocusOut")
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);
                let buttons = payload
                    .get("buttons")
                    .and_then(|v| v.as_array())
                    .cloned()
                    .unwrap_or_default();

                let (tx, rx) = oneshot::channel();
                let request_id = payload
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .filter(|value| !value.is_empty())
                    .map(|value| value.to_string())
                    .unwrap_or_else(|| Uuid::new_v4().to_string());
                {
                    let mut pending = self.pending_input_requests.write().await;
                    pending.insert(request_id.clone(), (tx, tokio::time::Instant::now()));
                }

                self.emit_event(SessionEvent::InputBoxRequest {
                    id: request_id.clone(),
                    prompt,
                    place_holder,
                    value: value.clone(),
                    password,
                    value_selection,
                    validation_message,
                    title,
                    step,
                    total_steps,
                    busy,
                    enabled,
                    ignore_focus_out,
                    buttons,
                });

                let result: Option<String> = match tokio::time::timeout(
                    Duration::from_secs(STALE_REQUEST_TIMEOUT_SECS),
                    rx,
                )
                .await
                {
                    Ok(Ok(value)) => value,
                    _ => None,
                };

                {
                    let mut pending = self.pending_input_requests.write().await;
                    pending.remove(&request_id);
                }

                Ok(json!({ "value": result }))
            }
            "window-update-input-box" => {
                let request_id = payload
                    .get("requestId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let state = payload.get("state").cloned().unwrap_or(Value::Null);
                let is_pending =
                    self.pending_input_requests.read().await.contains_key(&request_id);
                if is_pending && !request_id.is_empty() {
                    self.emit_event(SessionEvent::InputBoxUpdated {
                        id: request_id,
                        state,
                    });
                }
                Ok(json!({ "success": true }))
            }
            "output-channel-append" => {
                let channel = payload
                    .get("channel")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Extension Host")
                    .to_string();
                let value =
                    payload.get("value").and_then(|v| v.as_str()).unwrap_or_default().to_string();

                self.append_output_channel(&channel, &value).await?;
                Ok(json!({"success": true}))
            }
            "output-channel-clear" => {
                if let Some(channel) = payload.get("channel").and_then(|v| v.as_str()) {
                    self.clear_output_channel(channel).await?;
                }
                Ok(json!({"success": true}))
            }
            "output-channel-show" => {
                if let Some(channel) = payload.get("channel").and_then(|v| v.as_str()) {
                    self.set_output_channel_visibility(channel, true).await?;
                }
                Ok(json!({"success": true}))
            }
            "output-channel-hide" => {
                if let Some(channel) = payload.get("channel").and_then(|v| v.as_str()) {
                    self.set_output_channel_visibility(channel, false).await?;
                }
                Ok(json!({"success": true}))
            }
            "output-channel-dispose" => {
                if let Some(channel) = payload.get("channel").and_then(|v| v.as_str()) {
                    self.dispose_output_channel(channel).await?;
                }
                Ok(json!({"success": true}))
            }
            "workspace-find-files" => {
                let include = payload.get("include").and_then(|v| v.as_str()).unwrap_or("**/*");
                let exclude = payload.get("exclude").and_then(|v| v.as_str());
                let max_results =
                    payload.get("maxResults").and_then(|v| v.as_u64()).unwrap_or(1000) as usize;

                let include_patterns = Self::split_patterns(include, "**/*");
                let exclude_patterns = Self::split_patterns_opt(exclude);

                let files = self
                    .find_workspace_files(&include_patterns, &exclude_patterns, max_results)
                    .await?;

                Ok(json!({ "files": files }))
            }
            "workspace-save-document" => {
                let path = payload
                    .get("path")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document path".to_string())?;
                let content = payload.get("content").and_then(|v| v.as_str()).unwrap_or("");

                let version = self.persist_document(path, content).await?;
                Ok(json!({"success": true, "version": version}))
            }
            "workspace-get-open-documents" => Ok(self.get_open_documents_snapshot().await),
            "workspace-get-configuration" => {
                let section = payload.get("section").and_then(|v| v.as_str());
                let store = self.configuration.read().await;
                let config = store.snapshot(section);
                let flat = store.flat_layers();
                Ok(json!({ "config": config, "flat": flat }))
            }
            "workspace-update-configuration" => {
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing configuration key".to_string())?;
                let section =
                    payload.get("section").and_then(|v| v.as_str()).map(|s| s.to_string());
                let value = payload.get("value").cloned().unwrap_or(Value::Null);
                let target = match payload.get("target") {
                    Some(Value::Number(number)) => match number.as_u64() {
                        Some(1) => Some("global".to_string()),
                        Some(2) => Some("workspace".to_string()),
                        Some(3) => Some("workspaceFolder".to_string()),
                        _ => None,
                    },
                    Some(Value::String(value)) => Some(value.clone()),
                    Some(Value::Bool(true)) => Some("global".to_string()),
                    Some(Value::Bool(false)) => Some("workspace".to_string()),
                    _ => None,
                };
                let mut store = self.configuration.write().await;
                let changed = store.update_scoped(
                    section.as_deref(),
                    key,
                    value.clone(),
                    target.as_deref(),
                )?;
                drop(store);

                if changed {
                    let manager = self.clone_for_handler();
                    let key = key.to_string();
                    tokio::spawn(async move {
                        manager
                            .notify_configuration_changed(section, Some(key), Some(value))
                            .await;
                    });
                }

                Ok(json!({"success": true}))
            }
            "executeCommandRequest" => {
                let command =
                    payload.get("command").and_then(|v| v.as_str()).unwrap_or_default().to_string();
                let args =
                    payload.get("args").and_then(|v| v.as_array()).cloned().unwrap_or_default();

                let (tx, rx) = oneshot::channel();
                let request_id = format!("cmd_{}", uuid::Uuid::new_v4());
                {
                    let mut pending = self.pending_execute_command_requests.write().await;
                    pending.insert(request_id.clone(), (tx, tokio::time::Instant::now()));
                }

                self.emit_event(SessionEvent::ExecuteCommandRequest {
                    id: request_id.clone(),
                    command: command.clone(),
                    args,
                });

                let request_id_key = request_id.clone();
                let result = match tokio::time::timeout(Duration::from_secs(30), rx).await {
                    Ok(Ok(value)) => value.unwrap_or(Value::Null),
                    Ok(Err(_)) => json!({
                        "success": false,
                        "error": format!("Command '{}' did not return a result", command),
                    }),
                    Err(_) => json!({
                        "success": false,
                        "error": format!("Command '{}' timed out", command),
                    }),
                };

                {
                    let mut pending = self.pending_execute_command_requests.write().await;
                    pending.remove(&request_id_key);
                }

                Ok(result)
            }
            "workspace-get-folders" => {
                let state = self.state.read().await;
                let mut folders: Vec<String> = Vec::new();
                if let Some(active) = state
                    .recent_projects
                    .iter()
                    .find(|project| state.workspace_folders.contains(project))
                {
                    folders.push(active.to_string_lossy().to_string());
                }
                for folder in &state.workspace_folders {
                    let value = folder.to_string_lossy().to_string();
                    if !folders.contains(&value) {
                        folders.push(value);
                    }
                }
                Ok(json!(folders))
            }
            "workspace-add-folder" => {
                let path = payload
                    .get("path")
                    .and_then(|v| v.as_str())
                    .or_else(|| payload.get("uri").and_then(|v| v.as_str()))
                    .ok_or_else(|| "Missing workspace folder path".to_string())?;
                self.add_workspace_folder_from_uri(path).await?;
                Ok(json!({"success": true}))
            }
            "workspace-remove-folder" => {
                let path = payload
                    .get("path")
                    .and_then(|v| v.as_str())
                    .or_else(|| payload.get("uri").and_then(|v| v.as_str()))
                    .ok_or_else(|| "Missing workspace folder path".to_string())?;
                self.remove_workspace_folder_by_uri(path).await?;
                Ok(json!({"success": true}))
            }
            "secretGet" => {
                let extension_id = payload
                    .get("extensionId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing extensionId".to_string())?;
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing key".to_string())?;

                match self.secrets.get(extension_id, key) {
                    Ok(value) => Ok(json!({ "value": value })),
                    Err(e) => Err(e),
                }
            }
            "secretStore" => {
                let extension_id = payload
                    .get("extensionId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing extensionId".to_string())?;
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing key".to_string())?;
                let value = payload
                    .get("value")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing value".to_string())?;

                match self.secrets.set(extension_id, key, value) {
                    Ok(()) => {
                        if let Err(e) = self
                            .ipc_manager
                            .request(
                                "main",
                                "secretChanged",
                                json!({
                                    "extensionId": extension_id,
                                    "key": key,
                                }),
                            )
                            .await
                        {
                            error!("[SessionManager] Failed to notify secret change: {}", e);
                        }
                        Ok(json!({ "success": true }))
                    }
                    Err(e) => Err(e),
                }
            }
            "secretDelete" => {
                let extension_id = payload
                    .get("extensionId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing extensionId".to_string())?;
                let key = payload
                    .get("key")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing key".to_string())?;

                match self.secrets.delete(extension_id, key) {
                    Ok(()) => {
                        if let Err(e) = self
                            .ipc_manager
                            .request(
                                "main",
                                "secretChanged",
                                json!({
                                    "extensionId": extension_id,
                                    "key": key,
                                }),
                            )
                            .await
                        {
                            error!("[SessionManager] Failed to notify secret deletion: {}", e);
                        }
                        Ok(json!({ "success": true }))
                    }
                    Err(e) => Err(e),
                }
            }
            "fsReadFile" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                const MAX_FILE_SIZE: u64 = 50 * 1024 * 1024;
                let metadata = match std::fs::metadata(&validated_path) {
                    Ok(m) => m,
                    Err(e) => {
                        return Err(fs_error(
                            classify_io_error(&e),
                            &PathValidator::sanitize_error(&format!("{}", e)),
                        ))
                    }
                };
                if metadata.len() > MAX_FILE_SIZE {
                    return Err("Unavailable: File too large to read".to_string());
                }

                let path_for_read = validated_path.clone();
                let contents = tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || std::fs::read(&path_for_read)),
                )
                .await
                .map_err(|_| "Unavailable: File read timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                Ok(json!({ "data": contents }))
            }
            "fsStat" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let path_for_stat = validated_path.clone();
                let metadata = tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || std::fs::metadata(&path_for_stat)),
                )
                .await
                .map_err(|_| "Unavailable: File stat timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                let file_type = if metadata.is_file() {
                    1
                } else if metadata.is_dir() {
                    2
                } else if metadata.is_symlink() {
                    64
                } else {
                    0
                };

                let mtime = metadata
                    .modified()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);

                let ctime = metadata
                    .created()
                    .ok()
                    .and_then(|t| t.duration_since(std::time::UNIX_EPOCH).ok())
                    .map(|d| d.as_millis() as u64)
                    .unwrap_or(0);

                Ok(json!({
                    "stat": {
                        "type": file_type,
                        "ctime": ctime,
                        "mtime": mtime,
                        "size": metadata.len(),
                    }
                }))
            }
            "fsReadDirectory" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let path_for_readdir = validated_path.clone();
                let entries = tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || {
                        let mut result: Vec<(String, u8)> = Vec::new();
                        let dir_entries = match std::fs::read_dir(&path_for_readdir) {
                            Ok(e) => e,
                            Err(e) => {
                                return Err(fs_error(
                                    classify_io_error(&e),
                                    &PathValidator::sanitize_error(&format!("{}", e)),
                                ))
                            }
                        };
                        for entry in dir_entries.flatten() {
                            let name = entry.file_name().to_string_lossy().to_string();
                            let ft = match entry.file_type() {
                                Ok(file_type) if file_type.is_file() => 1,
                                Ok(file_type) if file_type.is_dir() => 2,
                                Ok(file_type) if file_type.is_symlink() => 64,
                                _ => 0,
                            };
                            result.push((name, ft));
                        }
                        Ok(result)
                    }),
                )
                .await
                .map_err(|_| "Unavailable: Directory read timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))??;

                Ok(json!({ "entries": entries }))
            }
            "fsCreateDirectory" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let path_for_mkdir = validated_path.clone();
                tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || std::fs::create_dir_all(&path_for_mkdir)),
                )
                .await
                .map_err(|_| "Unavailable: Directory creation timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                Ok(json!({ "success": true }))
            }
            "fsWriteFile" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;
                let content =
                    payload.get("content").ok_or_else(|| "Missing content".to_string())?;

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let bytes: Vec<u8> = if let Some(arr) = content.as_array() {
                    let mut out = Vec::with_capacity(arr.len());
                    for item in arr {
                        match item.as_u64() {
                            Some(n) if n <= u8::MAX as u64 => out.push(n as u8),
                            _ => return Err("Unavailable: Invalid content format".to_string()),
                        }
                    }
                    out
                } else if let Some(s) = content.as_str() {
                    s.as_bytes().to_vec()
                } else {
                    return Err("Unavailable: Invalid content format".to_string());
                };

                const MAX_WRITE_SIZE: usize = 100 * 1024 * 1024;
                if bytes.len() > MAX_WRITE_SIZE {
                    return Err(
                        "Unavailable: File content exceeds maximum allowed size".to_string()
                    );
                }

                let path_for_write = validated_path.clone();
                tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || std::fs::write(&path_for_write, bytes)),
                )
                .await
                .map_err(|_| "Unavailable: File write timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                Ok(json!({ "success": true }))
            }
            "fsDelete" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri".to_string())?;
                let options = payload.get("options");
                let recursive = options
                    .and_then(|o| o.get("recursive"))
                    .and_then(|v| v.as_bool())
                    .unwrap_or(false);

                let validated_path =
                    self.path_validator.read().await.validate_path(uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let path_for_delete = validated_path.clone();
                tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || {
                        if path_for_delete.is_dir() {
                            if recursive {
                                std::fs::remove_dir_all(&path_for_delete)
                            } else {
                                std::fs::remove_dir(&path_for_delete)
                            }
                        } else {
                            std::fs::remove_file(&path_for_delete)
                        }
                    }),
                )
                .await
                .map_err(|_| "Unavailable: File deletion timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                Ok(json!({ "success": true }))
            }
            "fsRename" => {
                let old_uri = payload
                    .get("oldUri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing oldUri".to_string())?;
                let new_uri = payload
                    .get("newUri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing newUri".to_string())?;

                let old_validated =
                    self.path_validator.read().await.validate_path(old_uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;
                let new_validated =
                    self.path_validator.read().await.validate_path(new_uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let old_path = old_validated.clone();
                let new_path = new_validated.clone();
                tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || std::fs::rename(&old_path, &new_path)),
                )
                .await
                .map_err(|_| "Unavailable: File rename timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                .map_err(|e| {
                    fs_error(
                        classify_io_error(&e),
                        &PathValidator::sanitize_error(&format!("{}", e)),
                    )
                })?;

                Ok(json!({ "success": true }))
            }
            "fsCopy" => {
                let source_uri = payload
                    .get("source")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing source".to_string())?;
                let dest_uri = payload
                    .get("destination")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing destination".to_string())?;

                let source_validated =
                    self.path_validator.read().await.validate_path(source_uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;
                let dest_validated =
                    self.path_validator.read().await.validate_path(dest_uri).map_err(|e| {
                        format!("NoPermissions: {}", PathValidator::sanitize_error(&e))
                    })?;

                let src = source_validated.clone();
                let dst = dest_validated.clone();
                tokio::time::timeout(
                    Duration::from_secs(FILE_IO_TIMEOUT_SECS),
                    tokio::task::spawn_blocking(move || {
                        if let Some(parent) = dst.parent() {
                            std::fs::create_dir_all(parent)?;
                        }
                        std::fs::copy(&src, &dst).map(|_| ())
                    }),
                )
                .await
                .map_err(|_| "Unavailable: File copy timed out".to_string())?
                .map_err(|e| format!("Unavailable: {}", e))?
                    .map_err(|e| {
                        fs_error(
                            classify_io_error(&e),
                            &PathValidator::sanitize_error(&format!("{}", e)),
                        )
                    })?;

                Ok(json!({ "success": true }))
            }
            "createExtensionTerminal" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing terminalId".to_string())?
                    .to_string();
                let name = payload
                    .get("name")
                    .and_then(|v| v.as_str())
                    .unwrap_or("Terminal")
                    .to_string();
                let manager_id = format!("extpty-{}", Uuid::new_v4());
                {
                    let mut map = self.extension_terminals.write().await;
                    map.insert(host_terminal_id, manager_id.clone());
                }
                let _ = self.app_handle.emit(
                    "terminal-created",
                    json!({
                        "id": manager_id,
                        "name": name,
                        "extensionPty": true,
                    }),
                );
                Ok(json!({ "terminalId": manager_id }))
            }
            "terminalData" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let data = payload
                    .get("data")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let manager_id = {
                    let map = self.extension_terminals.read().await;
                    map.get(host_terminal_id).cloned()
                };
                if let Some(manager_id) = manager_id {
                    let _ = self.app_handle.emit(
                        &format!("terminal-data:{}", manager_id),
                        json!({ "data": data }),
                    );
                }
                Ok(json!({ "success": true }))
            }
            "createTerminal" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing terminalId".to_string())?
                    .to_string();
                let options_value = payload.get("options").cloned().unwrap_or_else(|| json!({}));
                let name = options_value
                    .get("name")
                    .and_then(|v| v.as_str())
                    .map(|value| value.to_string());
                let shell_path = options_value
                    .get("shellPath")
                    .and_then(|v| v.as_str())
                    .map(|value| value.to_string());
                let shell_args: Vec<String> = match options_value.get("shellArgs") {
                    Some(Value::Array(items)) => items
                        .iter()
                        .filter_map(|item| item.as_str().map(|value| value.to_string()))
                        .collect(),
                    Some(Value::String(value)) => vec![value.clone()],
                    _ => Vec::new(),
                };
                let cwd_value = options_value.get("cwd");
                let cwd = match cwd_value {
                    Some(Value::String(value)) => Some(value.clone()),
                    Some(Value::Object(object)) => object
                        .get("fsPath")
                        .and_then(|v| v.as_str())
                        .map(|value| value.to_string()),
                    _ => None,
                };
                let mut env = self.extension_environment_for_cwd(cwd.as_deref()).await;
                if let Some(Value::Object(entries)) = options_value.get("env") {
                    for (key, value) in entries {
                        if let Some(text) = value.as_str() {
                            env.insert(key.clone(), text.to_string());
                        }
                    }
                }
                let options = TerminalOptions {
                    name: name.clone(),
                    shell_path,
                    shell_args,
                    cwd,
                    env,
                    profile_id: None,
                };
                let app_handle = self.app_handle.clone();
                let manager_id = tokio::task::spawn_blocking(move || {
                    use tauri::Manager;
                    let terminal_manager =
                        app_handle.state::<std::sync::Mutex<TerminalManager>>();
                    let manager = terminal_manager.lock().map_err(|e| {
                        format!("Terminal manager lock poisoned: {}", e)
                    })?;
                    manager.create_terminal_with_options(options)
                })
                .await
                .map_err(|e| format!("Terminal creation task failed: {}", e))??;
                {
                    let mut map = self.extension_terminals.write().await;
                    map.insert(host_terminal_id, manager_id.clone());
                }
                let display_name = name.unwrap_or_else(|| "Terminal".to_string());
                let _ = self.app_handle.emit(
                    "terminal-created",
                    json!({ "id": manager_id, "name": display_name }),
                );
                Ok(json!({ "terminalId": manager_id }))
            }
            "terminalSendText" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing terminalId".to_string())?
                    .to_string();
                let text = payload
                    .get("text")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let should_execute =
                    payload.get("shouldExecute").and_then(|v| v.as_bool()).unwrap_or(true);
                let manager_id = {
                    let map = self.extension_terminals.read().await;
                    map.get(&host_terminal_id).cloned()
                }
                .ok_or_else(|| format!("Terminal not found: {}", host_terminal_id))?;
                let data = if should_execute && !text.ends_with('\n') {
                    format!("{}\n", text)
                } else {
                    text
                };
                let app_handle = self.app_handle.clone();
                tokio::task::spawn_blocking(move || {
                    use tauri::Manager;
                    let terminal_manager =
                        app_handle.state::<std::sync::Mutex<TerminalManager>>();
                    let manager = terminal_manager.lock().map_err(|e| {
                        format!("Terminal manager lock poisoned: {}", e)
                    })?;
                    manager.write_to_terminal(&manager_id, &data)
                })
                .await
                .map_err(|e| format!("Terminal write task failed: {}", e))??;
                Ok(json!({ "success": true }))
            }
            "terminalShow" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let manager_id = {
                    let map = self.extension_terminals.read().await;
                    map.get(&host_terminal_id).cloned()
                };
                if let Some(id) = manager_id {
                    let _ = self.app_handle.emit("terminal-show", json!({ "id": id }));
                }
                Ok(json!({ "success": true }))
            }
            "terminalHide" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let manager_id = {
                    let map = self.extension_terminals.read().await;
                    map.get(&host_terminal_id).cloned()
                };
                if let Some(id) = manager_id {
                    let _ = self.app_handle.emit("terminal-hide", json!({ "id": id }));
                }
                Ok(json!({ "success": true }))
            }
            "terminalDispose" => {
                let host_terminal_id = payload
                    .get("terminalId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let manager_id = {
                    let mut map = self.extension_terminals.write().await;
                    map.remove(&host_terminal_id)
                };
                if let Some(id) = manager_id {
                    let app_handle = self.app_handle.clone();
                    let id_for_close = id.clone();
                    let _ = tokio::task::spawn_blocking(move || {
                        use tauri::Manager;
                        let terminal_manager =
                            app_handle.state::<std::sync::Mutex<TerminalManager>>();
                        if let Ok(manager) = terminal_manager.lock() {
                            let _ = manager.close_terminal(&id_for_close);
                        };
                    })
                    .await;
                    let _ = self.app_handle.emit(
                        &format!("terminal-closed:{}", id),
                        json!({}),
                    );
                }
                Ok(json!({ "success": true }))
            }
            "startProgress" => {
                let progress_id = payload
                    .get("progressId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let location = payload.get("location").cloned().unwrap_or(Value::Null);
                let title = payload
                    .get("title")
                    .and_then(|v| v.as_str())
                    .map(|value| value.to_string());
                let cancellable =
                    payload.get("cancellable").and_then(|v| v.as_bool()).unwrap_or(false);
                if !progress_id.is_empty() {
                    self.emit_event(SessionEvent::ProgressStarted {
                        id: progress_id,
                        location,
                        title,
                        cancellable,
                    });
                }
                Ok(json!({"success": true}))
            }
            "reportProgress" | "updateProgress" => {
                let progress_id = payload
                    .get("progressId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let message = payload
                    .get("message")
                    .and_then(|v| v.as_str())
                    .map(|value| value.to_string());
                let increment = payload.get("increment").and_then(|v| v.as_f64());
                if !progress_id.is_empty() {
                    self.emit_event(SessionEvent::ProgressUpdated {
                        id: progress_id,
                        message,
                        increment,
                    });
                }
                Ok(json!({"success": true}))
            }
            "endProgress" => {
                let progress_id = payload
                    .get("progressId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if !progress_id.is_empty() {
                    self.emit_event(SessionEvent::ProgressEnded { id: progress_id });
                }
                Ok(json!({"success": true}))
            }
            "createFileSystemWatcher" => {
                Err("NotSupported: Per-extension file watchers are not yet implemented. Use workspace.registerWatcher() instead.".to_string())
            }
            "disposeFileSystemWatcher" => {
                Err("NotSupported: Per-extension file watchers are not yet implemented".to_string())
            }
            "registerCompletionProvider"
            | "registerHoverProvider"
            | "registerDefinitionProvider"
            | "registerReferenceProvider"
            | "registerReferencesProvider"
            | "registerCodeActionsProvider"
            | "registerDocumentLinkProvider"
            | "registerInlayHintsProvider"
            | "registerInlineValuesProvider"
            | "registerDocumentSymbolProvider"
            | "registerFormattingProvider"
            | "registerRenameProvider"
            | "registerSignatureHelpProvider"
            | "registerCodeLensProvider"
            | "registerColorProvider"
            | "registerFoldingRangeProvider"
            | "registerSelectionRangeProvider"
            | "registerDocumentHighlightProvider"
            | "registerRangeFormattingProvider"
            | "registerOnTypeFormattingProvider"
            | "registerSemanticTokensProvider"
            | "registerDocumentRangeSemanticTokensProvider"
            | "registerInlineCompletionProvider"
            | "registerImplementationProvider"
            | "registerTypeDefinitionProvider"
            | "registerDeclarationProvider"
            | "registerLinkedEditingRangeProvider"
            | "registerWorkspaceSymbolProvider"
            | "registerCallHierarchyProvider"
            | "registerTypeHierarchyProvider" => {
                let provider_type = match msg_type {
                    "registerCompletionProvider" => "completion",
                    "registerHoverProvider" => "hover",
                    "registerDefinitionProvider" => "definition",
                    "registerReferenceProvider" | "registerReferencesProvider" => "references",
                    "registerCodeActionsProvider" => "codeAction",
                    "registerDocumentLinkProvider" => "documentLink",
                    "registerInlayHintsProvider" => "inlayHints",
                    "registerInlineValuesProvider" => "inlineValues",
                    "registerDocumentSymbolProvider" => "documentSymbol",
                    "registerFormattingProvider" => "formatting",
                    "registerRenameProvider" => "rename",
                    "registerSignatureHelpProvider" => "signatureHelp",
                    "registerCodeLensProvider" => "codeLens",
                    "registerColorProvider" => "color",
                    "registerFoldingRangeProvider" => "foldingRange",
                    "registerSelectionRangeProvider" => "selectionRange",
                    "registerDocumentHighlightProvider" => "documentHighlight",
                    "registerRangeFormattingProvider" => "rangeFormatting",
                    "registerOnTypeFormattingProvider" => "onTypeFormatting",
                    "registerSemanticTokensProvider" => "semanticTokens",
                    "registerDocumentRangeSemanticTokensProvider" => "rangeSemanticTokens",
                    "registerInlineCompletionProvider" => "inlineCompletion",
                    "registerImplementationProvider" => "implementation",
                    "registerTypeDefinitionProvider" => "typeDefinition",
                    "registerDeclarationProvider" => "declaration",
                    "registerLinkedEditingRangeProvider" => "linkedEditingRange",
                    "registerWorkspaceSymbolProvider" => "workspaceSymbol",
                    "registerCallHierarchyProvider" => "callHierarchy",
                    "registerTypeHierarchyProvider" => "typeHierarchy",
                    _ => "unknown",
                };
                let registry = self.app_handle.try_state::<LanguageFeaturesRegistry>();
                if let Some(registry) = registry {
                    let context = crate::session::ipc_providers::ProviderHandlerContext {
                        payload: &payload,
                        provider_type,
                    };
                    let result = crate::session::ipc_providers::handle_register_provider(
                        &context, &registry,
                    )?;
                    self.emit_event(SessionEvent::ProviderRegistered {
                        provider_type: provider_type.to_string(),
                        provider_id: result
                            .get("providerId")
                            .and_then(|v| v.as_str())
                            .unwrap_or_default()
                            .to_string(),
                        owner: payload
                            .get("owner")
                            .and_then(|v| v.as_str())
                            .unwrap_or("unknown")
                            .to_string(),
                        selector: payload.get("selector").cloned().unwrap_or(Value::Null),
                        trigger_characters: payload
                            .get("triggerCharacters")
                            .and_then(|v| v.as_array())
                            .map(|arr| {
                                arr.iter()
                                    .filter_map(|v| v.as_str().map(|s| s.to_string()))
                                    .collect()
                            }),
                        metadata: payload.get("metadata").cloned(),
                    });
                    Ok(result)
                } else {
                    Ok(json!({"success": true}))
                }
            }
            "registerTextDocumentContentProvider"
            | "unregisterTextDocumentContentProvider" => Ok(json!({ "success": true })),
            "textDocumentContentUpdated" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                let content = payload
                    .get("content")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if !uri.is_empty() {
                    self.emit_event(SessionEvent::TextDocumentContentUpdated {
                        uri,
                        content,
                    });
                }
                Ok(json!({ "success": true }))
            }
            "registerDocumentPasteEditProvider" => Ok(json!({ "success": true })),
            "unregisterLanguageProvider" => {
                let provider_id = payload
                    .get("providerId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                if !provider_id.is_empty() {
                    if let Some(registry) =
                        self.app_handle.try_state::<LanguageFeaturesRegistry>()
                    {
                        if let Err(err) = registry.unregister_provider(provider_id) {
                            warn!("[SessionManager] Failed to unregister provider {}: {}", provider_id, err);
                        }
                    }
                    self.emit_event(SessionEvent::ProviderUnregistered {
                        provider_id: provider_id.to_string(),
                    });
                }
                Ok(json!({ "success": true }))
            }
            "setLanguageConfiguration" => {
                let language = payload.get("language").and_then(|v| v.as_str()).unwrap_or_default();
                self.emit_event(SessionEvent::LanguageConfigurationChanged {
                    language: language.to_string(),
                    configuration: payload.get("configuration").cloned().unwrap_or(Value::Null),
                });
                Ok(json!({"success": true}))
            }
            "updateDiagnostics" => {
                let uri = payload.get("uri").and_then(|v| v.as_str()).unwrap_or_default();
                let diagnostics = payload.get("diagnostics").cloned().unwrap_or(Value::Null);
                self.emit_event(SessionEvent::DiagnosticsUpdated {
                    uri: uri.to_string(),
                    diagnostics,
                });
                Ok(json!({"success": true}))
            }
            "clearDiagnostics" => {
                let uri = payload.get("uri").and_then(|v| v.as_str()).unwrap_or_default();
                self.emit_event(SessionEvent::DiagnosticsCleared { uri: uri.to_string() });
                Ok(json!({"success": true}))
            }
            "clearAllDiagnostics" => {
                self.emit_event(SessionEvent::DiagnosticsCleared { uri: String::new() });
                Ok(json!({"success": true}))
            }
            "setContext" => {
                let key = payload.get("key").and_then(|v| v.as_str()).unwrap_or_default();
                let value = payload.get("value").cloned().unwrap_or(Value::Null);
                self.emit_event(SessionEvent::ContextChanged { key: key.to_string(), value });
                Ok(json!({"success": true}))
            }
            "showOpenFolderDialog" => {
                self.emit_event(SessionEvent::OpenFolderDialog);
                Ok(json!({"success": true}))
            }
            "showOpenFileDialog" => {
                self.emit_event(SessionEvent::OpenFileDialog);
                Ok(json!({"success": true}))
            }
            "openFolder" => {
                let uri = payload.get("uri").and_then(|v| v.as_str());
                if let Some(folder_path) = uri {
                    self.add_workspace_folder(PathBuf::from(folder_path)).await?;
                    self.emit_event(SessionEvent::OpenFolder { uri: folder_path.to_string() });
                } else {
                    self.emit_event(SessionEvent::OpenFolderDialog);
                }
                Ok(json!({"success": true}))
            }
            "openFile" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing uri for openFile".to_string())?;

                if let Some((content, language_id)) = self.virtual_document_content(uri).await? {
                    let mut options = payload
                        .get("options")
                        .cloned()
                        .filter(|value| !value.is_null())
                        .unwrap_or_else(|| json!({}));
                    if let Some(object) = options.as_object_mut() {
                        object.insert("content".to_string(), json!(content));
                        object.insert("languageId".to_string(), json!(language_id));
                    }
                    self.emit_event(SessionEvent::OpenFile {
                        path: uri.to_string(),
                        options: Some(options),
                    });
                    return Ok(json!({"success": true}));
                }
                self.open_text_document(uri).await?;
                self.emit_event(SessionEvent::OpenFile {
                    path: uri.to_string(),
                    options: payload.get("options").cloned().filter(|value| !value.is_null()),
                });
                Ok(json!({"success": true}))
            }
            "showTextDocument" => {
                let uri = payload
                    .get("uri")
                    .and_then(|v| v.as_str())
                    .ok_or_else(|| "Missing document uri".to_string())?;
                let mut options = payload.get("options").cloned().filter(|value| !value.is_null());
                if let Some((content, language_id)) = self.virtual_document_content(uri).await? {
                    let mut merged = options
                        .take()
                        .unwrap_or_else(|| json!({}));
                    if let Some(object) = merged.as_object_mut() {
                        object.insert("content".to_string(), json!(content));
                        object.insert("languageId".to_string(), json!(language_id));
                    }
                    options = Some(merged);
                    self.emit_event(SessionEvent::OpenFile {
                        path: uri.to_string(),
                        options,
                    });
                    return Ok(json!({"success": true}));
                }
                let document = self.open_text_document(uri).await?;
                self.emit_event(SessionEvent::OpenFile {
                    path: uri.to_string(),
                    options,
                });
                Ok(json!({"success": true, "document": document}))
            }
            "registerDebugConfigurationProvider" => {
                let provider_id = payload
                    .get("providerId")
                    .or_else(|| payload.get("id"))
                    .and_then(|v| v.as_str())
                    .filter(|value| !value.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
                let owner = payload
                    .get("owner")
                    .and_then(|v| v.as_str())
                    .unwrap_or(Self::CORE_COMMAND_OWNER)
                    .to_string();
                let debug_type = payload
                    .get("debugType")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if let Some(registry) = self.app_handle.try_state::<DebugConfigurationRegistry>() {
                    let provider = DebugConfigurationProvider {
                        id: provider_id.clone(),
                        owner,
                        debug_type,
                    };
                    registry.register_debug_configuration_provider(provider)?;
                }
                Ok(json!({ "providerId": provider_id }))
            }
            "unregisterDebugConfigurationProvider" => {
                let provider_id = payload
                    .get("providerId")
                    .or_else(|| payload.get("id"))
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                if let Some(registry) = self.app_handle.try_state::<DebugConfigurationRegistry>() {
                    let _ = registry.unregister_debug_configuration_provider(provider_id);
                }
                Ok(json!({ "success": true }))
            }
            "registerDebugAdapterDescriptorFactory" => {
                let provider_id = payload
                    .get("providerId")
                    .or_else(|| payload.get("id"))
                    .and_then(|v| v.as_str())
                    .filter(|value| !value.is_empty())
                    .map(|s| s.to_string())
                    .unwrap_or_else(|| uuid::Uuid::new_v4().to_string());
                let owner = payload
                    .get("owner")
                    .and_then(|v| v.as_str())
                    .unwrap_or(Self::CORE_COMMAND_OWNER)
                    .to_string();
                let debug_type = payload
                    .get("debugType")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default()
                    .to_string();
                if let Some(registry) = self.app_handle.try_state::<DebugConfigurationRegistry>() {
                    let factory = DebugAdapterDescriptorFactory {
                        id: provider_id.clone(),
                        owner,
                        debug_type,
                    };
                    registry.register_debug_adapter_descriptor_factory(factory)?;
                }
                Ok(json!({ "providerId": provider_id }))
            }
            "unregisterDebugAdapterDescriptorFactory" => {
                let provider_id = payload
                    .get("providerId")
                    .or_else(|| payload.get("id"))
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                if let Some(registry) = self.app_handle.try_state::<DebugConfigurationRegistry>() {
                    let _ = registry.unregister_debug_adapter_descriptor_factory(provider_id);
                }
                Ok(json!({ "success": true }))
            }
            "registerDebugAdapterTrackerFactory" | "unregisterDebugAdapterTrackerFactory" => {
                Ok(json!({ "success": true, "providerId": payload.get("providerId") }))
            }
            "registerTaskProvider" | "unregisterTaskProvider" => {
                Ok(json!({ "success": true }))
            }
            "registerNotebookContentProvider"
            | "unregisterNotebookContentProvider"
            | "createNotebookController"
            | "disposeNotebookController"
            | "updateNotebookAffinity"
            | "notebookCellExecutionStart"
            | "notebookCellExecutionEnd"
            | "notebookCellClearOutput"
            | "notebookCellReplaceOutput"
            | "notebookCellAppendOutput"
            | "notebookCellReplaceOutputItems"
            | "notebookCellAppendOutputItems"
            | "registerWebviewSerializer" => {
                Ok(json!({ "success": true }))
            }
            "startDebugging" => self.start_debugging_from_extension(payload).await,
            "stopDebugging" => self.stop_debugging_from_extension(payload).await,
            "debugCustomRequest" => {
                let session_id = payload
                    .get("sessionId")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let command = payload
                    .get("command")
                    .and_then(|v| v.as_str())
                    .unwrap_or_default();
                let args = payload.get("args").cloned();
                let pool_state = self.app_handle.state::<tokio::sync::RwLock<DebugAdapterPool>>();
                let adapter = pool_state.inner().read().await.get_adapter(session_id).await;
                if let Some(adapter) = adapter {
                    let response = adapter.custom_request(command, args).await?;
                    Ok(json!({ "response": response }))
                } else {
                    Ok(json!({ "response": null }))
                }
            }
            "debugGetProtocolBreakpoint" => Ok(json!({ "protocolBreakpoint": null })),
            "debugConsoleAppend" | "debugConsoleAppendLine" => Ok(json!({ "success": true })),
            "addBreakpoints" | "removeBreakpoints" => Ok(json!({ "success": true })),
            "registerAuthProvider" => {
                warn!(
                    "[SessionManager] Extension API not yet implemented: {}",
                    msg_type
                );
                Err(format!(
                    "NotSupported: The '{}' API is not yet implemented",
                    msg_type
                ))
            }
            _ => {
                warn!("[SessionManager] Unhandled request type: {}", msg_type);
                Err(format!("NotSupported: The '{}' request is not supported", msg_type))
            }
        }
    }

    async fn extension_environment_for_cwd(&self, cwd: Option<&str>) -> HashMap<String, String> {
        let workspace_folders = self.state.read().await.workspace_folders.clone();
        let collections = self.extension_env_collections.read().await.clone();
        let selected_folder = cwd.and_then(|path| {
            workspace_folders
                .iter()
                .filter(|folder| std::path::Path::new(path).starts_with(folder.as_path()))
                .max_by_key(|folder| folder.as_os_str().len())
                .map(|folder| folder.to_string_lossy().to_string())
        });
        let mut ids: Vec<String> = collections.keys().cloned().collect();
        ids.sort();
        let mut env: HashMap<String, String> = HashMap::new();
        for id in ids {
            let Some(collection) = collections.get(&id) else {
                continue;
            };
            apply_environment_mutations(&mut env, collection.get("global"));
            if let Some(folder) = selected_folder.as_deref() {
                if let Some(entries) = collection
                    .get("scoped")
                    .and_then(|value| value.as_object())
                    .and_then(|scoped| scoped.get(folder))
                {
                    apply_environment_mutations(&mut env, Some(entries));
                }
            }
        }
        env
    }

    fn parse_host_command_result(response: Value) -> Result<Value, String> {
        if let Some(object) = response.as_object() {
            if object.get("success").and_then(|value| value.as_bool()) == Some(false) {
                let error = object
                    .get("error")
                    .and_then(|value| value.as_str())
                    .unwrap_or("Extension command failed");
                return Err(error.to_string());
            }
            return Ok(object.get("result").cloned().unwrap_or(Value::Null));
        }
        Ok(response)
    }

    async fn invoke_host_command_value(
        &self, command: &str, args: Vec<Value>,
    ) -> Result<Value, String> {
        let response = self
            .ipc_manager
            .request(
                "main",
                "executeCommand",
                json!({ "command": command, "args": args }),
            )
            .await?;
        Self::parse_host_command_result(response)
    }

    async fn start_debugging_from_extension(&self, payload: Value) -> Result<Value, String> {
        let folder = payload.get("folder").cloned().unwrap_or(Value::Null);
        let name_or_config = payload.get("nameOrConfiguration").cloned().unwrap_or(Value::Null);
        let mut config = if name_or_config.is_object() {
            name_or_config
        } else {
            let requested = name_or_config.as_str().unwrap_or_default();
            let registry = self.app_handle.try_state::<DebugConfigurationRegistry>();
            let mut found = None;
            if let Some(registry) = registry {
                for (_, launch) in registry.get_all_launch_configurations() {
                    if let Some(entry) =
                        launch.configurations.iter().find(|config| config.name == requested)
                    {
                        found = serde_json::to_value(entry).ok();
                        break;
                    }
                }
            }
            found.ok_or_else(|| format!("Debug configuration '{}' not found", requested))?
        };
        let debug_type = config
            .get("type")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string();
        if debug_type.is_empty() {
            return Err("Debug configuration is missing a type".to_string());
        }
        let name = config
            .get("name")
            .and_then(|value| value.as_str())
            .unwrap_or("Debug")
            .to_string();

        let (providers, factories) = {
            let registry = self.app_handle.try_state::<DebugConfigurationRegistry>();
            if let Some(registry) = registry {
                (
                    registry.get_debug_configuration_providers(&debug_type),
                    registry.get_debug_adapter_descriptor_factories(&debug_type),
                )
            } else {
                (Vec::new(), Vec::new())
            }
        };

        for provider in &providers {
            let resolved = self
                .invoke_host_command_value(
                    &format!("{}.resolveDebugConfiguration", provider.id),
                    vec![folder.clone(), config.clone()],
                )
                .await?;
            if resolved.is_null() {
                return Ok(json!({ "success": false, "cancelled": true }));
            }
            config = resolved;
        }
        for provider in &providers {
            let resolved = self
                .invoke_host_command_value(
                    &format!("{}.resolveDebugConfigurationWithSubstitutedVariables", provider.id),
                    vec![folder.clone(), config.clone()],
                )
                .await?;
            if resolved.is_null() {
                return Ok(json!({ "success": false, "cancelled": true }));
            }
            config = resolved;
        }

        let debug_manager_state = self.app_handle.state::<std::sync::Mutex<DebugManager>>();
        let session_id = {
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            manager.create_session(name.clone(), debug_type.clone())?
        };
        let session = {
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            manager.get_session(&session_id)?
        };

        let session_json = json!({
            "id": session_id,
            "type": debug_type,
            "name": name,
            "workspaceFolder": folder,
            "configuration": config,
        });
        let mut descriptor = Value::Null;
        for factory in &factories {
            let result = self
                .invoke_host_command_value(
                    &format!("{}.createDebugAdapterDescriptor", factory.id),
                    vec![session_json.clone(), Value::Null],
                )
                .await?;
            if !result.is_null() {
                descriptor = result;
                break;
            }
        }
        if descriptor.is_null() {
            let _ = debug_manager_state.lock().map(|manager| {
                let _ = manager.terminate_session(&session_id);
            });
            return Ok(json!({
                "success": false,
                "error": format!("No debug adapter descriptor for '{}'", debug_type),
            }));
        }
        let descriptor_type = descriptor
            .get("type")
            .and_then(|value| value.as_str())
            .unwrap_or("executable");
        if descriptor_type != "executable" {
            let _ = debug_manager_state.lock().map(|manager| {
                let _ = manager.terminate_session(&session_id);
            });
            return Ok(json!({
                "success": false,
                "error": format!("Unsupported debug adapter descriptor type '{}'", descriptor_type),
            }));
        }
        let command = descriptor
            .get("command")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string();
        let args = descriptor
            .get("args")
            .and_then(|value| value.as_array())
            .map(|values| {
                values
                    .iter()
                    .filter_map(|value| value.as_str().map(|s| s.to_string()))
                    .collect::<Vec<_>>()
            })
            .unwrap_or_default();
        let options = descriptor.get("options");
        let adapter_cwd = options
            .and_then(|value| value.get("cwd"))
            .and_then(|value| value.as_str())
            .map(|value| value.to_string());
        let adapter_env: HashMap<String, String> = options
            .and_then(|value| value.get("env"))
            .and_then(|value| value.as_object())
            .map(|map| {
                map.iter()
                    .filter_map(|(key, value)| {
                        value.as_str().map(|text| (key.clone(), text.to_string()))
                    })
                    .collect()
            })
            .unwrap_or_default();

        let pool_state = self.app_handle.state::<tokio::sync::RwLock<DebugAdapterPool>>();
        pool_state
            .inner()
            .read()
            .await
            .register_adapter_with_options(
                debug_type.clone(),
                command,
                args,
                adapter_cwd,
                adapter_env,
            )
            .await;
        let adapter = pool_state.inner().read().await.create_session(session.clone()).await?;
        adapter.initialize().await?;
        let mut events_rx = adapter.subscribe_events();
        let request = config
            .get("request")
            .and_then(|value| value.as_str())
            .unwrap_or("launch")
            .to_string();
        let config_clone = config.clone();
        let adapter_for_start = adapter.clone();
        let start_future = async move {
            if request == "attach" {
                adapter_for_start.attach(config_clone).await
            } else {
                adapter_for_start.launch(config_clone).await
            }
        };
        tokio::pin!(start_future);
        let mut initialized_seen = false;
        #[allow(unused_assignments)]
        let mut launch_result: Result<(), String> = Ok(());
        loop {
            tokio::select! {
                result = &mut start_future => {
                    launch_result = result;
                    break;
                }
                event = events_rx.recv() => {
                    match event {
                        Ok(event) => {
                            let event_name = event.get("event").and_then(|value| value.as_str()).unwrap_or("");
                            if event_name == "initialized" {
                                initialized_seen = true;
                                let _ = self.apply_session_breakpoints(&adapter).await;
                                let _ = adapter.configuration_done().await;
                            } else {
                                self.emit_debug_event(&session_id, event_name, event.get("body").cloned().unwrap_or(Value::Null));
                            }
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Lagged(skipped)) => {
                            warn!("Debug event stream lagged; skipped {} events", skipped);
                        }
                        Err(tokio::sync::broadcast::error::RecvError::Closed) => {
                            launch_result = Err("Debug adapter event stream closed".to_string());
                            break;
                        }
                    }
                }
            }
        }
        let _ = initialized_seen;
        if let Err(error) = launch_result {
            let _ = pool_state.inner().read().await.stop_session(&session_id).await;
            let _ = debug_manager_state.lock().map(|manager| {
                let _ = manager.terminate_session(&session_id);
            });
            return Ok(json!({ "success": false, "error": error }));
        }
        {
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            manager.update_session_state(&session_id, DebugState::Running)?;
        }
        let app_handle = self.app_handle.clone();
        let session_id_for_events = session_id.clone();
        tokio::spawn(async move {
            loop {
                match events_rx.recv().await {
                    Ok(event) => {
                        let event_name = event
                            .get("event")
                            .and_then(|value| value.as_str())
                            .unwrap_or("")
                            .to_string();
                        let body = event.get("body").cloned().unwrap_or(Value::Null);
                        let _ = app_handle.emit(
                            "debug-event",
                            json!({
                                "sessionId": session_id_for_events,
                                "event": event_name,
                                "body": body,
                            }),
                        );
                        if event_name == "terminated" {
                            let _ = app_handle.emit(
                                "debug-session-terminated",
                                json!({ "sessionId": session_id_for_events }),
                            );
                            break;
                        }
                    }
                    Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => continue,
                    Err(tokio::sync::broadcast::error::RecvError::Closed) => break,
                }
            }
        });
        let event_payload = json!({
            "id": session_id,
            "type": debug_type,
            "name": name,
            "workspaceFolder": folder,
            "configuration": config,
        });
        let _ = self.app_handle.emit(
            "debug-session-started",
            json!({
                "sessionId": session_id,
                "name": event_payload.get("name").cloned().unwrap_or(Value::Null),
                "type": debug_type,
                "configuration": event_payload.get("configuration").cloned().unwrap_or(Value::Null),
            }),
        );
        if self.ipc_manager.is_connected("main").await {
            let _ = self
                .ipc_manager
                .request("main", "debugSessionStarted", event_payload)
                .await;
        }
        Ok(json!({ "success": true, "sessionId": session_id }))
    }

    fn emit_debug_event(&self, session_id: &str, event: &str, body: Value) {
        let _ = self.app_handle.emit(
            "debug-event",
            json!({ "sessionId": session_id, "event": event, "body": body }),
        );
    }

    async fn apply_session_breakpoints(&self, adapter: &mrcode_dap::DebugAdapter) -> Result<(), String> {
        let breakpoints = {
            let debug_manager_state = self.app_handle.state::<std::sync::Mutex<DebugManager>>();
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            manager.get_all_breakpoints().unwrap_or_default()
        };
        for (file_path, entries) in breakpoints {
            let source_breakpoints: Vec<mrcode_dap::SourceBreakpoint> = entries
                .into_iter()
                .filter_map(|breakpoint| {
                    breakpoint.line.map(|line| mrcode_dap::SourceBreakpoint {
                        line,
                        column: breakpoint.column,
                        condition: None,
                        hit_condition: None,
                        log_message: None,
                    })
                })
                .collect();
            let source = json!({
                "name": std::path::Path::new(&file_path)
                    .file_name()
                    .and_then(|value| value.to_str())
                    .unwrap_or(""),
                "path": file_path,
            });
            let _ = adapter.set_breakpoints(source, source_breakpoints).await;
        }
        Ok(())
    }

    async fn stop_debugging_from_extension(&self, payload: Value) -> Result<Value, String> {
        let session_id = payload
            .get("sessionId")
            .and_then(|value| value.as_str())
            .filter(|value| !value.is_empty())
            .map(|value| value.to_string());
        let Some(session_id) = session_id else {
            return Ok(json!({ "success": true }));
        };
        let debug_manager_state = self.app_handle.state::<std::sync::Mutex<DebugManager>>();
        let session = {
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            manager.get_session(&session_id).ok()
        };
        {
            let pool_state = self.app_handle.state::<tokio::sync::RwLock<DebugAdapterPool>>();
            if let Some(adapter) = pool_state.inner().read().await.get_adapter(&session_id).await {
                let _ = adapter.disconnect().await;
            }
            let _ = pool_state.inner().read().await.stop_session(&session_id).await;
        }
        {
            let manager = debug_manager_state
                .lock()
                .map_err(|error| format!("Debug manager lock poisoned: {}", error))?;
            let _ = manager.terminate_session(&session_id);
        }
        let _ = self.app_handle.emit(
            "debug-session-terminated",
            json!({ "sessionId": session_id }),
        );
        if let Some(session) = session {
            if self.ipc_manager.is_connected("main").await {
                let event_payload = json!({
                    "id": session.id,
                    "type": session.adapter_type,
                    "name": session.name,
                    "configuration": { "type": session.adapter_type, "name": session.name, "request": "launch" },
                });
                let _ = self
                    .ipc_manager
                    .request("main", "debugSessionTerminated", event_payload)
                    .await;
            }
        }
        Ok(json!({ "success": true }))
    }

    async fn request_text_document_content(&self, uri: &str) -> Result<String, String> {
        let response = self
            .ipc_manager
            .request("main", "provideTextDocumentContent", json!({ "uri": uri }))
            .await?;
        if let Some(content) = response.get("content").and_then(|value| value.as_str()) {
            return Ok(content.to_string());
        }
        if let Some(error) = response.get("error").and_then(|value| value.as_str()) {
            return Err(error.to_string());
        }
        Err(format!("No content provider for {}", uri))
    }

    async fn virtual_document_content(
        &self, uri: &str,
    ) -> Result<Option<(String, String)>, String> {
        let scheme = uri_scheme(uri);
        let Some(scheme) = scheme else {
            return Ok(None);
        };
        if scheme == "file" {
            return Ok(None);
        }
        let content = if let Some(snapshot) = self.open_documents.read().await.get(uri).cloned() {
            snapshot
                .get("text")
                .and_then(|value| value.as_str())
                .map(|value| value.to_string())
                .unwrap_or_default()
        } else {
            self.request_text_document_content(uri).await?
        };
        let language_id = Self::detect_language_id(uri).to_string();
        Ok(Some((content, language_id)))
    }

    async fn host_terminal_id_for_manager(&self, manager_id: &str) -> Option<String> {
        let map = self.extension_terminals.read().await;
        map.iter()
            .find(|(_, value)| value.as_str() == manager_id)
            .map(|(key, _)| key.clone())
    }

    pub async fn forward_extension_terminal_input(
        &self, manager_id: &str, data: &str,
    ) -> Result<(), String> {
        let Some(host_terminal_id) = self.host_terminal_id_for_manager(manager_id).await else {
            return Err(format!("Extension terminal not found: {}", manager_id));
        };
        self.ipc_manager
            .request(
                "main",
                "terminalInput",
                json!({ "terminalId": host_terminal_id, "data": data }),
            )
            .await?;
        Ok(())
    }

    pub async fn forward_extension_terminal_ready(&self, manager_id: &str) -> Result<(), String> {
        let Some(host_terminal_id) = self.host_terminal_id_for_manager(manager_id).await else {
            return Err(format!("Extension terminal not found: {}", manager_id));
        };
        self.ipc_manager
            .request(
                "main",
                "terminalReady",
                json!({ "terminalId": host_terminal_id }),
            )
            .await?;
        Ok(())
    }

    pub async fn forward_extension_terminal_resize(
        &self, manager_id: &str, cols: u16, rows: u16,
    ) -> Result<(), String> {
        let Some(host_terminal_id) = self.host_terminal_id_for_manager(manager_id).await else {
            return Err(format!("Extension terminal not found: {}", manager_id));
        };
        self.ipc_manager
            .request(
                "main",
                "terminalDimensions",
                json!({ "terminalId": host_terminal_id, "cols": cols, "rows": rows }),
            )
            .await?;
        Ok(())
    }

    pub async fn notify_extension_terminal_closed_by_manager(&self, manager_id: &str) {
        let host_terminal_id = {
            let mut map = self.extension_terminals.write().await;
            let key = map
                .iter()
                .find(|(_, value)| value.as_str() == manager_id)
                .map(|(key, _)| key.clone());
            if let Some(key) = key.as_ref() {
                map.remove(key);
            }
            key
        };
        if let Some(host_terminal_id) = host_terminal_id {
            if self.ipc_manager.is_connected("main").await {
                let _ = self
                    .ipc_manager
                    .request(
                        "main",
                        "terminalClosed",
                        json!({ "terminalId": host_terminal_id }),
                    )
                    .await;
            }
        }
    }

    pub async fn reconnect_extension_host(&self) -> Result<(), String> {
        if self.ipc_manager.is_connected("main").await {
            return Ok(());
        }

        let outgoing_socket = self.outgoing_socket.read().await.clone();
        let incoming_socket = self.incoming_socket.read().await.clone();
        let extension_host_entry = self.extension_host_entry.read().await.clone();

        let (outgoing, incoming, entry) =
            match (outgoing_socket, incoming_socket, extension_host_entry) {
                (Some(o), Some(i), Some(e)) => (o, i, e),
                _ => return self.ensure_extension_host_started().await,
            };

        info!("[SessionManager] IPC disconnected, attempting reconnection...");

        {
            let mut manager = self.extension_host.lock().await;
            // Update state from process status before deciding what to do.
            manager.check_and_update_state();
            let current = manager.state();
            match current {
                mrcode_extension_host::ExtensionHostState::Running => {
                    // Process is still alive — just reconnect IPC below.
                }
                mrcode_extension_host::ExtensionHostState::Unhealthy => {
                    manager.restart_if_needed(&entry, &outgoing, &incoming).await?;
                }
                _ => {
                    return Err(format!(
                        "Extension host in unexpected state for reconnection: {:?}",
                        current
                    ));
                }
            }
        }

        self.ipc_manager.reconnect_outgoing("main", &outgoing).await?;

        info!("[SessionManager] Extension host reconnected successfully");
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn purge_stale_requests_expires_only_old_entries() {
        let pending: tokio::sync::RwLock<HashMap<String, (oneshot::Sender<Option<String>>, tokio::time::Instant)>> =
            tokio::sync::RwLock::new(HashMap::new());
        let (fresh_tx, _fresh_rx) = oneshot::channel();
        let (stale_tx, stale_rx) = oneshot::channel();
        {
            let mut map = pending.write().await;
            map.insert("fresh".to_string(), (fresh_tx, tokio::time::Instant::now()));
            map.insert(
                "stale".to_string(),
                (stale_tx, tokio::time::Instant::now() - Duration::from_secs(600)),
            );
        }

        let cutoff = tokio::time::Instant::now() - Duration::from_secs(STALE_REQUEST_TIMEOUT_SECS);
        let purged = purge_stale_requests(&pending, cutoff).await;
        assert_eq!(purged, 1);

        let map = pending.read().await;
        assert!(map.contains_key("fresh"));
        assert!(!map.contains_key("stale"));
        assert!(stale_rx.await.is_err());
    }

    #[test]
    fn uri_scheme_detects_virtual_and_file_uris() {
        assert_eq!(uri_scheme("untitled:Untitled-1"), Some("untitled".to_string()));
        assert_eq!(uri_scheme("file:///tmp/a.txt"), Some("file".to_string()));
        assert_eq!(uri_scheme("memory:/doc"), Some("memory".to_string()));
        assert_eq!(uri_scheme("/tmp/a.txt"), None);
        assert_eq!(uri_scheme("C:\\Users\\a.txt"), None);
    }

    #[test]
    fn classify_io_error_maps_common_kinds() {
        assert_eq!(
            classify_io_error(&io::Error::new(io::ErrorKind::NotFound, "missing")),
            "EntryNotFound"
        );
        assert_eq!(
            classify_io_error(&io::Error::new(io::ErrorKind::PermissionDenied, "denied")),
            "NoPermissions"
        );
        assert_eq!(
            classify_io_error(&io::Error::new(io::ErrorKind::Other, "other")),
            "Unavailable"
        );
    }
}
