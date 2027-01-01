use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::{Arc, RwLock};
use tauri::{AppHandle, Emitter};
use tracing::warn;

pub const USER_OWNER: &str = "__user__";

/// A user keybinding override stored in keybindings.json.
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
pub struct UserKeybinding {
    pub key: String,
    pub command: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,
}

fn resolve_keybindings_path() -> PathBuf {
    match mrcode_core::AppDirectories::resolve() {
        Ok(dirs) => dirs.storage_dir.join("keybindings.json"),
        Err(err) => {
            warn!("Failed to resolve storage directory for keybindings: {}", err);
            let home = std::env::var_os("HOME")
                .or_else(|| std::env::var_os("USERPROFILE"))
                .map(PathBuf::from)
                .unwrap_or_else(|| PathBuf::from("."));
            home.join(".mrcode").join("storage").join("keybindings.json")
        }
    }
}

fn read_user_keybindings_file(path: &Path) -> Vec<UserKeybinding> {
    match fs::read_to_string(path) {
        Ok(contents) => match serde_json::from_str::<Vec<UserKeybinding>>(&contents) {
            Ok(entries) => entries,
            Err(err) => {
                warn!("Failed to parse keybindings file {}: {}", path.display(), err);
                Vec::new()
            }
        },
        Err(err) if err.kind() == std::io::ErrorKind::NotFound => Vec::new(),
        Err(err) => {
            warn!("Failed to read keybindings file {}: {}", path.display(), err);
            Vec::new()
        }
    }
}

fn write_user_keybindings_file(path: &Path, entries: &[UserKeybinding]) -> Result<(), String> {
    if let Some(parent) = path.parent() {
        fs::create_dir_all(parent)
            .map_err(|err| format!("Failed to create keybindings directory: {}", err))?;
    }
    let json = serde_json::to_string_pretty(entries)
        .map_err(|err| format!("Failed to serialize keybindings: {}", err))?;
    let temp_path = path.with_extension("json.tmp");
    fs::write(&temp_path, format!("{}\n", json))
        .map_err(|err| format!("Failed to write keybindings: {}", err))?;
    fs::rename(&temp_path, path)
        .map_err(|err| format!("Failed to save keybindings: {}", err))?;
    Ok(())
}

fn validate_user_keybindings(entries: Vec<UserKeybinding>) -> Result<Vec<UserKeybinding>, String> {
    let mut validated = Vec::with_capacity(entries.len());
    for entry in entries {
        let key = entry.key.trim().to_string();
        let command = entry.command.trim().to_string();
        if key.is_empty() {
            return Err("Keybinding key cannot be empty".to_string());
        }
        if command.is_empty() || command == "-" {
            return Err("Keybinding command cannot be empty".to_string());
        }
        let when = entry
            .when
            .map(|value| value.trim().to_string())
            .filter(|value| !value.is_empty());
        validated.push(UserKeybinding { key, command, when });
    }
    Ok(validated)
}

/// A single keybinding contribution
#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq, Hash)]
pub struct Keybinding {
    /// Command to execute
    pub command: String,

    /// Key combination (e.g., "Ctrl+Shift+P", "Cmd+K Cmd+S")
    pub key: String,

    /// When clause (conditional activation)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub when: Option<String>,

    /// Platform-specific (windows, mac, linux)
    #[serde(skip_serializing_if = "Option::is_none")]
    pub platform: Option<String>,

    /// Owner (extension ID that contributed this)
    pub owner: String,

    /// Arguments to pass to command
    #[serde(skip_serializing_if = "Option::is_none")]
    pub args: Option<serde_json::Value>,
}

impl Keybinding {
    /// Normalize the key string for comparison
    /// Converts to lowercase, standardizes separators, canonicalizes modifiers
    pub fn normalize_key(key: &str) -> String {
        const MODIFIER_ORDER: [&str; 5] = ["ctrl", "shift", "alt", "cmd", "meta"];
        key.split_whitespace()
            .filter(|chord| !chord.is_empty())
            .map(|chord| {
                let normalized = chord
                    .to_lowercase()
                    .replace("command", "cmd")
                    .replace("control", "ctrl")
                    .replace("option", "alt")
                    .replace("meta", "cmd");
                let mut modifiers = Vec::new();
                let mut rest = Vec::new();
                for token in normalized.split('+') {
                    if MODIFIER_ORDER.contains(&token) {
                        modifiers.push(token);
                    } else {
                        rest.push(token);
                    }
                }
                modifiers.sort_by_key(|token| {
                    MODIFIER_ORDER
                        .iter()
                        .position(|item| item == token)
                        .unwrap_or(MODIFIER_ORDER.len())
                });
                modifiers
                    .into_iter()
                    .chain(rest)
                    .collect::<Vec<_>>()
                    .join("+")
            })
            .collect::<Vec<_>>()
            .join(" ")
    }

    /// Get normalized key for this keybinding
    pub fn normalized_key(&self) -> String {
        Self::normalize_key(&self.key)
    }

    /// Check if this keybinding applies to the current platform
    pub fn applies_to_platform(&self, current_platform: &str) -> bool {
        if let Some(platform) = &self.platform {
            platform.to_lowercase() == current_platform.to_lowercase()
        } else {
            // No platform specified means it applies to all platforms
            true
        }
    }

    /// Convert platform-specific key to current platform
    /// E.g., "Cmd+S" on Mac becomes "Ctrl+S" on Windows/Linux
    #[allow(dead_code)]
    pub fn platform_key(&self, target_platform: &str) -> String {
        let key = self.key.as_str();

        match target_platform {
            "macos" => {
                // Convert Ctrl to Cmd on Mac
                key.replace("Ctrl", "Cmd")
            }
            "windows" | "linux" => {
                // Convert Cmd to Ctrl on Windows/Linux
                key.replace("Cmd", "Ctrl")
            }
            _ => key.to_string(),
        }
    }
}

/// Registry for all keybindings
#[derive(Clone)]
pub struct KeybindingRegistry {
    /// Map from normalized key to list of keybindings
    /// Multiple commands can be bound to the same key (differentiated by when clause)
    keybindings: Arc<RwLock<HashMap<String, Vec<Keybinding>>>>,

    /// Bindings removed by negative keybindings (`-command`), per extension owner,
    /// so they can be restored when the extension is unloaded or disabled.
    removed_bindings: Arc<RwLock<HashMap<String, Vec<Keybinding>>>>,

    /// Persisted user overrides (VS Code-compatible keybindings.json)
    user_overrides: Arc<RwLock<Vec<UserKeybinding>>>,

    /// Path to the user keybindings.json file
    keybindings_path: PathBuf,

    /// Current platform (windows, macos, linux)
    platform: String,

    app_handle: AppHandle,
}

impl KeybindingRegistry {
    pub fn new(app_handle: AppHandle) -> Self {
        let platform = Self::detect_platform();
        let keybindings_path = resolve_keybindings_path();

        let registry = Self {
            keybindings: Arc::new(RwLock::new(HashMap::new())),
            removed_bindings: Arc::new(RwLock::new(HashMap::new())),
            user_overrides: Arc::new(RwLock::new(Vec::new())),
            keybindings_path,
            platform: platform.clone(),
            app_handle,
        };

        // Register built-in keybindings
        registry.register_builtin_keybindings(&platform);
        registry.load_user_overrides();

        registry
    }

    /// Detect current platform
    fn detect_platform() -> String {
        #[cfg(target_os = "macos")]
        return "macos".to_string();

        #[cfg(target_os = "windows")]
        return "windows".to_string();

        #[cfg(target_os = "linux")]
        return "linux".to_string();

        #[cfg(not(any(target_os = "macos", target_os = "windows", target_os = "linux")))]
        return "unknown".to_string();
    }

    fn register_builtin_keybindings(&self, platform: &str) {
        let modifier = if platform == "macos" { "Cmd" } else { "Ctrl" };

        let builtins = vec![
            // File operations
            Keybinding {
                command: "file.save".to_string(),
                key: format!("{}+S", modifier),
                when: Some("activeEditor".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "file.saveAll".to_string(),
                key: format!("{}+K S", modifier),
                when: Some("activeEditor".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "file.close".to_string(),
                key: format!("{}+W", modifier),
                when: Some("activeEditor".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "file.closeAll".to_string(),
                key: format!("{}+K W", modifier),
                when: Some("activeEditor".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.reopenClosedEditor".to_string(),
                key: format!("{}+Shift+T", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.openRecent".to_string(),
                key: format!("{}+Shift+R", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // View operations
            Keybinding {
                command: "view.toggleSidebar".to_string(),
                key: format!("{}+B", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "view.togglePanel".to_string(),
                key: format!("{}+J", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.files.newUntitledFile".to_string(),
                key: format!("{}+N", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.newWindow".to_string(),
                key: format!("{}+Shift+N", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.terminal.toggleTerminal".to_string(),
                key: format!("{}+`", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.splitEditor".to_string(),
                key: format!("{}+\\", modifier),
                when: Some("activeEditor".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "renameFile".to_string(),
                key: "F2".to_string(),
                when: Some(
                    "explorerViewletVisible && filesExplorerFocus && !explorerResourceIsRoot && !explorerResourceReadonly && !inputFocus"
                        .to_string(),
                ),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // Editor operations
            Keybinding {
                command: "editor.action.formatDocument".to_string(),
                key: "Shift+Alt+F".to_string(),
                when: Some("editorTextFocus".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "markdown.togglePreview".to_string(),
                key: format!("{}+Shift+V", modifier),
                when: Some("activeEditorLangId == markdown".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "html.togglePreview".to_string(),
                key: format!("{}+Shift+V", modifier),
                when: Some("activeEditorLangId == html".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "svg.togglePreview".to_string(),
                key: format!("{}+Shift+V", modifier),
                when: Some("resourceExtname == .svg".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "csv.togglePreview".to_string(),
                key: format!("{}+Shift+V", modifier),
                when: Some("activeEditorLangId == csv".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // Command palette and quick open
            Keybinding {
                command: "workbench.action.showCommands".to_string(),
                key: format!("{}+Shift+P", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.quickOpen".to_string(),
                key: format!("{}+P", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.showAllSymbols".to_string(),
                key: format!("{}+T", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.view.explorer".to_string(),
                key: format!("{}+Shift+E", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.findInFiles".to_string(),
                key: format!("{}+Shift+F", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.replaceInFiles".to_string(),
                key: format!("{}+Shift+H", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.view.scm".to_string(),
                key: format!("{}+Shift+G", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.view.extensions".to_string(),
                key: format!("{}+Shift+X", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.openSettings".to_string(),
                key: format!("{}+,", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.openKeyboardShortcuts".to_string(),
                key: format!("{}+K {}+S", modifier, modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "mrcode.toggleResourceMetrics".to_string(),
                key: format!("{}+Shift+M", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // Developer
            Keybinding {
                command: "workbench.action.reloadWindow".to_string(),
                key: format!("{}+R", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // Find and replace
            Keybinding {
                command: "editor.action.startFindReplaceAction".to_string(),
                key: format!("{}+H", modifier),
                when: Some("editorTextFocus".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "actions.find".to_string(),
                key: format!("{}+F", modifier),
                when: Some("editorTextFocus".to_string()),
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            // Navigation
            Keybinding {
                command: "workbench.action.nextEditor".to_string(),
                key: "Ctrl+Tab".to_string(),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.previousEditor".to_string(),
                key: "Ctrl+Shift+Tab".to_string(),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.nextEditor".to_string(),
                key: format!("{}+PageDown", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.previousEditor".to_string(),
                key: format!("{}+PageUp", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.navigateBack".to_string(),
                key: format!("{}+Alt+Left", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
            Keybinding {
                command: "workbench.action.navigateForward".to_string(),
                key: format!("{}+Alt+Right", modifier),
                when: None,
                platform: None,
                owner: "__builtin__".to_string(),
                args: None,
            },
        ];

        for binding in builtins {
            let _ = self.register_keybinding(binding);
        }
    }

    /// Register a keybinding
    pub fn register_keybinding(&self, keybinding: Keybinding) -> Result<(), String> {
        // Check if keybinding applies to current platform
        if !keybinding.applies_to_platform(&self.platform) {
            // Skip keybindings for other platforms
            return Ok(());
        }

        if keybinding.command.starts_with('-') {
            return self.register_negative_keybinding(keybinding);
        }

        let normalized_key = keybinding.normalized_key();
        let mut keybindings = self.keybindings.write().unwrap_or_else(|e| {
            warn!("keybinding_registry write lock poisoned, recovering: {}", e);
            e.into_inner()
        });

        let bindings = keybindings.entry(normalized_key).or_default();

        // Check for conflicts (same key + same when clause)
        for existing in bindings.iter_mut() {
            if existing.command == keybinding.command && existing.when == keybinding.when {
                // Same binding already exists
                if existing.owner != keybinding.owner {
                    warn!(
                        "Keybinding conflict for '{}': '{}' (owner: {}) vs '{}' (owner: {})",
                        keybinding.key,
                        existing.command,
                        existing.owner,
                        keybinding.command,
                        keybinding.owner
                    );
                }
                // Replace existing
                *existing = keybinding.clone();
                drop(keybindings);

                // Emit event
                let _ = self.app_handle.emit("keybinding-registered", &keybinding);
                return Ok(());
            }
        }

        // Add new binding
        bindings.push(keybinding.clone());

        drop(keybindings);

        // Emit event to frontend
        let _ = self.app_handle.emit("keybinding-registered", &keybinding);

        Ok(())
    }

    /// Register multiple keybindings
    pub fn register_keybindings(&self, keybindings: Vec<Keybinding>) -> Result<(), String> {
        for keybinding in keybindings {
            self.register_keybinding(keybinding)?;
        }
        Ok(())
    }

    fn register_negative_keybinding(&self, keybinding: Keybinding) -> Result<(), String> {
        let target_command = keybinding.command.trim_start_matches('-').to_string();
        let normalized_key = keybinding.normalized_key();
        let mut removed = Vec::new();
        {
            let mut keybindings = self.keybindings.write().unwrap_or_else(|e| {
                warn!("keybinding_registry write lock poisoned, recovering: {}", e);
                e.into_inner()
            });
            if let Some(bindings) = keybindings.get_mut(&normalized_key) {
                let mut remaining = Vec::with_capacity(bindings.len());
                for existing in bindings.drain(..) {
                    let same_command = existing.command == target_command;
                    let same_when = match &keybinding.when {
                        Some(when) => existing.when.as_deref() == Some(when.as_str()),
                        None => true,
                    };
                    if same_command && same_when {
                        removed.push(existing);
                    } else {
                        remaining.push(existing);
                    }
                }
                if remaining.is_empty() {
                    keybindings.remove(&normalized_key);
                } else {
                    *bindings = remaining;
                }
            }
        }
        if !removed.is_empty() {
            let mut removed_map = self.removed_bindings.write().unwrap_or_else(|e| {
                warn!("removed keybindings lock poisoned, recovering: {}", e);
                e.into_inner()
            });
            removed_map.entry(keybinding.owner.clone()).or_default().extend(removed);
        }
        let _ = self.app_handle.emit("keybinding-registered", &keybinding);
        Ok(())
    }

    /// Get all keybindings for a specific key
    pub fn get_keybindings_for_key(&self, key: &str) -> Vec<Keybinding> {
        let normalized_key = Keybinding::normalize_key(key);
        let keybindings = self.keybindings.read().unwrap_or_else(|e| {
            warn!("keybinding_registry read lock poisoned, recovering: {}", e);
            e.into_inner()
        });

        keybindings.get(&normalized_key).cloned().unwrap_or_default()
    }

    /// Get all keybindings
    pub fn get_all_keybindings(&self) -> Vec<Keybinding> {
        let keybindings = self.keybindings.read().unwrap_or_else(|e| {
            warn!("keybinding_registry read lock poisoned, recovering: {}", e);
            e.into_inner()
        });
        keybindings.values().flatten().cloned().collect()
    }

    /// Get keybindings for a specific command
    pub fn get_keybindings_for_command(&self, command: &str) -> Vec<Keybinding> {
        let keybindings = self.keybindings.read().unwrap_or_else(|e| {
            warn!("keybinding_registry read lock poisoned, recovering: {}", e);
            e.into_inner()
        });
        keybindings.values().flatten().filter(|kb| kb.command == command).cloned().collect()
    }

    /// Remove all keybindings from a specific owner without emitting events.
    fn clear_owner_bindings(&self, owner: &str) {
        let mut keybindings = self.keybindings.write().unwrap_or_else(|e| {
            warn!("keybinding_registry write lock poisoned, recovering: {}", e);
            e.into_inner()
        });

        for bindings in keybindings.values_mut() {
            bindings.retain(|kb| kb.owner != owner);
        }

        let mut removed_map = self.removed_bindings.write().unwrap_or_else(|e| {
            warn!("removed keybindings lock poisoned, recovering: {}", e);
            e.into_inner()
        });
        let removed = removed_map.remove(owner).unwrap_or_default();
        if owner != USER_OWNER {
            for bindings in removed_map.values_mut() {
                bindings.retain(|kb| kb.owner != owner);
            }
            removed_map.retain(|_, bindings| !bindings.is_empty());
        }
        drop(removed_map);

        for binding in removed {
            if !binding.applies_to_platform(&self.platform) {
                continue;
            }
            let normalized_key = binding.normalized_key();
            let bindings = keybindings.entry(normalized_key).or_default();
            let already_present = bindings.iter().any(|existing| {
                existing.command == binding.command
                    && existing.key == binding.key
                    && existing.when == binding.when
            });
            if !already_present {
                bindings.push(binding);
            }
        }

        keybindings.retain(|_, bindings| !bindings.is_empty());
    }

    fn apply_user_overrides(&self) {
        self.clear_owner_bindings(USER_OWNER);
        let entries = self.user_overrides.read().unwrap_or_else(|e| {
            warn!("user keybindings lock poisoned, recovering: {}", e);
            e.into_inner()
        }).clone();

        for entry in entries {
            let binding = Keybinding {
                command: entry.command,
                key: entry.key,
                when: entry.when,
                platform: None,
                owner: USER_OWNER.to_string(),
                args: None,
            };
            if let Err(err) = self.register_keybinding(binding) {
                warn!("Failed to apply user keybinding: {}", err);
            }
        }

        let _ = self.app_handle.emit("keybindings-cleared", USER_OWNER);
    }

    fn load_user_overrides(&self) {
        let entries = read_user_keybindings_file(&self.keybindings_path);
        if let Ok(mut user_overrides) = self.user_overrides.write() {
            *user_overrides = entries;
        }
        self.apply_user_overrides();
    }

    /// Reapply persisted user overrides after base (extension) bindings changed.
    pub fn reapply_user_overrides(&self) {
        self.apply_user_overrides();
    }

    /// Get persisted user overrides
    pub fn get_user_keybindings(&self) -> Vec<UserKeybinding> {
        self.user_overrides
            .read()
            .unwrap_or_else(|e| {
                warn!("user keybindings lock poisoned, recovering: {}", e);
                e.into_inner()
            })
            .clone()
    }

    /// Replace persisted user overrides, persist to disk, and apply immediately
    pub fn set_user_keybindings(&self, entries: Vec<UserKeybinding>) -> Result<(), String> {
        let validated = validate_user_keybindings(entries)?;
        write_user_keybindings_file(&self.keybindings_path, &validated)?;
        {
            let mut user_overrides = self.user_overrides.write().unwrap_or_else(|e| {
                warn!("user keybindings lock poisoned, recovering: {}", e);
                e.into_inner()
            });
            *user_overrides = validated;
        }
        self.apply_user_overrides();
        Ok(())
    }

    /// Remove all persisted user overrides
    pub fn reset_keybindings(&self) -> Result<(), String> {
        write_user_keybindings_file(&self.keybindings_path, &[])?;
        {
            let mut user_overrides = self.user_overrides.write().unwrap_or_else(|e| {
                warn!("user keybindings lock poisoned, recovering: {}", e);
                e.into_inner()
            });
            user_overrides.clear();
        }
        self.apply_user_overrides();
        Ok(())
    }

    /// Remove all keybindings from a specific owner
    pub fn clear_keybindings_by_owner(&self, owner: &str) {
        self.clear_owner_bindings(owner);
        if owner != USER_OWNER {
            self.apply_user_overrides();
        }
        let _ = self.app_handle.emit("keybindings-cleared", owner);
    }

    /// Get current platform
    pub fn get_platform(&self) -> String {
        self.platform.clone()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_normalize_key() {
        assert_eq!(Keybinding::normalize_key("Ctrl+S"), "ctrl+s");
        assert_eq!(Keybinding::normalize_key("Cmd+Shift+P"), "shift+cmd+p");
        assert_eq!(Keybinding::normalize_key("Control+Alt+Delete"), "ctrl+alt+delete");
        assert_eq!(Keybinding::normalize_key("Ctrl+K Ctrl+S"), "ctrl+k ctrl+s");
        assert_eq!(
            Keybinding::normalize_key("Ctrl+K Ctrl+S"),
            Keybinding::normalize_key("Ctrl+K  Ctrl+S")
        );
        assert_eq!(
            Keybinding::normalize_key("Command+Option+K"),
            Keybinding::normalize_key("Alt+Cmd+K")
        );
    }

    #[test]
    fn test_platform_key() {
        let kb = Keybinding {
            command: "test".to_string(),
            key: "Ctrl+S".to_string(),
            when: None,
            platform: None,
            owner: "test".to_string(),
            args: None,
        };

        assert_eq!(kb.platform_key("macos"), "Cmd+S");
        assert_eq!(kb.platform_key("windows"), "Ctrl+S");
    }

    #[test]
    fn test_validate_user_keybindings_rejects_invalid_entries() {
        let invalid_key = vec![UserKeybinding {
            key: " ".to_string(),
            command: "file.save".to_string(),
            when: None,
        }];
        assert!(validate_user_keybindings(invalid_key).is_err());

        let invalid_command = vec![UserKeybinding {
            key: "Ctrl+K".to_string(),
            command: "-".to_string(),
            when: None,
        }];
        assert!(validate_user_keybindings(invalid_command).is_err());
    }

    #[test]
    fn test_user_keybindings_file_round_trip() {
        let path = std::env::temp_dir().join(format!(
            "mrcode-keybindings-test-{}-{}.json",
            std::process::id(),
            std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|duration| duration.as_nanos())
                .unwrap_or(0)
        ));
        let entries = validate_user_keybindings(vec![
            UserKeybinding {
                key: "Ctrl+K Ctrl+S".to_string(),
                command: "workbench.action.openKeyboardShortcuts".to_string(),
                when: None,
            },
            UserKeybinding {
                key: "F2".to_string(),
                command: "-renameFile".to_string(),
                when: Some("filesExplorerFocus".to_string()),
            },
        ])
        .unwrap();

        write_user_keybindings_file(&path, &entries).unwrap();
        let loaded = read_user_keybindings_file(&path);
        assert_eq!(loaded, entries);

        let contents = fs::read_to_string(&path).unwrap();
        assert!(contents.contains("\"key\""));
        assert!(!contents.contains("\"when\": null"));

        let _ = fs::remove_file(&path);
    }

    #[test]
    fn test_invalid_user_keybindings_file_is_ignored() {
        let path = std::env::temp_dir().join(format!(
            "mrcode-keybindings-invalid-{}.json",
            std::process::id()
        ));
        fs::write(&path, "not json").unwrap();
        assert!(read_user_keybindings_file(&path).is_empty());
        let _ = fs::remove_file(&path);
    }
}
