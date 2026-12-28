/**
 * Session Manager
 *
 * Central coordinator for the entire application session.
 * Manages:
 * - Extension lifecycle (install, load, unload, delete)
 * - LSP/DAP server coordination
 * - Application state synchronization
 * - Event emission to UI
 */
mod configuration;
mod contributions;
mod documents;
mod extensions;
pub(crate) mod ipc;
mod ipc_providers;
pub(crate) mod webview;
mod workspace;

pub use contributions::ExtensionContributes;
pub use extensions::{
    ExtensionContribution, ExtensionSnippet, InstalledExtension, VscodeExtensionCandidate,
};
pub(crate) use extensions::parse_jsonc;

use globset::{Glob, GlobSet, GlobSetBuilder};
use ignore::WalkBuilder;
use notify::event::{CreateKind, ModifyKind, RemoveKind};
use notify::{Event, EventKind, RecommendedWatcher, RecursiveMode, Watcher};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::cmp::Ordering;
use std::collections::{HashMap, VecDeque};
use std::env;
use std::path::{Path, PathBuf};
use std::sync::atomic::AtomicBool;
use std::sync::Arc;
use tauri::{AppHandle, Emitter};
use tokio::sync::{oneshot, RwLock};

use configuration::ConfigurationStore;
use mrcode_core::AppDirectories;
use mrcode_dap::DebugAdapterPool;
use mrcode_extension_host::PathValidator;
use mrcode_extension_host::{ExtensionHostManager, IpcManager, SecretStorage};
use mrcode_lsp::{LspServerPool, LspServerStrategy};
use tracing::{error, info, warn};

/// STATE MACHINE: SessionLifecycle
///
/// Tracks the overall lifecycle of the application session, from creation
/// through initialization to eventual shutdown.
///
/// State Diagram:
///
///   Uninitialized ──► Initializing ──► Ready ──► ShuttingDown ──► Shutdown
///                         │                          ▲
///                         │ (error)                  │
///                         ▼                          │
///                       Error ───────────────────────┘
///                         │
///                         │ (retry)
///                         ▼
///                     Initializing
///
/// Transitions:
///   Uninitialized -> Initializing  (initialize() called)
///   Initializing  -> Ready         (extension host started, extensions loaded, state emitted)
///   Initializing  -> Error         (host startup timeout, spawn failure, or scan failure)
///   Ready         -> ShuttingDown  (shutdown() called)
///   ShuttingDown  -> Shutdown      (all extensions unloaded, host stopped)
///   Error         -> Initializing  (retry initialization)
///   Error         -> ShuttingDown  (cleanup after unrecoverable error)
///
/// Concurrency Invariant:
///   SessionLifecycle is stored in Arc<RwLock<SessionLifecycle>>, separate from
///   the main SessionState RwLock. This avoids holding both locks simultaneously.
///   Writers must acquire the write lock before transitioning.
///   Readers (e.g., IPC handlers checking if session is Ready) only need read lock.
///   The RwLock ensures that concurrent state checks and transitions are atomic.
///
/// Interruption Table:
/// ┌───────────────┬──────────────────────────────────────────────────────────┐
/// │ State         │ What happens on crash/error + recovery                  │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ Uninitialized │ Safe. No resources allocated. App just created.         │
/// │               │ If app crashes: nothing to clean up.                    │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ Initializing  │ Extension host may be partially started.               │
/// │               │ IPC sockets may be created but host not ready.         │
/// │               │ Extensions may be partially scanned/loaded.            │
/// │               │ Incoming IPC requests during this state MUST be        │
/// │               │ rejected (guard check in handle_incoming_request).     │
/// │               │ If host startup times out (30s): -> Error.             │
/// │               │ If app crashes: child process orphaned, OS reaps.      │
/// │               │ Recovery: transition to Error, caller can retry.       │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ Ready         │ Normal operation. All subsystems running.              │
/// │               │ If extension host crashes: detected on next command.   │
/// │               │   Backend state becomes stale (extensions shown active).│
/// │               │   Host manager transitions to Unhealthy/Crashed.       │
/// │               │   Session stays Ready (host crash != session crash).   │
/// │               │ If app crashes: all child processes orphaned.          │
/// │               │ If Tauri webview closes: backend keeps running,        │
/// │               │   events emitted to nobody, pending UI requests leak.  │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ ShuttingDown  │ Extensions being unloaded sequentially.               │
/// │               │ If unload_extension() fails for one: error logged,    │
/// │               │   shutdown continues with remaining extensions.        │
/// │               │   Status bar items may not be cleaned up.             │
/// │               │ If app crashes mid-shutdown: child processes orphaned. │
/// │               │ -> Shutdown after best-effort cleanup.                 │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ Shutdown      │ Terminal state. All resources released.               │
/// │               │ Extension host process stopped. IPC sockets closed.   │
/// ├───────────────┼──────────────────────────────────────────────────────────┤
/// │ Error         │ Initialization or runtime error occurred.             │
/// │               │ Partial resources may exist (host process, sockets).  │
/// │               │ Before retrying: should stop host and clear state.    │
/// │               │ Can transition to Initializing (retry) or            │
/// │               │ ShuttingDown (give up and clean up).                  │
/// └───────────────┴──────────────────────────────────────────────────────────┘
///
/// Cross-Layer Impact:
///   When session is in Error or ShuttingDown:
///   - Frontend may still be showing stale state from last Ready period
///   - Extension host may be dead or partially alive
///   - IPC requests from frontend will be rejected
///   - User sees: commands fail, UI may show loading state
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum SessionLifecycle {
    Uninitialized,
    Initializing,
    Ready,
    ShuttingDown,
    Shutdown,
    Error,
}

impl SessionLifecycle {
    /// Validates whether a transition from the current state to `to` is allowed.
    fn can_transition_to(&self, to: SessionLifecycle) -> bool {
        matches!(
            (self, to),
            (SessionLifecycle::Uninitialized, SessionLifecycle::Initializing)
                | (SessionLifecycle::Initializing, SessionLifecycle::Ready)
                | (SessionLifecycle::Initializing, SessionLifecycle::Error)
                | (SessionLifecycle::Ready, SessionLifecycle::ShuttingDown)
                | (SessionLifecycle::ShuttingDown, SessionLifecycle::Shutdown)
                | (SessionLifecycle::Error, SessionLifecycle::Initializing)
                | (SessionLifecycle::Error, SessionLifecycle::ShuttingDown)
        )
    }
}

/// Application session state
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionState {
    pub workspace_folders: Vec<PathBuf>,
    #[serde(default)]
    pub recent_projects: Vec<PathBuf>,
    pub active_extensions: Vec<ExtensionInfo>,
    pub installed_extensions: Vec<ExtensionInfo>,
    pub available_commands: Vec<String>,
    pub status_bar_items: Vec<StatusBarItemState>,
    pub lifecycle: String,
}

/// Extension information
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExtensionInfo {
    pub id: String,
    pub name: String,
    pub version: String,
    pub publisher: String,
    pub description: Option<String>,
    pub enabled: bool,
    pub active: bool,
    pub categories: Vec<String>,
    pub dependencies: Vec<String>,
    pub repository: Option<String>,
    pub activation_events: Vec<String>,
    pub commands: Vec<String>,
    #[serde(default)]
    pub contributes: Option<ExtensionContributes>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusBarItemState {
    pub id: String,
    pub owner: String,
    pub text: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub tooltip: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub color: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub command: Option<StatusBarCommand>,
    pub alignment: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub priority: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct StatusBarCommand {
    pub id: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub arguments: Option<Vec<Value>>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct PositionPayload {
    line: usize,
    character: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct RangePayload {
    start: PositionPayload,
    end: PositionPayload,
}

impl RangePayload {
    fn from_position(pos: PositionPayload) -> Self {
        Self { start: pos.clone(), end: pos }
    }
}

#[derive(Debug, Clone, Deserialize)]
struct TextEditPayload {
    range: RangePayload,
    #[serde(rename = "newText")]
    new_text: String,
}

#[derive(Debug, Clone)]
struct StatusMessageEntry {
    #[allow(dead_code)]
    text: String,
}

#[derive(Debug, Clone)]
struct OutputChannelEntry {
    #[allow(dead_code)]
    name: String,
    lines: VecDeque<String>,
    visible: bool,
}

#[derive(Debug, Clone)]
struct StatusBarEntry {
    id: String,
    text: String,
    tooltip: Option<String>,
    color: Option<String>,
    command: Option<StatusBarCommand>,
    alignment: StatusBarAlignment,
    priority: Option<f64>,
    visible: bool,
    owner: String,
}

impl StatusBarEntry {
    fn new(id: String, owner: String) -> Self {
        Self {
            id,
            text: String::new(),
            tooltip: None,
            color: None,
            command: None,
            alignment: StatusBarAlignment::Left,
            priority: None,
            visible: false,
            owner,
        }
    }

    fn to_state(&self) -> StatusBarItemState {
        StatusBarItemState {
            id: self.id.clone(),
            owner: self.owner.clone(),
            text: self.text.clone(),
            tooltip: self.tooltip.clone(),
            color: self.color.clone(),
            command: self.command.clone(),
            alignment: self.alignment.as_str().to_string(),
            priority: self.priority,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum StatusBarAlignment {
    Left,
    Right,
}

impl StatusBarAlignment {
    fn from_i32(value: i32) -> Self {
        match value {
            2 => StatusBarAlignment::Right,
            _ => StatusBarAlignment::Left,
        }
    }

    fn as_str(&self) -> &'static str {
        match self {
            StatusBarAlignment::Left => "left",
            StatusBarAlignment::Right => "right",
        }
    }

    fn sort_value(&self) -> i32 {
        match self {
            StatusBarAlignment::Left => 0,
            StatusBarAlignment::Right => 1,
        }
    }
}

#[allow(dead_code)]
fn default_true() -> bool {
    true
}

/// Session events emitted to the UI
#[derive(Debug, Clone, Serialize)]
#[serde(tag = "type", content = "data")]
pub enum SessionEvent {
    /// Extension was installed
    ExtensionInstalled { extension_id: String },

    /// Extension was loaded/activated
    ExtensionLoaded { extension_id: String },

    /// Extension was unloaded/deactivated
    ExtensionUnloaded { extension_id: String },

    /// Extension was deleted
    ExtensionDeleted { extension_id: String },

    /// Extension list changed
    ExtensionsChanged { extensions: Vec<ExtensionInfo> },

    /// Workspace folder added
    WorkspaceFolderAdded { path: PathBuf },

    /// Workspace folder removed
    WorkspaceFolderRemoved { path: PathBuf },

    /// Session state changed
    StateChanged { state: SessionState },

    /// Available commands changed
    CommandsChanged { commands: Vec<String> },

    /// Status bar items changed
    StatusBarItems { items: Vec<StatusBarItemState> },

    /// Window message request
    WindowMessage { level: String, message: String, actions: Option<Vec<String>> },

    /// Window message with actionable items (awaiting user response)
    WindowActionRequest {
        id: String,
        level: String,
        message: String,
        actions: Vec<String>,
        #[serde(default)]
        detail: Option<String>,
        #[serde(default)]
        modal: bool,
    },

    /// Status bar transient message shown
    StatusBarMessageShown { id: String, text: String },

    /// Status bar transient message cleared
    StatusBarMessageCleared { id: String },

    /// Output channel registered
    OutputChannelRegistered { channel: String },

    /// Output channel received new content
    OutputChannelAppended { channel: String, value: String },

    /// Output channel cleared
    OutputChannelCleared { channel: String },

    /// Output channel disposed
    OutputChannelDisposed { channel: String },

    /// Output channel visibility toggled
    OutputChannelVisibility { channel: String, visible: bool },

    /// Tree view reveal request from extension host
    TreeViewReveal { view_id: String, element: Value, options: Value },

    /// Webview sidebar view state updated
    WebviewViewUpdated { view_id: String, state: Value },

    /// Webview sidebar view disposed
    WebviewViewDisposed { view_id: String },

    /// Message from extension to a webview sidebar view
    WebviewViewMessage { view_id: String, message: Value },

    /// Webview panel created
    WebviewPanelCreated { panel_id: String, state: Value },

    /// Webview panel state updated
    WebviewPanelUpdated { panel_id: String, state: Value },

    /// Webview panel disposed
    WebviewPanelDisposed { panel_id: String },

    /// Message from extension to a webview panel
    WebviewPanelMessage { panel_id: String, message: Value },

    /// Request to open the settings UI
    OpenSettings,

    /// Configuration changed
    ConfigurationChanged { section: Option<String>, key: Option<String> },

    /// Document content changed
    DocumentChanged {
        path: String,
        version: i32,
        #[serde(skip_serializing_if = "Option::is_none")]
        content: Option<String>,
        #[serde(skip_serializing_if = "Option::is_none")]
        is_dirty: Option<bool>,
    },

    /// Virtual document content updated by a TextDocumentContentProvider
    TextDocumentContentUpdated { uri: String, content: String },

    /// Request to open a file in the editor (e.g. window.showTextDocument)
    OpenFile { path: String, options: Option<serde_json::Value> },

    /// Editor decorations updated
    EditorDecorations { uri: String, key: String, decorations: Value },

    /// Quick pick selection required
    QuickPickRequest {
        id: String,
        items: Vec<Value>,
        can_pick_many: bool,
        place_holder: Option<String>,
        title: Option<String>,
        match_on_description: bool,
        match_on_detail: bool,
        #[serde(default)]
        value: Option<String>,
        #[serde(default)]
        buttons: Vec<Value>,
        #[serde(default)]
        active_indices: Vec<usize>,
        #[serde(default)]
        selected_indices: Vec<usize>,
        #[serde(default)]
        busy: bool,
        #[serde(default = "default_true")]
        enabled: bool,
        #[serde(default)]
        step: Option<u32>,
        #[serde(default)]
        total_steps: Option<u32>,
        #[serde(default)]
        ignore_focus_out: bool,
        #[serde(default)]
        host_mode: bool,
    },

    /// Quick pick live state update
    QuickPickUpdated { id: String, state: Value },

    /// Input box value requested
    InputBoxRequest {
        id: String,
        prompt: Option<String>,
        place_holder: Option<String>,
        value: Option<String>,
        password: bool,
        value_selection: Option<(usize, usize)>,
        #[serde(default)]
        validation_message: Option<String>,
        #[serde(default)]
        title: Option<String>,
        #[serde(default)]
        step: Option<u32>,
        #[serde(default)]
        total_steps: Option<u32>,
        #[serde(default)]
        busy: bool,
        #[serde(default = "default_true")]
        enabled: bool,
        #[serde(default)]
        ignore_focus_out: bool,
        #[serde(default)]
        buttons: Vec<Value>,
    },

    /// Input box live state update
    InputBoxUpdated { id: String, state: Value },

    /// Progress notification started
    ProgressStarted {
        id: String,
        location: Value,
        title: Option<String>,
        cancellable: bool,
    },

    /// Progress notification updated
    ProgressUpdated {
        id: String,
        message: Option<String>,
        increment: Option<f64>,
    },

    /// Progress notification ended
    ProgressEnded { id: String },

    /// Execute command request from extension host
    ExecuteCommandRequest { id: String, command: String, args: Vec<Value> },

    /// Language feature provider registered
    ProviderRegistered {
        provider_type: String,
        provider_id: String,
        owner: String,
        selector: Value,
        trigger_characters: Option<Vec<String>>,
        metadata: Option<Value>,
    },

    /// Language feature provider unregistered
    ProviderUnregistered { provider_id: String },

    /// Language configuration changed
    LanguageConfigurationChanged { language: String, configuration: Value },

    /// Diagnostics updated
    DiagnosticsUpdated { uri: String, diagnostics: Value },

    /// Diagnostics cleared
    DiagnosticsCleared { uri: String },

    /// Context key changed (setContext)
    ContextChanged { key: String, value: Value },

    /// Request to show an open-folder dialog (from extension host)
    OpenFolderDialog,

    /// Request to show an open-file dialog (from extension host)
    OpenFileDialog,

    /// Request to open a specific folder path (from extension host)
    OpenFolder { uri: String },
}

/// Central session manager
pub struct SessionManager {
    app_handle: AppHandle,
    state: Arc<RwLock<SessionState>>,
    extension_host: Arc<tokio::sync::Mutex<ExtensionHostManager>>,
    ipc_manager: Arc<IpcManager>,
    lsp_pool: Arc<RwLock<LspServerPool>>,
    debug_pool: Arc<RwLock<DebugAdapterPool>>,
    app_dirs: AppDirectories,
    command_map: Arc<RwLock<HashMap<String, Vec<String>>>>,
    status_bar_items: Arc<RwLock<HashMap<String, StatusBarEntry>>>,
    pending_message_requests: Arc<RwLock<HashMap<String, PendingRequest<Option<String>>>>>,
    pending_quick_pick_requests: Arc<RwLock<HashMap<String, PendingRequest<Option<Value>>>>>,
    pending_execute_command_requests: Arc<RwLock<HashMap<String, PendingRequest<Option<Value>>>>>,
    pending_input_requests: Arc<RwLock<HashMap<String, PendingRequest<Option<String>>>>>,
    status_messages: Arc<RwLock<HashMap<String, StatusMessageEntry>>>,
    output_channels: Arc<RwLock<HashMap<String, OutputChannelEntry>>>,
    active_output_channel: Arc<RwLock<Option<String>>>,
    configuration: Arc<RwLock<ConfigurationStore>>,
    document_versions: Arc<RwLock<HashMap<String, i32>>>,
    open_documents: Arc<RwLock<HashMap<String, Value>>>,
    active_editor: Arc<RwLock<Option<String>>>,
    editor_decorations: Arc<RwLock<HashMap<String, HashMap<String, Value>>>>,
    decoration_types: Arc<RwLock<HashMap<String, Value>>>,
    extension_watchers: Arc<tokio::sync::Mutex<HashMap<String, RecommendedWatcher>>>,
    workspace_configurations: Arc<RwLock<HashMap<String, crate::commands::WorkspaceConfiguration>>>,
    file_decoration_providers: Arc<RwLock<Vec<crate::commands::FileDecorationProvider>>>,
    file_decorations: Arc<RwLock<HashMap<String, Vec<crate::commands::FileDecoration>>>>,
    file_decorations_by_uri: Arc<RwLock<FileDecorationsByUri>>,
    extension_host_ready: Arc<tokio::sync::Notify>,
    shutdown_notify: Arc<tokio::sync::Notify>,
    shutdown_once: Arc<tokio::sync::OnceCell<()>>,
    initialized: Arc<tokio::sync::OnceCell<()>>,
    lifecycle: Arc<RwLock<SessionLifecycle>>,
    secrets: Arc<SecretStorage>,
    path_validator: Arc<RwLock<PathValidator>>,
    outgoing_socket: Arc<RwLock<Option<String>>>,
    incoming_socket: Arc<RwLock<Option<String>>>,
    extension_host_entry: Arc<RwLock<Option<String>>>,
    extension_host_start_lock: Arc<tokio::sync::Mutex<()>>,
    auto_start_loaded: Arc<AtomicBool>,
    auto_start_lock: Arc<tokio::sync::Mutex<()>>,
    webview_views: Arc<RwLock<HashMap<String, webview::WebviewViewState>>>,
    webview_panels: Arc<RwLock<HashMap<String, webview::WebviewPanelState>>>,
    extension_terminals: Arc<RwLock<HashMap<String, String>>>,
    extension_env_collections: Arc<RwLock<HashMap<String, Value>>>,
}

type PendingRequest<T> = (oneshot::Sender<T>, tokio::time::Instant);
type FileDecorationsByUri = HashMap<String, HashMap<String, Vec<crate::commands::FileDecoration>>>;

fn show_native_notification(title: &str, body: &str) -> Result<(), String> {
    use std::process::{Command, Stdio};

    #[cfg(target_os = "linux")]
    {
        let mut child = Command::new("notify-send")
            .arg("--app-name=MRCode")
            .arg(title)
            .arg(body)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to show notification: {e}"))?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }

    #[cfg(target_os = "macos")]
    {
        let escape = |value: &str| value.replace('\\', "\\\\").replace('"', "\\\"");
        let script = format!(
            "display notification \"{}\" with title \"{}\"",
            escape(body),
            escape(title)
        );
        let mut child = Command::new("osascript")
            .arg("-e")
            .arg(script)
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to show notification: {e}"))?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }

    #[cfg(target_os = "windows")]
    {
        use base64::Engine;
        let title = base64::engine::general_purpose::STANDARD.encode(title.as_bytes());
        let body = base64::engine::general_purpose::STANDARD.encode(body.as_bytes());
        let script = format!(
            "Add-Type -AssemblyName System.Runtime.WindowsRuntime; $null = [Windows.UI.Notifications.ToastNotificationManager, Windows.UI.Notifications, ContentType = WindowsRuntime]; $null = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]; $title = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{title}')); $body = [Text.Encoding]::UTF8.GetString([Convert]::FromBase64String('{body}')); $xml = [Windows.Data.Xml.Dom.XmlDocument, Windows.Data.Xml.Dom.XmlDocument, ContentType = WindowsRuntime]::new(); $xml.LoadXml('<toast><visual><binding template=\"ToastText02\"><text id=\"1\"></text><text id=\"2\"></text></binding></visual></toast>'); $texts = $xml.GetElementsByTagName('text'); $texts.Item(0).AppendChild($xml.CreateTextNode($title)) | Out-Null; $texts.Item(1).AppendChild($xml.CreateTextNode($body)) | Out-Null; [Windows.UI.Notifications.ToastNotificationManager]::CreateToastNotifier('MRCode').Show([Windows.UI.Notifications.ToastNotification]::new($xml))"
        );
        let mut child = Command::new("powershell")
            .args(["-NoProfile", "-NonInteractive", "-Command", &script])
            .stdin(Stdio::null())
            .stdout(Stdio::null())
            .stderr(Stdio::null())
            .spawn()
            .map_err(|e| format!("Failed to show notification: {e}"))?;
        std::thread::spawn(move || {
            let _ = child.wait();
        });
        Ok(())
    }

    #[cfg(not(any(target_os = "linux", target_os = "macos", target_os = "windows")))]
    {
        let _ = (title, body);
        Err("OS notifications are not supported on this platform".to_string())
    }
}

fn split_glob_pattern_list(input: &str) -> Vec<String> {
    let mut patterns = Vec::new();
    let mut current = String::new();
    let mut brace_depth = 0usize;
    let mut bracket_depth = 0usize;
    for character in input.trim().chars() {
        match character {
            '{' => brace_depth += 1,
            '}' => brace_depth = brace_depth.saturating_sub(1),
            '[' => bracket_depth += 1,
            ']' => bracket_depth = bracket_depth.saturating_sub(1),
            ',' if brace_depth == 0 && bracket_depth == 0 => {
                let segment = current.trim();
                if !segment.is_empty() {
                    patterns.push(segment.to_string());
                }
                current.clear();
                continue;
            }
            _ => {}
        }
        current.push(character);
    }
    let segment = current.trim();
    if !segment.is_empty() {
        patterns.push(segment.to_string());
    }
    patterns
}

impl SessionManager {
    const CORE_COMMAND_OWNER: &'static str = "__core__";
    const OUTPUT_CHANNEL_MAX_LINES: usize = 2000;

    pub fn new(
        app_handle: AppHandle, app_dirs: AppDirectories, path_validator: Arc<RwLock<PathValidator>>,
    ) -> Self {
        let state = Arc::new(RwLock::new(SessionState {
            workspace_folders: Vec::new(),
            recent_projects: Vec::new(),
            active_extensions: Vec::new(),
            installed_extensions: Vec::new(),
            available_commands: Vec::new(),
            status_bar_items: Vec::new(),
            lifecycle: "Uninitialized".to_string(),
        }));

        let extension_host =
            Arc::new(tokio::sync::Mutex::new(ExtensionHostManager::new("main".to_string())));

        let ipc_manager = Arc::new(IpcManager::new());

        let lsp_pool = Arc::new(RwLock::new(LspServerPool::new(LspServerStrategy::OnePerLanguage)));
        let debug_pool = Arc::new(RwLock::new(DebugAdapterPool::new()));

        let configuration_store = match ConfigurationStore::default_in_dir(&app_dirs.storage_dir) {
            Ok(store) => store,
            Err(err) => {
                warn!("Failed to load configuration: {}", err);
                ConfigurationStore::empty(app_dirs.storage_dir.join("settings.json"))
            }
        };

        Self {
            app_handle,
            state,
            extension_host,
            ipc_manager,
            lsp_pool,
            debug_pool,
            app_dirs,
            command_map: Arc::new(RwLock::new(HashMap::new())),
            status_bar_items: Arc::new(RwLock::new(HashMap::new())),
            pending_message_requests: Arc::new(RwLock::new(HashMap::new())),
            pending_quick_pick_requests: Arc::new(RwLock::new(HashMap::new())),
            pending_execute_command_requests: Arc::new(RwLock::new(HashMap::new())),
            pending_input_requests: Arc::new(RwLock::new(HashMap::new())),
            status_messages: Arc::new(RwLock::new(HashMap::new())),
            output_channels: Arc::new(RwLock::new(HashMap::new())),
            active_output_channel: Arc::new(RwLock::new(None)),
            configuration: Arc::new(RwLock::new(configuration_store)),
            document_versions: Arc::new(RwLock::new(HashMap::new())),
            open_documents: Arc::new(RwLock::new(HashMap::new())),
            active_editor: Arc::new(RwLock::new(None)),
            editor_decorations: Arc::new(RwLock::new(HashMap::new())),
            decoration_types: Arc::new(RwLock::new(HashMap::new())),
            extension_watchers: Arc::new(tokio::sync::Mutex::new(HashMap::new())),
            workspace_configurations: Arc::new(RwLock::new(HashMap::new())),
            file_decoration_providers: Arc::new(RwLock::new(Vec::new())),
            file_decorations: Arc::new(RwLock::new(HashMap::new())),
            file_decorations_by_uri: Arc::new(RwLock::new(HashMap::new())),
            extension_host_ready: Arc::new(tokio::sync::Notify::new()),
            shutdown_notify: Arc::new(tokio::sync::Notify::new()),
            shutdown_once: Arc::new(tokio::sync::OnceCell::new()),
            initialized: Arc::new(tokio::sync::OnceCell::new()),
            lifecycle: Arc::new(RwLock::new(SessionLifecycle::Uninitialized)),
            secrets: Arc::new(SecretStorage::new()),
            path_validator,
            outgoing_socket: Arc::new(RwLock::new(None)),
            incoming_socket: Arc::new(RwLock::new(None)),
            extension_host_entry: Arc::new(RwLock::new(None)),
            extension_host_start_lock: Arc::new(tokio::sync::Mutex::new(())),
            auto_start_loaded: Arc::new(AtomicBool::new(false)),
            auto_start_lock: Arc::new(tokio::sync::Mutex::new(())),
            webview_views: Arc::new(RwLock::new(HashMap::new())),
            webview_panels: Arc::new(RwLock::new(HashMap::new())),
            extension_terminals: Arc::new(RwLock::new(HashMap::new())),
            extension_env_collections: Arc::new(RwLock::new(HashMap::new())),
        }
    }

    /// Returns the current session lifecycle state.
    pub async fn lifecycle(&self) -> SessionLifecycle {
        *self.lifecycle.read().await
    }

    /// Transitions the session lifecycle state. Logs invalid transitions.
    async fn transition_lifecycle(&self, to: SessionLifecycle) -> Result<(), String> {
        let mut lifecycle = self.lifecycle.write().await;
        if lifecycle.can_transition_to(to) {
            info!("Lifecycle: {:?} -> {:?}", *lifecycle, to);
            *lifecycle = to;
            Ok(())
        } else {
            let msg = format!("Invalid lifecycle transition: {:?} -> {:?}", *lifecycle, to);
            error!("{}", msg);
            Err(msg)
        }
    }

    pub async fn sync_configuration(&self, settings: Value) -> Result<(), String> {
        let changed_keys = {
            let mut store = self.configuration.write().await;
            store.merge_global(settings)?
        };
        if changed_keys.is_empty() {
            return Ok(());
        }
        self.emit_event(SessionEvent::ConfigurationChanged { section: None, key: None });
        if self.ipc_manager.is_connected("main").await {
            let payload = json!({
                "section": null,
                "key": null,
                "keys": changed_keys,
            });
            if let Err(err) = self
                .ipc_manager
                .request("main", "configuration-changed", payload)
                .await
            {
                warn!(
                    "[SessionManager] Failed to notify extension host of configuration sync: {}",
                    err
                );
            }
        }
        Ok(())
    }

    pub async fn get_user_configuration(&self) -> Value {
        self.configuration.read().await.user_flat()
    }

    pub async fn set_core_configuration_defaults(&self, settings: Value) -> Result<(), String> {
        self.configuration.write().await.set_core_defaults(settings)
    }

    pub(crate) async fn show_os_notification(
        &self, title: String, body: String, _level: String,
    ) -> Result<(), String> {
        show_native_notification(&title, &body)
    }

    pub(crate) async fn notify_configuration_changed(
        &self, section: Option<String>, key: Option<String>, value: Option<Value>,
    ) {
        self.emit_event(SessionEvent::ConfigurationChanged {
            section: section.clone(),
            key: key.clone(),
        });
        if !self.ipc_manager.is_connected("main").await {
            return;
        }
        let payload = json!({
            "section": section,
            "key": key,
            "value": value,
        });
        if let Err(err) = self
            .ipc_manager
            .request("main", "configuration-changed", payload)
            .await
        {
            warn!(
                "[SessionManager] Failed to notify extension host of configuration change: {}",
                err
            );
        }
    }

    /// Emit an event to the UI
    fn emit_event(&self, event: SessionEvent) {
        if let Err(e) = self.app_handle.emit("session-event", &event) {
            warn!("Failed to emit event: {}", e);
        }
    }

    /// Initialize the session and load extensions
    pub async fn initialize(&self) -> Result<(), String> {
        if self.initialized.get().is_some() {
            info!("Already initialized, skipping");
            return Ok(());
        }

        self.initialized
            .get_or_try_init(|| async {
                let current = *self.lifecycle.read().await;
                if current == SessionLifecycle::Ready {
                    info!("Already ready, skipping initialization");
                    return Ok(());
                }

                self.transition_lifecycle(SessionLifecycle::Initializing).await?;

                info!("Initializing session...");

                self.restore_workspace_state().await;

                if let Err(e) = self.scan_extensions().await {
                    let _ = self.transition_lifecycle(SessionLifecycle::Error).await;
                    return Err(e);
                }

                let has_enabled_extensions = self
                    .get_installed_extensions()
                    .await
                    .iter()
                    .any(|ext| ext.enabled);
                if has_enabled_extensions {
                    info!("Starting Extension Host...");
                    if let Err(e) = self.ensure_extension_host_started().await {
                        let _ = self.transition_lifecycle(SessionLifecycle::Error).await;
                        return Err(e);
                    }
                } else {
                    info!("No extensions installed; deferring Extension Host startup");
                }

                self.transition_lifecycle(SessionLifecycle::Ready).await?;

                let state = self.get_state().await;
                self.emit_event(SessionEvent::StateChanged { state });

                info!("Session initialized");
                Ok(())
            })
            .await
            .map(|_| ())
    }

    async fn show_status_bar_message(&self, id: &str, text: &str) -> Result<(), String> {
        {
            let mut map = self.status_messages.write().await;
            map.insert(id.to_string(), StatusMessageEntry { text: text.to_string() });
        }

        self.emit_event(SessionEvent::StatusBarMessageShown {
            id: id.to_string(),
            text: text.to_string(),
        });

        Ok(())
    }

    async fn clear_status_bar_message(&self, id: &str) -> Result<(), String> {
        let removed = {
            let mut map = self.status_messages.write().await;
            map.remove(id).is_some()
        };

        if removed {
            self.emit_event(SessionEvent::StatusBarMessageCleared { id: id.to_string() });
        }

        Ok(())
    }

    async fn append_output_channel(&self, channel: &str, value: &str) -> Result<(), String> {
        let mut new_channel = false;
        {
            let mut map = self.output_channels.write().await;
            let entry = map.entry(channel.to_string()).or_insert_with(|| {
                new_channel = true;
                OutputChannelEntry { name: channel.to_string(), lines: VecDeque::new(), visible: false }
            });

            entry.lines.push_back(value.to_string());
            while entry.lines.len() > Self::OUTPUT_CHANNEL_MAX_LINES {
                entry.lines.pop_front();
            }
        }

        if new_channel {
            self.emit_event(SessionEvent::OutputChannelRegistered { channel: channel.to_string() });
        }

        self.emit_event(SessionEvent::OutputChannelAppended {
            channel: channel.to_string(),
            value: value.to_string(),
        });

        Ok(())
    }

    async fn clear_output_channel(&self, channel: &str) -> Result<(), String> {
        let cleared = {
            let mut map = self.output_channels.write().await;
            if let Some(entry) = map.get_mut(channel) {
                if !entry.lines.is_empty() {
                    entry.lines.clear();
                    true
                } else {
                    false
                }
            } else {
                false
            }
        };

        if cleared {
            self.emit_event(SessionEvent::OutputChannelCleared { channel: channel.to_string() });
        }

        Ok(())
    }

    async fn dispose_output_channel(&self, channel: &str) -> Result<(), String> {
        let mut next_channel: Option<String> = None;
        let removed = {
            let mut map = self.output_channels.write().await;
            if map.remove(channel).is_some() {
                next_channel = map.keys().next().cloned();
                true
            } else {
                false
            }
        };

        if removed {
            {
                let mut active = self.active_output_channel.write().await;
                if active.as_deref() == Some(channel) {
                    *active = next_channel.clone();
                }
            }

            self.emit_event(SessionEvent::OutputChannelDisposed { channel: channel.to_string() });

            if let Some(next) = next_channel {
                self.emit_event(SessionEvent::OutputChannelVisibility {
                    channel: next,
                    visible: true,
                });
            }
        }

        Ok(())
    }

    async fn set_output_channel_visibility(
        &self, channel: &str, visible: bool,
    ) -> Result<(), String> {
        let mut new_channel = false;
        {
            let mut map = self.output_channels.write().await;
            let entry = map.entry(channel.to_string()).or_insert_with(|| {
                new_channel = true;
                OutputChannelEntry { name: channel.to_string(), lines: VecDeque::new(), visible: false }
            });
            entry.visible = visible;
        }

        if new_channel {
            self.emit_event(SessionEvent::OutputChannelRegistered { channel: channel.to_string() });
        }

        if visible {
            let mut active = self.active_output_channel.write().await;
            *active = Some(channel.to_string());
        } else {
            let mut active = self.active_output_channel.write().await;
            if active.as_deref() == Some(channel) {
                *active = None;
            }
        }

        self.emit_event(SessionEvent::OutputChannelVisibility {
            channel: channel.to_string(),
            visible,
        });

        Ok(())
    }

    fn split_patterns(input: &str, fallback: &str) -> Vec<String> {
        let mut patterns = split_glob_pattern_list(input);
        if patterns.is_empty() {
            patterns.push(fallback.to_string());
        }
        patterns
    }

    fn split_patterns_opt(input: Option<&str>) -> Vec<String> {
        input.map(split_glob_pattern_list).unwrap_or_default()
    }

    fn build_glob_set(patterns: &[String]) -> Result<Option<GlobSet>, String> {
        if patterns.is_empty() {
            return Ok(None);
        }

        let mut builder = GlobSetBuilder::new();
        for pattern in patterns {
            let glob = Glob::new(pattern)
                .map_err(|e| format!("Invalid glob pattern '{}': {}", pattern, e))?;
            builder.add(glob);
        }

        let set = builder.build().map_err(|e| format!("Failed to build glob set: {}", e))?;
        Ok(Some(set))
    }

    fn matches_glob(set: &Option<GlobSet>, path: &Path) -> bool {
        match set {
            Some(globs) => globs.is_match(path),
            None => true,
        }
    }

    fn matches_glob_optional(set: &Option<GlobSet>, path: &Path) -> bool {
        match set {
            Some(globs) => globs.is_match(path),
            None => false,
        }
    }

    fn matches_glob_arc(set: &Option<Arc<GlobSet>>, path: &Path) -> bool {
        match set {
            Some(globs) => globs.is_match(path),
            None => true,
        }
    }

    async fn find_workspace_files(
        &self, include_patterns: &[String], exclude_patterns: &[String], max_results: usize,
    ) -> Result<Vec<String>, String> {
        let include_glob = Self::build_glob_set(include_patterns)?;
        let exclude_glob = Self::build_glob_set(exclude_patterns)?;

        let roots = {
            let state = self.state.read().await;
            if state.workspace_folders.is_empty() {
                vec![env::current_dir()
                    .map_err(|e| format!("Failed to determine workspace directory: {}", e))?]
            } else {
                state.workspace_folders.clone()
            }
        };

        tokio::task::spawn_blocking(move || {
            let mut results = Vec::new();

            for root in roots {
                let walker = WalkBuilder::new(&root)
                    .hidden(false)
                    .git_ignore(true)
                    .git_exclude(true)
                    .parents(true)
                    .ignore(true)
                    .build();

                for entry in walker {
                    let entry = match entry {
                        Ok(entry) => entry,
                        Err(err) => {
                            warn!("File search error: {}", err);
                            continue;
                        }
                    };

                    let file_type = match entry.file_type() {
                        Some(ty) => ty,
                        None => continue,
                    };

                    if !file_type.is_file() {
                        continue;
                    }

                    let relative = entry.path().strip_prefix(&root).unwrap_or(entry.path());

                    if !Self::matches_glob(&include_glob, relative) {
                        continue;
                    }

                    if Self::matches_glob_optional(&exclude_glob, relative) {
                        continue;
                    }

                    results.push(entry.path().to_string_lossy().to_string());

                    if results.len() >= max_results {
                        return Ok(results);
                    }
                }
            }

            Ok(results)
        })
        .await
        .map_err(|e| format!("File search task failed: {}", e))?
    }

    async fn register_file_system_watcher(
        &self, watcher_id: &str, pattern: &str, ignore_create: bool, ignore_change: bool,
        ignore_delete: bool,
    ) -> Result<(), String> {
        let include_patterns = Self::split_patterns(pattern, pattern);
        let glob_set = Self::build_glob_set(&include_patterns)?;
        let matcher = glob_set.map(Arc::new);

        let roots = {
            let state = self.state.read().await;
            if state.workspace_folders.is_empty() {
                vec![env::current_dir()
                    .map_err(|e| format!("Failed to determine workspace directory: {}", e))?]
            } else {
                state.workspace_folders.clone()
            }
        };

        let session = self.clone_for_handler();
        let matcher_clone = matcher.clone();
        let roots_for_match = roots.clone();
        let (event_tx, mut event_rx) =
            tokio::sync::mpsc::channel::<(String, String)>(256);

        let mut watcher =
            notify::recommended_watcher(move |res: Result<Event, notify::Error>| match res {
                Ok(event) => {
                    let event_type = match event.kind {
                        EventKind::Create(
                            CreateKind::Any | CreateKind::File | CreateKind::Folder,
                        ) => {
                            if ignore_create {
                                None
                            } else {
                                Some("created")
                            }
                        }
                        EventKind::Modify(
                            ModifyKind::Data(_) | ModifyKind::Any | ModifyKind::Metadata(_),
                        ) => {
                            if ignore_change {
                                None
                            } else {
                                Some("changed")
                            }
                        }
                        EventKind::Remove(
                            RemoveKind::Any | RemoveKind::File | RemoveKind::Folder,
                        ) => {
                            if ignore_delete {
                                None
                            } else {
                                Some("deleted")
                            }
                        }
                        _ => None,
                    };

                    if let Some(kind) = event_type {
                        for path in event.paths {
                            let relative = roots_for_match
                                .iter()
                                .find_map(|root| path.strip_prefix(root).ok())
                                .unwrap_or(path.as_path());
                            if !Self::matches_glob_arc(&matcher_clone, relative) {
                                continue;
                            }
                            let path_string = path.to_string_lossy().to_string();
                            if event_tx.try_send((kind.to_string(), path_string)).is_err() {
                                warn!("File watcher event queue full, dropping event");
                            }
                        }
                    }
                }
                Err(err) => {
                    warn!("File watcher error: {}", err);
                }
            })
            .map_err(|e| format!("Failed to create file watcher: {}", e))?;

        for root in &roots {
            watcher
                .watch(root, RecursiveMode::Recursive)
                .map_err(|e| format!("Failed to watch {:?}: {}", root, e))?;
        }

        let watcher_id_for_task = watcher_id.to_string();
        tokio::spawn(async move {
            const DEBOUNCE: std::time::Duration = std::time::Duration::from_millis(75);
            loop {
                let Some((kind, path)) = event_rx.recv().await else {
                    break;
                };
                let mut batch: HashMap<String, String> = HashMap::new();
                batch.insert(path, kind);
                let deadline = tokio::time::Instant::now() + DEBOUNCE;
                while let Ok(Some((kind, path))) =
                    tokio::time::timeout_at(deadline, event_rx.recv()).await
                {
                    batch.insert(path, kind);
                }
                for (path, kind) in batch {
                    session
                        .emit_fs_event(&watcher_id_for_task, &kind, &path)
                        .await;
                }
            }
        });

        let mut map = self.extension_watchers.lock().await;
        map.insert(watcher_id.to_string(), watcher);

        Ok(())
    }

    async fn unregister_file_system_watcher(&self, watcher_id: &str) {
        let mut map = self.extension_watchers.lock().await;
        map.remove(watcher_id);
    }

    async fn emit_fs_event(&self, watcher_id: &str, event: &str, path: &str) {
        let payload = json!({
            "id": watcher_id,
            "event": event,
            "path": path,
        });

        if !self.is_extension_host_running().await {
            return;
        }
        if let Err(err) = self.ipc_manager.request("main", "fsWatcher:event", payload).await {
            warn!("Failed to forward fs watcher event: {}", err);
        }
    }

    fn status_bar_key(owner: &str, id: &str) -> String {
        format!("{}::{}", owner, id)
    }

    async fn status_bar_items_snapshot(&self) -> Vec<StatusBarItemState> {
        let entries: Vec<StatusBarEntry> = {
            let map = self.status_bar_items.read().await;
            map.values().filter(|entry| entry.visible).cloned().collect()
        };

        let mut entries = entries;
        entries.sort_by(|a, b| {
            let align_order = a.alignment.sort_value().cmp(&b.alignment.sort_value());
            if align_order != Ordering::Equal {
                return align_order;
            }

            let ap = a.priority.unwrap_or(0.0);
            let bp = b.priority.unwrap_or(0.0);
            bp.partial_cmp(&ap).unwrap_or(Ordering::Equal)
        });

        entries.into_iter().map(|entry| entry.to_state()).collect()
    }

    async fn publish_status_bar_items(&self) {
        let items = self.status_bar_items_snapshot().await;

        {
            let mut state = self.state.write().await;
            state.status_bar_items = items.clone();
        }

        self.emit_event(SessionEvent::StatusBarItems { items });
    }

    pub async fn resolve_window_message(
        &self, request_id: &str, action: Option<String>,
    ) -> Result<(), String> {
        let sender = {
            let mut pending = self.pending_message_requests.write().await;
            pending.remove(request_id)
        };

        if let Some((sender, _)) = sender {
            let _ = sender.send(action);
        }

        Ok(())
    }

    pub async fn resolve_quick_pick(
        &self, request_id: &str, selection: Option<Value>,
    ) -> Result<(), String> {
        let sender = {
            let mut pending = self.pending_quick_pick_requests.write().await;
            pending.remove(request_id)
        };

        if let Some((sender, _)) = sender {
            let _ = sender.send(selection);
        }

        Ok(())
    }

    pub async fn resolve_input_box(
        &self, request_id: &str, value: Option<String>,
    ) -> Result<(), String> {
        let sender = {
            let mut pending = self.pending_input_requests.write().await;
            pending.remove(request_id)
        };

        if let Some((sender, _)) = sender {
            let _ = sender.send(value);
        }

        Ok(())
    }

    pub async fn forward_extension_host_event(
        &self, msg_type: &str, payload: Value,
    ) -> Result<(), String> {
        if !self.is_extension_host_running().await || !self.ipc_manager.is_connected("main").await {
            return Ok(());
        }
        self.ipc_manager.request("main", msg_type, payload).await?;
        Ok(())
    }

    pub async fn resolve_execute_command(
        &self, request_id: &str, result: Option<Value>,
    ) -> Result<(), String> {
        let sender = {
            let mut pending = self.pending_execute_command_requests.write().await;
            pending.remove(request_id)
        };

        if let Some((sender, _)) = sender {
            let _ = sender.send(result);
        }

        Ok(())
    }

    async fn upsert_status_bar_item(
        &self, id: &str, owner: &str, payload: &Value,
    ) -> Result<(), String> {
        {
            let mut map = self.status_bar_items.write().await;
            let key = Self::status_bar_key(owner, id);
            let entry = map
                .entry(key)
                .or_insert_with(|| StatusBarEntry::new(id.to_string(), owner.to_string()));

            entry.owner = owner.to_string();
            entry.id = id.to_string();

            if let Some(text) = payload.get("text").and_then(|v| v.as_str()) {
                entry.text = text.to_string();
            }

            if let Some(tooltip) = payload.get("tooltip") {
                entry.tooltip = match tooltip {
                    Value::String(text) => Some(text.clone()),
                    Value::Object(map) => {
                        map.get("value").and_then(|v| v.as_str()).map(|s| s.to_string())
                    }
                    _ => entry.tooltip.clone(),
                };
            }

            if let Some(color) = payload.get("color").and_then(|v| v.as_str()) {
                entry.color = Some(color.to_string());
            } else if payload.get("color").is_some() {
                entry.color = None;
            }

            if let Some(cmd_value) = payload.get("command") {
                entry.command = Self::parse_status_bar_command(cmd_value);
            }

            if let Some(alignment_value) = payload.get("alignment").and_then(|v| v.as_i64()) {
                entry.alignment = StatusBarAlignment::from_i32(alignment_value as i32);
            }

            if let Some(priority_value) = payload.get("priority").and_then(|v| v.as_f64()) {
                entry.priority = Some(priority_value);
            } else if payload.get("priority").is_some() {
                entry.priority = None;
            }

            entry.visible = payload.get("visible").and_then(|v| v.as_bool()).unwrap_or(true);
        }

        self.publish_status_bar_items().await;
        Ok(())
    }

    async fn hide_status_bar_item(&self, owner: &str, id: &str) -> Result<(), String> {
        let key = Self::status_bar_key(owner, id);
        let changed = {
            let mut map = self.status_bar_items.write().await;
            if let Some(entry) = map.get_mut(&key) {
                if entry.visible {
                    entry.visible = false;
                    true
                } else {
                    false
                }
            } else {
                false
            }
        };

        if changed {
            self.publish_status_bar_items().await;
        }

        Ok(())
    }

    async fn dispose_status_bar_item(&self, owner: &str, id: &str) -> Result<(), String> {
        let key = Self::status_bar_key(owner, id);
        let removed = {
            let mut map = self.status_bar_items.write().await;
            map.remove(&key).is_some()
        };

        if removed {
            self.publish_status_bar_items().await;
        }

        Ok(())
    }

    fn parse_status_bar_command(value: &Value) -> Option<StatusBarCommand> {
        match value {
            Value::String(id) => Some(StatusBarCommand { id: id.clone(), arguments: None }),
            Value::Object(obj) => {
                let id = obj.get("command")?.as_str()?.to_string();
                let arguments = obj.get("arguments").and_then(|args| args.as_array().cloned());
                Some(StatusBarCommand { id, arguments })
            }
            _ => None,
        }
    }

    async fn remove_extension_status_bar_items(&self, extension_id: &str) {
        let changed = {
            let mut map = self.status_bar_items.write().await;
            let before = map.len();
            map.retain(|_, entry| entry.owner != extension_id);
            before != map.len()
        };

        if changed {
            self.publish_status_bar_items().await;
        }
    }

    /// Shutdown session
    pub async fn shutdown(&self) -> Result<(), String> {
        self.shutdown_once
            .get_or_init(|| async {
                info!("Shutting down session...");

                let _ = self.transition_lifecycle(SessionLifecycle::ShuttingDown).await;
                self.shutdown_notify.notify_waiters();

                let active = self.get_active_extensions().await;
                for ext in active {
                    let _ = self.unload_extension_on_shutdown(&ext.id).await;
                }

                self.extension_watchers.lock().await.clear();
                self.pending_message_requests.write().await.clear();
                self.pending_quick_pick_requests.write().await.clear();
                self.pending_execute_command_requests.write().await.clear();
                self.pending_input_requests.write().await.clear();

                let mut manager = self.extension_host.lock().await;
                manager.shutdown();

                let _ = self.transition_lifecycle(SessionLifecycle::Shutdown).await;

                info!("Session shutdown complete");
            })
            .await;
        Ok(())
    }

    /// Get reference to LSP pool
    #[allow(dead_code)]
    pub fn lsp_pool(&self) -> &Arc<RwLock<LspServerPool>> {
        &self.lsp_pool
    }

    /// Get reference to debug pool
    #[allow(dead_code)]
    pub fn debug_pool(&self) -> &Arc<RwLock<DebugAdapterPool>> {
        &self.debug_pool
    }
}
