use super::contributions::ExtensionContributes;
use super::{ExtensionInfo, SessionEvent, SessionManager, SessionState};
use crate::marketplace;
use quick_xml::events::Event;
use quick_xml::Reader;
use semver::Version;
use serde::{Deserialize, Serialize};
use serde_json::json;
use sha2::{Digest, Sha256};
use std::collections::{BTreeMap, HashMap, HashSet, VecDeque};
use std::fs;
use std::io::{self, ErrorKind, Read};
use mrcode_extension_host::IpcManager;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::Manager;
use tracing::{error, info, warn};
use zip::ZipArchive;

#[derive(Debug, Serialize, Deserialize, Clone)]
#[serde(rename_all = "camelCase")]
struct ExtensionManifest {
    name: String,
    display_name: Option<String>,
    version: String,
    publisher: String,
    description: Option<String>,
    main: Option<String>,
    activation_events: Option<Vec<String>>,
    engines: Option<serde_json::Value>,
    contributes: Option<serde_json::Value>,
    dependencies: Option<serde_json::Value>,
    dev_dependencies: Option<serde_json::Value>,
    extension_dependencies: Option<Vec<String>>,
    extension_pack: Option<Vec<String>>,
    categories: Option<Vec<String>>,
    repository: Option<serde_json::Value>,
}

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct InstalledExtension {
    pub id: String,
    pub name: String,
    #[serde(rename = "displayName", default)]
    pub display_name: Option<String>,
    pub version: String,
    pub publisher: String,
    pub description: Option<String>,
    pub path: String,
    #[serde(default)]
    pub contributes: Option<ExtensionContributes>,
    #[serde(default)]
    pub dependencies: Vec<String>,
    #[serde(default)]
    pub categories: Vec<String>,
    pub repository: Option<String>,
}

#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct VscodeExtensionCandidate {
    pub id: String,
    pub publisher: String,
    pub name: String,
    pub display_name: Option<String>,
    pub version: String,
    pub description: Option<String>,
    pub installed_version: Option<String>,
    pub update_available: bool,
}

#[derive(Debug, Serialize, Clone)]
pub struct ExtensionContribution {
    pub extension_id: String,
    pub extension_name: String,
    pub extension_path: String,
    pub contributes: Option<ExtensionContributes>,
}

impl SessionManager {
    pub(super) async fn scan_extensions(&self) -> Result<(), String> {
        info!("Scanning extensions directory...");

        if !self.app_dirs.extensions_dir.exists() {
            std::fs::create_dir_all(&self.app_dirs.extensions_dir)
                .map_err(|e| format!("Failed to create extensions directory: {}", e))?;
        }

        let entries = std::fs::read_dir(&self.app_dirs.extensions_dir)
            .map_err(|e| format!("Failed to read extensions directory: {}", e))?;

        let enabled_overrides = read_extension_enabled_state(&self.app_dirs.storage_dir);
        let previously_active: HashSet<String> = {
            let state = self.state.read().await;
            state.active_extensions.iter().map(|ext| ext.id.clone()).collect()
        };
        let mut extensions = Vec::new();

        for entry in entries {
            let entry = entry.map_err(|e| format!("Failed to read directory entry: {}", e))?;
            let path = entry.path();

            if path.is_dir() && path.join("package.json").is_file() {
                match self.read_extension_manifest(&path) {
                    Ok(mut info) => {
                        info.enabled = enabled_overrides.get(&info.id).copied().unwrap_or(false);
                        info.active = info.enabled && previously_active.contains(&info.id);
                        if info.enabled {
                            self.register_extension_contributions(&path, &info.id).await;
                        } else {
                            self.unregister_extension_contributions(&info.id).await;
                            if let Ok(content) = fs::read_to_string(path.join("package.json")) {
                                if let Ok(package_json) = serde_json::from_str::<serde_json::Value>(&content) {
                                    let defaults = collect_extension_configuration_defaults(&package_json);
                                    if !defaults.is_empty() {
                                        self.configuration.write().await.prune_global_defaults(&defaults);
                                    }
                                }
                            }
                        }
                        extensions.push(info);
                    }
                    Err(e) => warn!("Failed to read extension manifest at {:?}: {}", path, e),
                }
            }
        }

        {
            let mut state = self.state.write().await;
            state.installed_extensions = extensions.clone();
        }

        self.rebuild_command_index(&extensions).await;
        self.publish_command_list().await;

        info!("Found {} installed extensions", extensions.len());

        self.emit_event(SessionEvent::ExtensionsChanged { extensions });
        self.notify_configuration_changed(None, None, None).await;

        Ok(())
    }

    pub async fn scan_and_emit_extensions(&self) -> Result<(), String> {
        self.scan_extensions().await
    }

    async fn register_extension_contributions(&self, extension_path: &Path, extension_id: &str) {
        let manifest_path = extension_path.join("package.json");
        let package_json: serde_json::Value = match fs::read_to_string(&manifest_path)
            .map_err(|e| e.to_string())
            .and_then(|content| serde_json::from_str(&content).map_err(|e| e.to_string()))
        {
            Ok(value) => value,
            Err(err) => {
                warn!(
                    "[Extensions] Failed to parse package.json for {} at {:?}: {}",
                    extension_id, extension_path, err
                );
                return;
            }
        };

        {
            let defaults = collect_extension_configuration_defaults(&package_json);
            let mut store = self.configuration.write().await;
            store.set_extension_defaults(extension_id, defaults);
        }

        if let Some(warning) = extension_engine_warning(&package_json) {
            warn!("[Extensions] {} {}", extension_id, warning);
        }

        let keybinding_map = collect_command_keybindings(&package_json);

        if let Some(registry) = self.app_handle.try_state::<crate::commands::CommandRegistry>() {
            registry.clear_commands_by_owner(extension_id);
            if let Some(commands) = package_json
                .get("contributes")
                .and_then(|contributes| contributes.get("commands"))
                .and_then(|value| value.as_array())
            {
                for command in commands {
                    let Some(id) = command.get("command").and_then(|value| value.as_str()) else {
                        continue;
                    };
                    let title = command.get("title").and_then(|value| value.as_str()).unwrap_or(id);
                    let category =
                        command.get("category").and_then(|value| value.as_str()).map(String::from);
                    let label = match &category {
                        Some(category) if !category.is_empty() => {
                            format!("{}: {}", category, title)
                        }
                        _ => title.to_string(),
                    };
                    let info = crate::commands::CommandInfo {
                        id: id.to_string(),
                        label,
                        category,
                        owner: extension_id.to_string(),
                        keybinding: keybinding_map.get(id).cloned(),
                        when: command
                            .get("enablement")
                            .and_then(|value| value.as_str())
                            .map(String::from),
                    };
                    if let Err(err) = registry.register_command(info) {
                        warn!("[Extensions] Failed to register command {}: {}", id, err);
                    }
                }
            }
        }

        if let Some(registry) = self.app_handle.try_state::<crate::commands::KeybindingRegistry>() {
            registry.clear_keybindings_by_owner(extension_id);
            match crate::commands::register_extension_keybindings(
                extension_id,
                &package_json,
                &registry,
            ) {
                Ok(count) if count > 0 => {
                    info!("[Extensions] Registered {} keybinding(s) for {}", count, extension_id);
                }
                Ok(_) => {}
                Err(err) => {
                    warn!("[Extensions] Failed to register keybindings for {}: {}", extension_id, err);
                }
            }
        }

        if let Some(registry) = self.app_handle.try_state::<crate::commands::MenuRegistry>() {
            registry.clear_menu_items_by_owner(extension_id);
            match crate::commands::register_extension_menus(extension_id, &package_json, &registry)
            {
                Ok(count) if count > 0 => {
                    info!("[Extensions] Registered {} menu item(s) for {}", count, extension_id);
                }
                Ok(_) => {}
                Err(err) => {
                    warn!("[Extensions] Failed to register menus for {}: {}", extension_id, err);
                }
            }
        }

        if let Some(registry) = self.app_handle.try_state::<crate::commands::ThemeRegistry>() {
            registry.clear_theme_data(extension_id);
            let count =
                register_extension_themes(&registry, extension_id, extension_path, &package_json);
            if count > 0 {
                info!("[Extensions] Registered {} color theme(s) for {}", count, extension_id);
            }
        }
    }

    pub async fn list_vscode_extensions(&self) -> Result<Vec<VscodeExtensionCandidate>, String> {
        let target_dir = self.app_dirs.extensions_dir.clone();
        let source_dir = resolve_vscode_extensions_dir()?;

        tokio::task::spawn_blocking(move || list_vscode_extensions_from(&source_dir, &target_dir))
            .await
            .map_err(|e| format!("Task failed: {}", e))?
    }

    pub async fn import_vscode_extensions(
        &self, extension_ids: Option<Vec<String>>,
    ) -> Result<Vec<String>, String> {
        let target_dir = self.app_dirs.extensions_dir.clone();
        let source_dir = resolve_vscode_extensions_dir()?;
        let selected = extension_ids.map(|ids| ids.into_iter().collect::<HashSet<String>>());

        let imported = tokio::task::spawn_blocking(move || {
            import_vscode_extensions_from_selected(&source_dir, &target_dir, selected.as_ref())
        })
        .await
        .map_err(|e| format!("Task failed: {}", e))??;

        if !imported.is_empty() {
            self.reload_extensions_after_install().await?;
            for extension_id in &imported {
                if let Err(err) = self.load_extension(extension_id).await {
                    warn!(
                        "[Extensions] Imported {} from VS Code but failed to activate it: {}",
                        extension_id, err
                    );
                }
            }
        }

        Ok(imported)
    }

    pub async fn trigger_extension_activation(
        &self, event: &str, value: Option<&str>,
    ) -> Result<(), String> {
        let has_enabled_extensions = {
            self.state
                .read()
                .await
                .installed_extensions
                .iter()
                .any(|ext| ext.enabled)
        };
        if !has_enabled_extensions {
            return Ok(());
        }
        self.ensure_extension_host_started().await?;

        let (msg_type, payload) = match event {
            "onLanguage" => (
                "trigger-on-language",
                json!({ "languageId": value.unwrap_or_default() }),
            ),
            "onCommand" => (
                "trigger-on-command",
                json!({ "commandId": value.unwrap_or_default() }),
            ),
            "onView" => ("trigger-on-view", json!({ "viewId": value.unwrap_or_default() })),
            "workspaceContains" => (
                "trigger-workspace-contains",
                json!({ "pattern": value.unwrap_or("**/*") }),
            ),
            "onUri" => ("trigger-on-uri", json!({ "scheme": value })),
            "onFileSystem" => (
                "trigger-on-filesystem",
                json!({ "scheme": value.unwrap_or_default() }),
            ),
            "onWebviewPanel" => (
                "trigger-on-webview-panel",
                json!({ "viewType": value.unwrap_or_default() }),
            ),
            "onCustomEditor" => (
                "trigger-on-custom-editor",
                json!({ "viewType": value.unwrap_or_default() }),
            ),
            "onNotebook" => (
                "trigger-on-notebook",
                json!({ "notebookType": value.unwrap_or_default() }),
            ),
            "onAuthenticationRequest" => (
                "trigger-on-authentication",
                json!({ "providerId": value.unwrap_or_default() }),
            ),
            "onTerminalProfile" => (
                "trigger-on-terminal-profile",
                json!({ "profileId": value.unwrap_or_default() }),
            ),
            other => return Err(format!("Unsupported activation event: {}", other)),
        };

        self.ipc_manager.request("main", msg_type, payload).await?;
        Ok(())
    }

    async fn unregister_extension_contributions(&self, extension_id: &str) {
        {
            let mut store = self.configuration.write().await;
            store.remove_extension_defaults(extension_id);
        }
        if let Some(registry) = self.app_handle.try_state::<crate::commands::CommandRegistry>() {
            registry.clear_commands_by_owner(extension_id);
        }
        if let Some(registry) = self.app_handle.try_state::<crate::commands::KeybindingRegistry>() {
            registry.clear_keybindings_by_owner(extension_id);
        }
        if let Some(registry) = self.app_handle.try_state::<crate::commands::MenuRegistry>() {
            registry.clear_menu_items_by_owner(extension_id);
        }
        if let Some(registry) = self.app_handle.try_state::<crate::commands::ThemeRegistry>() {
            registry.clear_theme_data(extension_id);
        }
    }

    async fn rebuild_command_index(&self, extensions: &[ExtensionInfo]) {
        let mut map = self.command_map.write().await;
        map.clear();
        for ext in extensions.iter().filter(|ext| ext.enabled) {
            for command in &ext.commands {
                let owners = map.entry(command.clone()).or_insert_with(Vec::new);
                if !owners.contains(&ext.id) {
                    owners.push(ext.id.clone());
                }
            }
        }
    }

    pub(super) async fn publish_command_list(&self) {
        let commands = {
            let map = self.command_map.read().await;
            let mut commands: Vec<String> = map.keys().cloned().collect();
            commands.sort();
            commands
        };

        {
            let mut state = self.state.write().await;
            state.available_commands = commands.clone();
        }

        self.emit_event(SessionEvent::CommandsChanged { commands });
    }

    pub(super) async fn add_command_owner(&self, command: &str, owner: &str) {
        if owner.is_empty() {
            return;
        }
        let mut map = self.command_map.write().await;
        let owners = map.entry(command.to_string()).or_insert_with(Vec::new);
        if !owners.contains(&owner.to_string()) {
            owners.push(owner.to_string());
        }
    }

    pub(super) async fn remove_command_owner(&self, command: &str, owner: &str) {
        let mut map = self.command_map.write().await;
        if let Some(owners) = map.get_mut(command) {
            owners.retain(|entry| entry != owner);
            if owners.is_empty() {
                map.remove(command);
            }
        }
    }

    async fn remove_extension_commands(&self, extension_id: &str) {
        let mut map = self.command_map.write().await;
        map.retain(|_, owners| {
            owners.retain(|owner| owner != extension_id);
            !owners.is_empty()
        });
    }

    async fn is_extension_active(&self, extension_id: &str) -> bool {
        self.state.read().await.active_extensions.iter().any(|ext| ext.id == extension_id)
    }

    async fn owners_from_activation_events(&self, command: &str) -> Vec<String> {
        let pattern = format!("onCommand:{}", command);
        let state = self.state.read().await;
        state
            .installed_extensions
            .iter()
            .filter(|ext| {
                ext.enabled && ext.activation_events.iter().any(|evt| evt == &pattern)
            })
            .map(|ext| ext.id.clone())
            .collect()
    }

    pub async fn ensure_command_ready(&self, command: &str) -> Result<(), String> {
        let owners_opt = {
            let map = self.command_map.read().await;
            map.get(command).cloned()
        };

        let mut owners = owners_opt.unwrap_or_default();

        if owners.is_empty() {
            owners = self.owners_from_activation_events(command).await;
        }

        if owners.is_empty() {
            return Ok(());
        }

        owners.sort();
        owners.dedup();

        let enabled_owners: HashSet<String> = {
            let state = self.state.read().await;
            state
                .installed_extensions
                .iter()
                .filter(|ext| ext.enabled)
                .map(|ext| ext.id.clone())
                .collect()
        };

        for owner in owners {
            if owner == Self::CORE_COMMAND_OWNER || !enabled_owners.contains(&owner) {
                continue;
            }

            if !self.is_extension_active(&owner).await {
                self.load_extension(&owner).await?;
            }
        }

        Ok(())
    }

    fn read_extension_manifest(&self, extension_path: &Path) -> Result<ExtensionInfo, String> {
        let manifest_path = extension_path.join("package.json");

        let content = std::fs::read_to_string(&manifest_path)
            .map_err(|e| format!("Failed to read manifest: {}", e))?;

        let manifest: serde_json::Value = serde_json::from_str(&content)
            .map_err(|e| format!("Failed to parse manifest: {}", e))?;

        let name = manifest
            .get("name")
            .and_then(|v| v.as_str())
            .ok_or("Missing 'name' field")?
            .to_string();

        let version =
            manifest.get("version").and_then(|v| v.as_str()).unwrap_or("0.0.0").to_string();

        let publisher =
            manifest.get("publisher").and_then(|v| v.as_str()).unwrap_or("unknown").to_string();

        let description =
            manifest.get("description").and_then(|v| v.as_str()).map(|s| s.to_string());

        let extension_id = format!("{}.{}", publisher, name);

        let categories = manifest
            .get("categories")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_str().map(|s| s.to_string()))
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        let mut dependencies = manifest
            .get("extensionDependencies")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_str().map(|s| s.to_string()))
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        if let Some(pack) = manifest.get("extensionPack").and_then(|v| v.as_array()) {
            for item in pack {
                if let Some(value) = item.as_str() {
                    dependencies.push(value.to_string());
                }
            }
        }

        dependencies.sort();
        dependencies.dedup();

        let activation_events = manifest
            .get("activationEvents")
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| item.as_str().map(|s| s.to_string()))
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        let commands = manifest
            .get("contributes")
            .and_then(|v| v.get("commands"))
            .and_then(|v| v.as_array())
            .map(|arr| {
                arr.iter()
                    .filter_map(|item| {
                        item.get("command").and_then(|c| c.as_str()).map(|s| s.to_string())
                    })
                    .collect::<Vec<String>>()
            })
            .unwrap_or_default();

        let repository = manifest.get("repository").and_then(|value| {
            if let Some(url) = value.as_str() {
                Some(url.to_string())
            } else if let Some(obj) = value.as_object() {
                obj.get("url").and_then(|u| u.as_str()).map(|s| s.to_string())
            } else {
                None
            }
        });

        let contributes: Option<ExtensionContributes> =
            manifest.get("contributes").map(ExtensionContributes::from_json);

        Ok(ExtensionInfo {
            id: extension_id,
            name,
            version,
            publisher,
            description,
            enabled: false,
            active: false,
            categories,
            dependencies,
            repository,
            activation_events,
            commands,
            contributes,
        })
    }

    pub(super) async fn load_auto_start_extensions(&self) -> Result<(), String> {
        let state = self.state.read().await;
        let extensions: Vec<_> = state
            .installed_extensions
            .iter()
            .filter(|ext| ext.enabled && !ext.active)
            .cloned()
            .collect();
        drop(state);

        for ext_info in extensions {
            match self.load_extension_internal(&ext_info.id).await {
                Ok(()) => {
                    self.mark_extension_active(&ext_info.id, true).await;
                    self.emit_event(SessionEvent::ExtensionLoaded {
                        extension_id: ext_info.id.clone(),
                    });
                }
                Err(e) => warn!("Failed to load extension {}: {}", ext_info.id, e),
            }
        }

        Ok(())
    }

    /// Loads (activates) an extension by sending an IPC request to the extension host.
    ///
    /// STATE CONSISTENCY across layers:
    ///   This method updates backend state AFTER the IPC request returns successfully.
    ///
    ///   Success path:
    ///     1. IPC "activate-extension" sent to extension host
    ///     2. Extension host: Registered -> Activating -> Active (in ExtensionManager)
    ///     3. IPC response received (success)
    ///     4. Backend: mark_extension_active(id, true) updates SessionState
    ///     5. Backend: emits ExtensionLoaded event to frontend
    ///     6. Frontend: receives event, state reflects loaded extension
    ///     All three layers agree: extension is active.
    ///
    ///   Failure path (IPC timeout or error):
    ///     1. IPC "activate-extension" sent
    ///     2. Extension host may have partially activated (state = Activating or Active)
    ///     3. IPC times out or returns error
    ///     4. Backend: mark_extension_active() NEVER called -- state unchanged (inactive)
    ///     5. Frontend: never notified -- shows extension as inactive
    ///     INCONSISTENCY: Extension host thinks it's active, backend/frontend think inactive.
    ///     Recovery: On next extension host restart, all extensions re-register,
    ///     and the scan_extensions() + load_auto_start_extensions() flow re-syncs.
    ///
    ///   Failure path (mark_extension_active fails -- shouldn't happen but theoretically):
    ///     1. IPC succeeds -- extension host has activated
    ///     2. mark_extension_active() fails (e.g., lock contention, impossible in practice)
    ///     3. Extension host is active, backend state is stale
    ///     4. Frontend never notified
    ///     INCONSISTENCY: same as above but without host restart to fix it.
    async fn set_extension_enabled(&self, extension_id: &str, enabled: bool) {
        {
            let mut state = self.state.write().await;
            if let Some(ext) =
                state.installed_extensions.iter_mut().find(|ext| ext.id == extension_id)
            {
                ext.enabled = enabled;
                if !enabled {
                    ext.active = false;
                }
            }
            if !enabled {
                state.active_extensions.retain(|ext| ext.id != extension_id);
            }
        }

        let storage_dir = self.app_dirs.storage_dir.clone();
        let extension_id = extension_id.to_string();
        let _ = tokio::task::spawn_blocking(move || {
            let mut state = read_extension_enabled_state(&storage_dir);
            state.insert(extension_id, enabled);
            write_extension_enabled_state(&storage_dir, &state);
        })
        .await;
    }

    pub async fn load_extension(&self, extension_id: &str) -> Result<(), String> {
        let extension_path = self.app_dirs.extensions_dir.join(extension_id);
        if !extension_path.exists() {
            return Err(format!("Extension directory not found: {:?}", extension_path));
        }

        self.set_extension_enabled(extension_id, true).await;
        self.register_extension_contributions(&extension_path, extension_id).await;
        self.notify_configuration_changed(None, None, None).await;
        let extensions = self.get_installed_extensions().await;
        self.rebuild_command_index(&extensions).await;
        self.publish_command_list().await;
        self.emit_event(SessionEvent::ExtensionsChanged { extensions });

        self.load_extension_internal(extension_id).await?;

        self.mark_extension_active(extension_id, true).await;
        self.emit_event(SessionEvent::ExtensionLoaded { extension_id: extension_id.to_string() });

        Ok(())
    }

    async fn load_extension_internal(&self, extension_id: &str) -> Result<(), String> {
        let extension_path = self.app_dirs.extensions_dir.join(extension_id);

        if !extension_path.exists() {
            return Err(format!("Extension directory not found: {:?}", extension_path));
        }

        info!("Loading extension: {}", extension_id);

        let payload = json!({ "extensionId": extension_id });
        self.ensure_extension_host_running().await?;
        let response = self.ipc_manager.request("main", "activate-extension", payload).await?;
        if let Some(obj) = response.as_object() {
            let success = obj.get("success").and_then(|value| value.as_bool()).unwrap_or(false);
            if !success {
                let error = obj
                    .get("error")
                    .and_then(|value| value.as_str())
                    .unwrap_or("Extension activation failed");
                return Err(error.to_string());
            }
        }

        Ok(())
    }

    /// Unloads (deactivates) an extension.
    ///
    /// STATE CONSISTENCY:
    ///   Cleanup happens in a specific order. If any step fails, subsequent
    ///   steps are SKIPPED (early return via `?`), leaving partial state:
    ///
    ///   1. IPC "deactivate-extension" -> if fails: extension stays active in host,
    ///      backend state unchanged, status bar items NOT cleaned up.
    ///      RESULT: extension appears active everywhere but may be broken.
    ///
    ///   2. mark_extension_active(id, false) -> if fails (shouldn't): host deactivated
    ///      but backend still shows active.
    ///      RESULT: ghost extension -- deactivated but appears active.
    ///
    ///   3. emit ExtensionUnloaded -> if fails (shouldn't): backend updated but
    ///      frontend doesn't know.
    ///      RESULT: frontend stale until next StateChanged event.
    ///
    ///   4. remove_extension_status_bar_items() -> if skipped (due to step 1 failure):
    ///      orphaned status bar items remain in UI.
    ///      RESULT: user sees phantom status bar items from dead extension.
    ///
    ///   TODO: Consider using a cleanup-on-best-effort pattern instead of early
    ///   return, so that status bar items are always cleaned up even if IPC fails.
    pub async fn unload_extension(&self, extension_id: &str) -> Result<(), String> {
        self.unload_extension_internal(extension_id, true).await
    }

    pub(super) async fn unload_extension_on_shutdown(
        &self,
        extension_id: &str,
    ) -> Result<(), String> {
        self.unload_extension_internal(extension_id, false).await
    }

    async fn unload_extension_internal(
        &self,
        extension_id: &str,
        disable: bool,
    ) -> Result<(), String> {
        info!("Unloading extension: {}", extension_id);

        if disable {
            self.set_extension_enabled(extension_id, false).await;
        }

        let payload = json!({ "extensionId": extension_id });
        match self.ensure_extension_host_started().await {
            Ok(()) => {
                if let Err(err) =
                    self.ipc_manager.request("main", "deactivate-extension", payload).await
                {
                    warn!("[Extensions] Failed to deactivate {} in host: {}", extension_id, err);
                }
            }
            Err(err) => {
                warn!("[Extensions] Failed to start host while disabling {}: {}", extension_id, err);
            }
        }

        self.unregister_extension_contributions(extension_id).await;
        self.notify_configuration_changed(None, None, None).await;
        self.remove_extension_commands(extension_id).await;
        self.publish_command_list().await;
        self.remove_extension_status_bar_items(extension_id).await;

        self.mark_extension_active(extension_id, false).await;
        self.emit_event(SessionEvent::ExtensionUnloaded { extension_id: extension_id.to_string() });
        let extensions = self.get_installed_extensions().await;
        self.emit_event(SessionEvent::ExtensionsChanged { extensions });

        Ok(())
    }

    /// Deletes an extension from disk and all state.
    ///
    /// STATE CONSISTENCY:
    ///   Deletion is a multi-step process. Partial failures leave inconsistent state:
    ///
    ///   1. unload_extension() -- may fail (see above). Continues regardless (`let _`).
    ///   2. IPC "uninstall-extension" -- if fails: backend returns error, but
    ///      unload may have already changed state. Extension may be deactivated
    ///      but files still on disk.
    ///   3. Directory deletion (extension, storage, logs) -- errors are logged
    ///      but state cleanup CONTINUES. This means:
    ///      - SessionState shows extension as deleted (removed from lists)
    ///      - But files may still exist on disk
    ///      - Next install of same ID may conflict with orphaned files
    ///      - User sees: extension gone from UI but wasted disk space
    ///
    ///   4. State cleanup (remove from installed_extensions, active_extensions,
    ///      command_map) -- always runs even if directory deletion failed.
    ///      This is intentional: better to have a clean state with orphaned
    ///      files than a corrupted state referencing deleted files.
    ///
    ///   FILESYSTEM ATOMICITY: None. No rollback if deletion fails midway.
    ///   Consider: delete state first, then files. If files fail to delete,
    ///   at least the state is clean and a re-install won't conflict.
    pub async fn delete_extension(&self, extension_id: &str) -> Result<(), String> {
        info!("[SessionManager] Deleting extension: {}", extension_id);

        let _ = self.unload_extension(extension_id).await;

        let payload = json!({ "extensionId": extension_id });
        self.ensure_extension_host_started().await?;
        let response = self.ipc_manager.request("main", "uninstall-extension", payload).await?;

        let success = response.get("success").and_then(|v| v.as_bool()).unwrap_or(false);
        if !success {
            let error = response
                .get("error")
                .and_then(|v| v.as_str())
                .unwrap_or("Unknown error returned from extension host");
            return Err(format!("Extension host failed to uninstall {}: {}", extension_id, error));
        }

        let extension_path = self.app_dirs.extensions_dir.join(extension_id);
        let storage_dir = self.app_dirs.storage_dir.join(extension_id);
        let logs_dir = self.app_dirs.logs_dir.join(extension_id);
        let paths = [
            ("extension", extension_path),
            ("storage", storage_dir),
            ("log", logs_dir),
        ];

        for (kind, path) in paths {
            let path_for_delete = path.clone();
            match tokio::task::spawn_blocking(move || remove_dir_if_exists(&path_for_delete)).await
            {
                Ok(Ok(())) => {}
                Ok(Err(e)) => {
                    error!(
                        "[SessionManager] Failed to delete {} directory {:?}: {}",
                        kind, path, e
                    );
                }
                Err(e) => {
                    error!(
                        "[SessionManager] Failed to delete {} directory {:?}: {}",
                        kind, path, e
                    );
                }
            }
        }

        let mut state = self.state.write().await;
        state.installed_extensions.retain(|ext| ext.id != extension_id);
        state.active_extensions.retain(|ext| ext.id != extension_id);
        let extensions = state.installed_extensions.clone();
        drop(state);

        self.unregister_extension_contributions(extension_id).await;
        self.notify_configuration_changed(None, None, None).await;
        self.remove_extension_commands(extension_id).await;
        self.publish_command_list().await;
        self.remove_extension_status_bar_items(extension_id).await;

        let storage_dir = self.app_dirs.storage_dir.clone();
        let extension_id_owned = extension_id.to_string();
        let _ = tokio::task::spawn_blocking(move || {
            let mut enabled_state = read_extension_enabled_state(&storage_dir);
            if enabled_state.remove(&extension_id_owned).is_some() {
                write_extension_enabled_state(&storage_dir, &enabled_state);
            }
        })
        .await;

        self.emit_event(SessionEvent::ExtensionDeleted { extension_id: extension_id.to_string() });
        self.emit_event(SessionEvent::ExtensionsChanged { extensions });

        Ok(())
    }

    async fn mark_extension_active(&self, extension_id: &str, active: bool) {
        let mut state = self.state.write().await;

        if let Some(ext) = state.installed_extensions.iter_mut().find(|e| e.id == extension_id) {
            ext.active = active;
        }

        if active {
            if let Some(ext) = state.installed_extensions.iter().find(|e| e.id == extension_id) {
                let ext_clone = ext.clone();
                if !state.active_extensions.iter().any(|e| e.id == extension_id) {
                    state.active_extensions.push(ext_clone);
                }
            }
        } else {
            state.active_extensions.retain(|e| e.id != extension_id);
        }

        drop(state);

        let state = self.get_state().await;
        self.emit_event(SessionEvent::StateChanged { state });
    }

    pub async fn get_state(&self) -> SessionState {
        let mut state = self.state.read().await.clone();
        let lifecycle = *self.lifecycle.read().await;
        state.lifecycle = format!("{:?}", lifecycle);
        state
    }

    pub async fn get_installed_extensions(&self) -> Vec<ExtensionInfo> {
        self.state.read().await.installed_extensions.clone()
    }

    pub async fn get_active_extensions(&self) -> Vec<ExtensionInfo> {
        self.state.read().await.active_extensions.clone()
    }

    pub async fn install_vsix_package(
        &self, vsix_path: String,
    ) -> Result<InstalledExtension, String> {
        let extensions_dir = self.app_dirs.extensions_dir.clone();
        let installed =
            tokio::task::spawn_blocking(move || install_vsix(vsix_path, extensions_dir))
                .await
                .map_err(|e| format!("Task failed: {}", e))??;

        let dependency_installs =
            ensure_extension_dependencies(&installed.dependencies, &self.app_dirs).await?;

        if !dependency_installs.is_empty() {
            let ids: Vec<String> = dependency_installs.iter().map(|ext| ext.id.clone()).collect();
            info!("[Extensions] Installed dependencies for {}: {:?}", installed.id, ids);
        }

        self.set_extension_enabled(&installed.id, true).await;
        for dependency_id in &installed.dependencies {
            if self.app_dirs.extensions_dir.join(dependency_id).exists() {
                self.set_extension_enabled(dependency_id, true).await;
            }
        }
        for dependency in &dependency_installs {
            self.set_extension_enabled(&dependency.id, true).await;
        }

        self.reload_extensions_after_install().await?;
        if let Err(err) = self.load_extension(&installed.id).await {
            warn!("[Extensions] Installed {} but failed to activate it: {}", installed.id, err);
        }
        self.emit_event(SessionEvent::ExtensionInstalled { extension_id: installed.id.clone() });

        Ok(installed)
    }

    pub async fn install_marketplace_extension(
        &self, publisher: String, name: String, version: String,
    ) -> Result<InstalledExtension, String> {
        let vsix_path = marketplace::download_extension(publisher, name, version).await?;
        let vsix_string = vsix_path.to_string_lossy().to_string();
        let installed = self.install_vsix_package(vsix_string).await;

        if let Err(err) = fs::remove_file(&vsix_path) {
            if err.kind() != ErrorKind::NotFound {
                warn!("[Extensions] Failed to delete temporary VSIX {:?}: {}", vsix_path, err);
            }
        }

        installed
    }

    pub async fn list_extensions_detailed(&self) -> Result<Vec<InstalledExtension>, String> {
        let extensions_dir = self.app_dirs.extensions_dir.clone();
        tokio::task::spawn_blocking(move || {
            if !extensions_dir.exists() {
                return Ok(Vec::new());
            }

            let entries = fs::read_dir(&extensions_dir)
                .map_err(|e| format!("Failed to read extensions directory: {}", e))?;
            let mut extensions = Vec::new();

            for entry in entries {
                let entry = entry.map_err(|e| format!("Failed to read directory entry: {}", e))?;
                let path = entry.path();

                if !path.is_dir() || !path.join("package.json").is_file() {
                    continue;
                }

                match Self::scan_extension_dir(&path) {
                    Ok(extension) => extensions.push(extension),
                    Err(err) => warn!(
                        "[SessionManager] Failed to read installed extension at {:?}: {}",
                        path, err
                    ),
                }
            }

            extensions.sort_by(|left, right| left.id.cmp(&right.id));
            Ok(extensions)
        })
        .await
        .map_err(|e| format!("Failed to list extensions: {}", e))?
    }

    pub async fn get_extension_contributions_detailed(
        &self,
    ) -> Result<Vec<ExtensionContribution>, String> {
        let enabled_ids: HashSet<String> = {
            let state = self.state.read().await;
            state
                .installed_extensions
                .iter()
                .filter(|ext| ext.enabled)
                .map(|ext| ext.id.clone())
                .collect()
        };
        let extensions = self.list_extensions_detailed().await?;

        Ok(extensions
            .into_iter()
            .filter_map(|ext| {
                if !enabled_ids.contains(&ext.id) {
                    return None;
                }
                let contributes = ext.contributes.clone()?;
                Some(ExtensionContribution {
                    extension_id: ext.id,
                    extension_name: ext.name,
                    extension_path: ext.path,
                    contributes: Some(contributes),
                })
            })
            .collect())
    }

    pub async fn get_extension_tree_children(
        &self, view_id: String, element: Option<serde_json::Value>,
    ) -> Result<Vec<serde_json::Value>, String> {
        self.ensure_extension_host_started().await?;
        let response = self
            .ipc_manager
            .request(
                "main",
                "treeView:getChildren",
                json!({
                    "viewId": view_id,
                    "element": element,
                }),
            )
            .await?;

        let children_value = if let Some(obj) = response.as_object() {
            let success = obj.get("success").and_then(|v| v.as_bool()).unwrap_or(true);
            let error = obj.get("error").and_then(|v| v.as_str()).map(|s| s.to_string());
            let children =
                obj.get("children").cloned().unwrap_or(serde_json::Value::Array(Vec::new()));
            if success {
                children
            } else {
                return Err(error.unwrap_or_else(|| "Tree provider error".to_string()));
            }
        } else {
            response
        };

        let elements = match children_value {
            serde_json::Value::Array(arr) => arr,
            serde_json::Value::Null => Vec::new(),
            other => {
                return Err(format!("Invalid tree view response format: {:?}", other));
            }
        };

        let total = elements.len();
        let mut ordered: Vec<Option<serde_json::Value>> = vec![None; total];
        let mut join_set: tokio::task::JoinSet<(usize, serde_json::Value)> =
            tokio::task::JoinSet::new();
        let mut next = 0usize;
        const MAX_CONCURRENT_TREE_ITEMS: usize = 16;

        while next < total || !join_set.is_empty() {
            while join_set.len() < MAX_CONCURRENT_TREE_ITEMS && next < total {
                let index = next;
                let element = elements[next].clone();
                next += 1;
                let element_clone = element.clone();
                let ipc_manager = Arc::clone(&self.ipc_manager);
                let view_id = view_id.clone();
                join_set.spawn(async move {
                    let item = match tree_item_via_ipc(ipc_manager, view_id, element).await {
                        Ok(item) => item,
                        Err(_) => element_clone.clone(),
                    };
                    (index, json!({ "element": element_clone, "item": item }))
                });
            }

            match join_set.join_next().await {
                Some(Ok((index, value))) => ordered[index] = Some(value),
                Some(Err(e)) => warn!("[Extensions] Tree item task failed: {}", e),
                None => break,
            }
        }

        let results: Vec<serde_json::Value> = ordered.into_iter().flatten().collect();
        Ok(results)
    }

    pub async fn get_extension_tree_item(
        &self, view_id: String, element: serde_json::Value,
    ) -> Result<serde_json::Value, String> {
        self.ensure_extension_host_started().await?;
        tree_item_via_ipc(Arc::clone(&self.ipc_manager), view_id, element).await
    }

    pub async fn execute_extension_command(
        &self, command: String, args: Vec<serde_json::Value>,
    ) -> Result<serde_json::Value, String> {
        self.ensure_extension_host_started().await?;
        self.ensure_command_ready(&command).await?;
        self.ipc_manager
            .request_with_timeout(
                "main",
                "executeCommand",
                json!({
                    "command": command,
                    "args": args,
                }),
                std::time::Duration::from_secs(300),
            )
            .await
    }

    pub async fn notify_extension_tree_event(
        &self, view_id: String, event: String, element: Option<serde_json::Value>,
        selection: Option<Vec<serde_json::Value>>, visible: Option<bool>,
    ) -> Result<(), String> {
        let mut payload = serde_json::Map::new();
        payload.insert("viewId".to_string(), serde_json::Value::String(view_id));
        payload.insert("event".to_string(), serde_json::Value::String(event));

        if let Some(element) = element {
            payload.insert("element".to_string(), element);
        }

        if let Some(selection) = selection {
            payload.insert("selection".to_string(), serde_json::Value::Array(selection));
        }

        if let Some(visible) = visible {
            payload.insert("visible".to_string(), serde_json::Value::Bool(visible));
        }

        self.ensure_extension_host_started().await?;
        let response = self
            .ipc_manager
            .request("main", "treeView:event", serde_json::Value::Object(payload))
            .await?;

        if response.get("success").and_then(|v| v.as_bool()).unwrap_or(true) {
            Ok(())
        } else {
            let err =
                response.get("error").and_then(|v| v.as_str()).unwrap_or("Tree view event failed");
            Err(err.to_string())
        }
    }

    async fn reload_extensions_after_install(&self) -> Result<(), String> {
        self.ensure_extension_host_started().await?;
        if let Err(err) = self.ipc_manager.request("main", "reload-extensions", json!({})).await {
            error!("[Extensions] Failed to request extension host reload: {}", err);
        }

        self.scan_and_emit_extensions().await
    }

    fn scan_extension_dir(extension_path: &Path) -> Result<InstalledExtension, String> {
        let manifest = read_extension_manifest_from_disk(extension_path)?;
        let mut dependencies = manifest.extension_dependencies.clone().unwrap_or_default();

        if let Some(pack) = manifest.extension_pack.clone() {
            dependencies.extend(pack);
        }

        dependencies.sort();
        dependencies.dedup();

        Ok(InstalledExtension {
            id: format!("{}.{}", manifest.publisher, manifest.name),
            name: manifest.name,
            display_name: manifest.display_name,
            version: manifest.version,
            publisher: manifest.publisher,
            description: manifest.description,
            path: extension_path.to_string_lossy().to_string(),
            contributes: manifest.contributes.as_ref().map(ExtensionContributes::from_json),
            dependencies,
            categories: manifest.categories.unwrap_or_default(),
            repository: manifest.repository.as_ref().and_then(extract_repository_url),
        })
    }
}


#[derive(Debug, Serialize, Clone)]
#[serde(rename_all = "camelCase")]
pub struct ExtensionSnippet {
    pub extension_id: String,
    pub name: String,
    pub prefix: Vec<String>,
    pub body: Vec<String>,
    pub description: Option<String>,
    pub scope: Vec<String>,
}

impl SessionManager {
    pub async fn get_extension_snippets(&self) -> Result<Vec<ExtensionSnippet>, String> {
        let extensions_dir = self.app_dirs.extensions_dir.clone();
        let enabled_ids: HashSet<String> = {
            let state = self.state.read().await;
            state
                .installed_extensions
                .iter()
                .filter(|ext| ext.enabled)
                .map(|ext| ext.id.clone())
                .collect()
        };
        tokio::task::spawn_blocking(move || {
            collect_extension_snippets(&extensions_dir, &enabled_ids)
        })
        .await
        .map_err(|e| format!("Task failed: {}", e))?
    }
}

fn extension_enabled_state_path(storage_dir: &Path) -> PathBuf {
    storage_dir.join("extensions-enabled.json")
}

fn read_extension_enabled_state(storage_dir: &Path) -> HashMap<String, bool> {
    let path = extension_enabled_state_path(storage_dir);
    let Ok(content) = fs::read_to_string(&path) else {
        return HashMap::new();
    };
    serde_json::from_str::<HashMap<String, bool>>(&content).unwrap_or_default()
}

fn write_extension_enabled_state(storage_dir: &Path, state: &HashMap<String, bool>) {
    if let Err(err) = fs::create_dir_all(storage_dir) {
        warn!("[Extensions] Failed to create storage directory: {}", err);
        return;
    }
    let path = extension_enabled_state_path(storage_dir);
    match serde_json::to_string_pretty(state) {
        Ok(serialized) => {
            if let Err(err) = fs::write(&path, serialized) {
                warn!("[Extensions] Failed to write extension enabled state: {}", err);
            }
        }
        Err(err) => warn!("[Extensions] Failed to serialize extension enabled state: {}", err),
    }
}

pub(crate) fn parse_jsonc(input: &str) -> Result<serde_json::Value, String> {
    let mut without_comments = String::with_capacity(input.len());
    let mut chars = input.chars().peekable();
    let mut in_string = false;
    let mut escaped = false;

    while let Some(character) = chars.next() {
        if in_string {
            without_comments.push(character);
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
            continue;
        }

        if character == '"' {
            in_string = true;
            without_comments.push(character);
            continue;
        }

        if character == '/' {
            match chars.peek() {
                Some('/') => {
                    chars.next();
                    for next in chars.by_ref() {
                        if next == '\n' {
                            without_comments.push('\n');
                            break;
                        }
                    }
                    continue;
                }
                Some('*') => {
                    chars.next();
                    let mut previous = '\0';
                    for next in chars.by_ref() {
                        if previous == '*' && next == '/' {
                            break;
                        }
                        previous = next;
                    }
                    continue;
                }
                _ => {}
            }
        }

        without_comments.push(character);
    }

    let chars: Vec<char> = without_comments.chars().collect();
    let mut cleaned = String::with_capacity(chars.len());
    let mut index = 0;
    let mut in_string = false;
    let mut escaped = false;

    while index < chars.len() {
        let character = chars[index];
        if in_string {
            cleaned.push(character);
            if escaped {
                escaped = false;
            } else if character == '\\' {
                escaped = true;
            } else if character == '"' {
                in_string = false;
            }
            index += 1;
            continue;
        }

        if character == '"' {
            in_string = true;
            cleaned.push(character);
            index += 1;
            continue;
        }

        if character == ',' {
            let mut lookahead = index + 1;
            while lookahead < chars.len() && chars[lookahead].is_whitespace() {
                lookahead += 1;
            }
            if lookahead < chars.len() && (chars[lookahead] == '}' || chars[lookahead] == ']') {
                index += 1;
                continue;
            }
        }

        cleaned.push(character);
        index += 1;
    }

    serde_json::from_str(&cleaned).map_err(|e| e.to_string())
}

fn collect_extension_snippets(
    extensions_dir: &Path,
    enabled_ids: &HashSet<String>,
) -> Result<Vec<ExtensionSnippet>, String> {
    if !extensions_dir.exists() {
        return Ok(Vec::new());
    }

    let entries = fs::read_dir(extensions_dir)
        .map_err(|e| format!("Failed to read extensions directory: {}", e))?;
    let mut snippets = Vec::new();

    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => continue,
        };
        let extension_path = entry.path();
        if !extension_path.is_dir() {
            continue;
        }

        let manifest_path = extension_path.join("package.json");
        let package_json: serde_json::Value = match fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|content| serde_json::from_str(&content).ok())
        {
            Some(value) => value,
            None => continue,
        };

        let publisher = package_json.get("publisher").and_then(|v| v.as_str()).unwrap_or("unknown");
        let name = package_json.get("name").and_then(|v| v.as_str()).unwrap_or("unknown");
        let extension_id = format!("{}.{}", publisher, name);
        if !enabled_ids.contains(&extension_id) {
            continue;
        }

        let Some(snippet_contributions) = package_json
            .get("contributes")
            .and_then(|contributes| contributes.get("snippets"))
            .and_then(|value| value.as_array())
        else {
            continue;
        };

        for contribution in snippet_contributions {
            let Some(relative_path) = contribution.get("path").and_then(|v| v.as_str()) else {
                continue;
            };
            if relative_path.contains("..") || Path::new(relative_path).is_absolute() {
                warn!("[Extensions] Skipping unsafe snippet path: {}", relative_path);
                continue;
            }
            let snippet_path = extension_path.join(relative_path);
            let content = match fs::read_to_string(&snippet_path) {
                Ok(content) => content,
                Err(err) => {
                    warn!("[Extensions] Failed to read snippet file {:?}: {}", snippet_path, err);
                    continue;
                }
            };
            let snippet_json: serde_json::Value = match parse_jsonc(&content) {
                Ok(value) => value,
                Err(err) => {
                    warn!("[Extensions] Failed to parse snippet file {:?}: {}", snippet_path, err);
                    continue;
                }
            };
            let Some(object) = snippet_json.as_object() else {
                continue;
            };
            let contribution_language = contribution
                .get("language")
                .and_then(|v| v.as_str())
                .unwrap_or("")
                .trim()
                .to_string();

            for (snippet_name, definition) in object {
                let Some(definition_object) = definition.as_object() else {
                    continue;
                };
                let prefix = match definition_object.get("prefix") {
                    Some(serde_json::Value::String(value)) => vec![value.clone()],
                    Some(serde_json::Value::Array(values)) => values
                        .iter()
                        .filter_map(|value| value.as_str().map(String::from))
                        .collect(),
                    _ => Vec::new(),
                };
                if prefix.is_empty() {
                    continue;
                }
                let body = match definition_object.get("body") {
                    Some(serde_json::Value::String(value)) => vec![value.clone()],
                    Some(serde_json::Value::Array(values)) => values
                        .iter()
                        .filter_map(|value| value.as_str().map(String::from))
                        .collect(),
                    _ => Vec::new(),
                };
                if body.is_empty() {
                    continue;
                }
                let description = definition_object
                    .get("description")
                    .and_then(|v| v.as_str())
                    .map(String::from);

                let mut scope: Vec<String> = definition_object
                    .get("scope")
                    .and_then(|v| v.as_str())
                    .unwrap_or("")
                    .split(',')
                    .map(|value| value.trim().to_string())
                    .filter(|value| !value.is_empty())
                    .collect();

                if scope.is_empty() && !contribution_language.is_empty() {
                    scope = contribution_language
                        .split(',')
                        .map(|value| value.trim().to_string())
                        .filter(|value| !value.is_empty())
                        .collect();
                }

                snippets.push(ExtensionSnippet {
                    extension_id: extension_id.clone(),
                    name: snippet_name.clone(),
                    prefix,
                    body,
                    description,
                    scope,
                });
            }
        }
    }

    Ok(snippets)
}

fn register_extension_themes(
    theme_registry: &crate::commands::ThemeRegistry, extension_id: &str, extension_path: &Path,
    package_json: &serde_json::Value,
) -> usize {
    let Some(themes) = package_json
        .get("contributes")
        .and_then(|contributes| contributes.get("themes"))
        .and_then(|value| value.as_array())
    else {
        return 0;
    };

    let mut count = 0;

    for theme in themes {
        let Some(relative_path) = theme.get("path").and_then(|v| v.as_str()) else {
            continue;
        };
        if relative_path.contains("..") || Path::new(relative_path).is_absolute() {
            warn!("[Extensions] Skipping unsafe theme path: {}", relative_path);
            continue;
        }
        let theme_path = extension_path.join(relative_path);
        let content = match fs::read_to_string(&theme_path) {
            Ok(content) => content,
            Err(err) => {
                warn!("[Extensions] Failed to read theme file {:?}: {}", theme_path, err);
                continue;
            }
        };
        let theme_json: serde_json::Value = match parse_jsonc(&content) {
            Ok(value) => value,
            Err(err) => {
                warn!("[Extensions] Failed to parse theme file {:?}: {}", theme_path, err);
                continue;
            }
        };

        let label = theme
            .get("label")
            .and_then(|v| v.as_str())
            .or_else(|| theme_json.get("name").and_then(|v| v.as_str()))
            .unwrap_or("Extension Theme");
        let theme_id = format!(
            "{}:{}",
            extension_id,
            label.to_lowercase().replace(' ', "-").replace(':', "-")
        );

        let theme_type = match theme_json.get("type").and_then(|v| v.as_str()).unwrap_or("dark") {
            "light" | "vs" => crate::commands::ThemeType::Light,
            "hc" | "high-contrast" => crate::commands::ThemeType::HighContrast,
            "hcLight" | "high-contrast-light" => crate::commands::ThemeType::HighContrastLight,
            _ => {
                let ui_theme =
                    theme.get("uiTheme").and_then(|v| v.as_str()).unwrap_or("vs-dark");
                if ui_theme == "vs" {
                    crate::commands::ThemeType::Light
                } else {
                    crate::commands::ThemeType::Dark
                }
            }
        };

        let mut colors = HashMap::new();
        if let Some(color_object) =
            theme_json.get("colors").and_then(|value| value.as_object())
        {
            for (key, value) in color_object {
                if let Some(color) = value.as_str() {
                    colors.insert(key.clone(), color.to_string());
                }
            }
        }

        let mut token_colors = Vec::new();
        if let Some(token_array) =
            theme_json.get("tokenColors").and_then(|value| value.as_array())
        {
            for token in token_array {
                let Some(token_object) = token.as_object() else {
                    continue;
                };
                let name = token_object.get("name").and_then(|v| v.as_str()).map(String::from);
                let scope = match token_object.get("scope") {
                    Some(serde_json::Value::String(value)) => value
                        .split(',')
                        .map(|scope| scope.trim().to_string())
                        .filter(|scope| !scope.is_empty())
                        .collect(),
                    Some(serde_json::Value::Array(values)) => values
                        .iter()
                        .filter_map(|value| value.as_str().map(String::from))
                        .collect(),
                    _ => Vec::new(),
                };
                let settings = token_object.get("settings");
                let foreground = settings
                    .and_then(|value| value.get("foreground"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let background = settings
                    .and_then(|value| value.get("background"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                let font_style = settings
                    .and_then(|value| value.get("fontStyle"))
                    .and_then(|v| v.as_str())
                    .map(String::from);
                token_colors.push(crate::commands::TokenColor {
                    name,
                    scope,
                    settings: crate::commands::TokenColorSettings {
                        foreground,
                        background,
                        font_style,
                    },
                });
            }
        }

        let color_theme = crate::commands::ColorTheme {
            id: theme_id,
            label: label.to_string(),
            owner: extension_id.to_string(),
            theme_type,
            colors,
            token_colors,
        };
        if let Err(err) = theme_registry.register_color_theme(color_theme) {
            warn!("[Extensions] Failed to register theme for {}: {}", extension_id, err);
        } else {
            count += 1;
        }
    }

    count
}

fn resolve_vscode_extensions_dir() -> Result<PathBuf, String> {
    std::env::var("VSCODE_EXTENSIONS_DIR")
        .map(PathBuf::from)
        .ok()
        .or_else(|| {
            std::env::var("HOME")
                .or_else(|_| std::env::var("USERPROFILE"))
                .ok()
                .map(|home| PathBuf::from(home).join(".vscode").join("extensions"))
        })
        .ok_or_else(|| "Could not resolve VS Code extensions directory".to_string())
}

fn read_vscode_extension_candidates(
    source_dir: &Path,
) -> Result<BTreeMap<String, (Version, PathBuf, serde_json::Value)>, String> {
    if !source_dir.exists() {
        return Err(format!(
            "VS Code extensions directory not found: {}",
            source_dir.display()
        ));
    }

    let entries = fs::read_dir(source_dir)
        .map_err(|e| format!("Failed to read VS Code extensions directory: {}", e))?;

    let mut candidates = BTreeMap::new();

    for entry in entries {
        let entry = match entry {
            Ok(entry) => entry,
            Err(_) => continue,
        };
        let path = entry.path();
        if !path.is_dir() {
            continue;
        }
        let manifest_path = path.join("package.json");
        let package_json: serde_json::Value = match fs::read_to_string(&manifest_path)
            .ok()
            .and_then(|content| serde_json::from_str(&content).ok())
        {
            Some(value) => value,
            None => continue,
        };
        let Some(publisher) = package_json.get("publisher").and_then(|v| v.as_str()) else {
            continue;
        };
        let Some(name) = package_json.get("name").and_then(|v| v.as_str()) else {
            continue;
        };
        let version = package_json
            .get("version")
            .and_then(|v| v.as_str())
            .and_then(|value| Version::parse(value).ok())
            .unwrap_or_else(|| Version::new(0, 0, 0));
        let extension_id = format!("{}.{}", publisher, name);

        let should_replace = match candidates.get(&extension_id) {
            Some((existing_version, _, _)) => version > *existing_version,
            None => true,
        };
        if should_replace {
            candidates.insert(extension_id, (version, path, package_json));
        }
    }

    Ok(candidates)
}

fn installed_extension_version(target_dir: &Path, extension_id: &str) -> Option<(String, Version)> {
    let content = fs::read_to_string(target_dir.join(extension_id).join("package.json")).ok()?;
    let value: serde_json::Value = serde_json::from_str(&content).ok()?;
    let raw = value.get("version")?.as_str()?.to_string();
    let version = Version::parse(&raw).unwrap_or_else(|_| Version::new(0, 0, 0));
    Some((raw, version))
}

fn list_vscode_extensions_from(
    source_dir: &Path, target_dir: &Path,
) -> Result<Vec<VscodeExtensionCandidate>, String> {
    let candidates = read_vscode_extension_candidates(source_dir)?;
    let mut extensions = Vec::new();
    for (extension_id, (version, _path, manifest)) in candidates {
        let publisher = manifest
            .get("publisher")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string();
        let name = manifest
            .get("name")
            .and_then(|value| value.as_str())
            .unwrap_or_default()
            .to_string();
        let display_name = manifest
            .get("displayName")
            .and_then(|value| value.as_str())
            .map(String::from);
        let description = manifest
            .get("description")
            .and_then(|value| value.as_str())
            .map(String::from);
        let installed = installed_extension_version(target_dir, &extension_id);
        let update_available = installed
            .as_ref()
            .map(|(_, installed_version)| version > *installed_version)
            .unwrap_or(false);
        extensions.push(VscodeExtensionCandidate {
            id: extension_id,
            publisher,
            name,
            display_name,
            version: manifest
                .get("version")
                .and_then(|value| value.as_str())
                .unwrap_or_default()
                .to_string(),
            description,
            installed_version: installed.map(|(raw, _)| raw),
            update_available,
        });
    }
    extensions.sort_by(|left, right| {
        let left_name = left.display_name.as_deref().unwrap_or(&left.name).to_lowercase();
        let right_name = right.display_name.as_deref().unwrap_or(&right.name).to_lowercase();
        left_name.cmp(&right_name).then_with(|| left.id.cmp(&right.id))
    });
    Ok(extensions)
}

#[cfg(test)]
fn import_vscode_extensions_from(
    source_dir: &Path, target_dir: &Path,
) -> Result<Vec<String>, String> {
    import_vscode_extensions_from_selected(source_dir, target_dir, None)
}

fn import_vscode_extensions_from_selected(
    source_dir: &Path, target_dir: &Path, selected: Option<&HashSet<String>>,
) -> Result<Vec<String>, String> {
    let candidates = read_vscode_extension_candidates(source_dir)?;

    fs::create_dir_all(target_dir)
        .map_err(|e| format!("Failed to create extensions directory: {}", e))?;

    let mut imported = Vec::new();
    for (extension_id, (version, source_path, _manifest)) in candidates {
        if let Some(selected) = selected {
            if !selected.contains(&extension_id) {
                continue;
            }
        }
        let destination = target_dir.join(&extension_id);
        let should_import = if !destination.exists() {
            true
        } else {
            let installed_version = installed_extension_version(target_dir, &extension_id)
                .map(|(_, version)| version)
                .unwrap_or_else(|| Version::new(0, 0, 0));
            if version > installed_version {
                true
            } else if version < installed_version {
                false
            } else {
                directory_fingerprint(&source_path) != directory_fingerprint(&destination)
            }
        };
        if !should_import {
            continue;
        }

        let stamp = std::time::SystemTime::now()
            .duration_since(std::time::UNIX_EPOCH)
            .map(|value| value.as_nanos())
            .unwrap_or(0);
        let temp_destination =
            target_dir.join(format!(".{}.import-{}-{}", extension_id, std::process::id(), stamp));
        let backup_destination = target_dir.join(format!(".{}.backup", extension_id));

        if let Err(err) = copy_dir_recursive(&source_path, &temp_destination) {
            warn!("[Extensions] Failed to stage import {}: {}", extension_id, err);
            let _ = remove_dir_if_exists(&temp_destination);
            continue;
        }

        let had_destination = destination.exists();
        if had_destination {
            let _ = remove_dir_if_exists(&backup_destination);
            if let Err(err) = fs::rename(&destination, &backup_destination) {
                warn!(
                    "[Extensions] Failed to stage existing {} for replacement: {}",
                    extension_id, err
                );
                let _ = remove_dir_if_exists(&temp_destination);
                continue;
            }
        }

        match fs::rename(&temp_destination, &destination) {
            Ok(()) => {
                if had_destination {
                    let _ = remove_dir_if_exists(&backup_destination);
                }
                info!(
                    "[Extensions] Imported {} from {:?} to {:?}",
                    extension_id, source_path, destination
                );
                imported.push(extension_id);
            }
            Err(err) => {
                warn!("[Extensions] Failed to install imported {}: {}", extension_id, err);
                let _ = remove_dir_if_exists(&temp_destination);
                if had_destination {
                    let _ = fs::rename(&backup_destination, &destination);
                }
            }
        }
    }

    imported.sort();
    Ok(imported)
}

fn directory_fingerprint(root: &Path) -> Option<String> {
    fn collect(root: &Path, current: &Path, files: &mut Vec<PathBuf>) -> std::io::Result<()> {
        let mut entries: Vec<_> = fs::read_dir(current)?.collect::<std::io::Result<Vec<_>>>()?;
        entries.sort_by_key(|entry| entry.file_name());
        for entry in entries {
            if entry.file_name() == ".git" {
                continue;
            }
            let path = entry.path();
            let file_type = entry.file_type()?;
            if file_type.is_dir() {
                collect(root, &path, files)?;
            } else if file_type.is_file() {
                files.push(path);
            }
        }
        Ok(())
    }

    let mut files = Vec::new();
    collect(root, root, &mut files).ok()?;
    let mut hasher = Sha256::new();
    for file in files {
        let relative = file.strip_prefix(root).ok()?;
        hasher.update(relative.to_string_lossy().as_bytes());
        hasher.update([0u8]);
        let bytes = fs::read(&file).ok()?;
        hasher.update((bytes.len() as u64).to_le_bytes());
        hasher.update(&bytes);
    }
    Some(format!("{:x}", hasher.finalize()))
}

fn copy_dir_recursive(source: &Path, destination: &Path) -> Result<(), String> {
    fs::create_dir_all(destination)
        .map_err(|e| format!("Failed to create directory {:?}: {}", destination, e))?;
    let entries = fs::read_dir(source)
        .map_err(|e| format!("Failed to read directory {:?}: {}", source, e))?;
    for entry in entries {
        let entry = entry.map_err(|e| format!("Failed to read directory entry: {}", e))?;
        let name = entry.file_name();
        if name == ".git" {
            continue;
        }
        let source_path = entry.path();
        let destination_path = destination.join(&name);
        let file_type = entry
            .file_type()
            .map_err(|e| format!("Failed to read file type {:?}: {}", source_path, e))?;
        if file_type.is_dir() {
            copy_dir_recursive(&source_path, &destination_path)?;
        } else if file_type.is_file() {
            fs::copy(&source_path, &destination_path).map_err(|e| {
                format!("Failed to copy {:?} to {:?}: {}", source_path, destination_path, e)
            })?;
            #[cfg(unix)]
            {
                if let Ok(metadata) = fs::metadata(&source_path) {
                    let _ = fs::set_permissions(&destination_path, metadata.permissions());
                }
            }
        }
    }
    Ok(())
}

fn extension_engine_warning(package_json: &serde_json::Value) -> Option<String> {
    let raw = package_json.get("engines")?.get("vscode")?.as_str()?.trim();
    let cleaned = raw
        .trim_start_matches(|character: char| matches!(character, '^' | '~' | '>' | '<' | '=' | ' '));
    let base = cleaned.split('-').next().unwrap_or(cleaned);
    let mut parts = base.split('.');
    let major: u64 = parts.next()?.parse().ok()?;
    let minor: u64 = parts.next().and_then(|value| value.parse().ok()).unwrap_or(0);
    let patch: u64 = parts.next().and_then(|value| value.parse().ok()).unwrap_or(0);
    let required = Version::new(major, minor, patch);
    let supported = Version::new(1, 110, 0);
    if required > supported {
        Some(format!("requires VS Code {} but MRCode emulates 1.110.0", raw))
    } else {
        None
    }
}

fn collect_extension_configuration_defaults(
    package_json: &serde_json::Value,
) -> serde_json::Map<String, serde_json::Value> {
    let mut defaults = serde_json::Map::new();
    let Some(contributes) = package_json.get("contributes") else {
        return defaults;
    };

    if let Some(configuration) = contributes.get("configuration") {
        let entries: Vec<&serde_json::Value> = match configuration {
            serde_json::Value::Array(items) => items.iter().collect(),
            serde_json::Value::Object(_) => vec![configuration],
            _ => Vec::new(),
        };
        for entry in entries {
            let Some(properties) =
                entry.get("properties").and_then(|value| value.as_object())
            else {
                continue;
            };
            for (key, property) in properties {
                if let Some(default) = property.get("default") {
                    if !default.is_null() {
                        defaults.insert(key.clone(), default.clone());
                    }
                }
            }
        }
    }

    if let Some(configuration_defaults) = contributes
        .get("configurationDefaults")
        .and_then(|value| value.as_object())
    {
        for (key, value) in configuration_defaults {
            if !value.is_null() {
                defaults.insert(key.clone(), value.clone());
            }
        }
    }

    defaults
}

fn collect_command_keybindings(package_json: &serde_json::Value) -> HashMap<String, String> {
    let mut map = HashMap::new();
    let Some(keybindings) = package_json
        .get("contributes")
        .and_then(|contributes| contributes.get("keybindings"))
        .and_then(|value| value.as_array())
    else {
        return map;
    };

    for keybinding in keybindings {
        let Some(command) = keybinding.get("command").and_then(|value| value.as_str()) else {
            continue;
        };
        if command.starts_with('-') {
            continue;
        }
        let Some(key) = keybinding.get("key").and_then(|value| value.as_str()) else {
            continue;
        };
        map.entry(command.to_string()).or_insert_with(|| key.to_string());
    }

    map
}

async fn tree_item_via_ipc(
    ipc_manager: Arc<IpcManager>, view_id: String, element: serde_json::Value,
) -> Result<serde_json::Value, String> {
    let response = ipc_manager
        .request(
            "main",
            "treeView:getTreeItem",
            json!({
                "viewId": view_id,
                "element": element,
            }),
        )
        .await?;

    if let Some(obj) = response.as_object() {
        let success = obj.get("success").and_then(|v| v.as_bool()).unwrap_or(true);
        if success {
            if let Some(item) = obj.get("item") {
                return Ok(item.clone());
            }
        } else if let Some(error) = obj.get("error").and_then(|v| v.as_str()) {
            return Err(error.to_string());
        }
    }

    Ok(response)
}

fn remove_dir_if_exists(path: &Path) -> Result<(), std::io::Error> {
    if !path.exists() {
        return Ok(());
    }

    match fs::remove_dir_all(path) {
        Ok(_) => Ok(()),
        Err(e) if e.kind() == ErrorKind::NotFound => Ok(()),
        Err(e) => Err(e),
    }
}

/// Computes the SHA256 hash of a file and returns the hex-encoded digest.
fn compute_file_hash(path: &Path) -> Result<String, String> {
    let mut file =
        fs::File::open(path).map_err(|e| format!("Failed to open file for hashing: {}", e))?;
    let mut hasher = Sha256::new();
    io::copy(&mut file, &mut hasher).map_err(|e| format!("Failed to compute hash: {}", e))?;
    Ok(format!("{:x}", hasher.finalize()))
}

/// Parsed identity fields extracted from `extension.vsixmanifest`.
struct VsixManifestIdentity {
    id: String,
    version: String,
    publisher: String,
}

/// Parses the `extension.vsixmanifest` XML content and extracts the `<Identity>` element
/// attributes (Id, Version, Publisher).
fn parse_vsix_manifest_xml(xml: &str) -> Result<VsixManifestIdentity, String> {
    let mut reader = Reader::from_str(xml);

    let mut id = None;
    let mut version = None;
    let mut publisher = None;

    let mut buf = Vec::new();

    loop {
        match reader.read_event_into(&mut buf) {
            Ok(Event::Start(ref e)) | Ok(Event::Empty(ref e)) => {
                let local_name = String::from_utf8_lossy(e.name().as_ref()).to_string();

                if current_name_matches(&local_name, "Identity") {
                    for attr_result in e.attributes() {
                        let attr = attr_result
                            .map_err(|e| format!("Failed to parse XML attribute: {}", e))?;
                        let key = String::from_utf8_lossy(attr.key.as_ref()).to_string();
                        let value = String::from_utf8_lossy(&attr.value).to_string();
                        match key.as_str() {
                            "Id" => id = Some(value),
                            "Version" => version = Some(value),
                            "Publisher" => publisher = Some(value),
                            _ => {}
                        }
                    }
                }
            }
            Ok(Event::End(_)) | Ok(Event::Eof) => break,
            Err(e) => return Err(format!("XML parse error: {}", e)),
            _ => {}
        }
        buf.clear();
    }

    let id = id.ok_or("Missing 'Id' attribute in Identity element of vsixmanifest")?;
    let version =
        version.ok_or("Missing 'Version' attribute in Identity element of vsixmanifest")?;
    let publisher =
        publisher.ok_or("Missing 'Publisher' attribute in Identity element of vsixmanifest")?;

    Ok(VsixManifestIdentity { id, version, publisher })
}

/// Checks whether a tag name matches an expected local name, ignoring any namespace prefix.
fn current_name_matches(tag: &str, expected: &str) -> bool {
    // Handle namespace-prefixed names like "ns:Identity"
    tag.rsplit(':').next() == Some(expected)
}

/// Verifies the integrity of a VSIX archive by checking:
/// 1. That `extension.vsixmanifest` exists in the archive
/// 2. That the manifest XML contains a valid `<Identity>` element with publisher, id, version
/// 3. That the extracted `package.json` matches the manifest identity
fn verify_vsix_manifest(
    archive: &mut ZipArchive<fs::File>, extracted_dir: &Path,
) -> Result<(), String> {
    // 1. Locate and read extension.vsixmanifest from the archive
    let manifest_xml = {
        let mut manifest_file = archive
            .by_name("extension.vsixmanifest")
            .map_err(|e| format!("extension.vsixmanifest not found in archive: {}", e))?;
        let mut contents = String::new();
        manifest_file
            .read_to_string(&mut contents)
            .map_err(|e| format!("Failed to read extension.vsixmanifest: {}", e))?;
        contents
    };

    // 2. Parse the manifest XML and extract Identity
    let identity = parse_vsix_manifest_xml(&manifest_xml)?;
    info!(
        "VSIX manifest identity: publisher={}, id={}, version={}",
        identity.publisher, identity.id, identity.version
    );

    // 3. Read package.json from extracted directory and compare
    let pkg_path = extracted_dir.join("package.json");
    let pkg_content = fs::read_to_string(&pkg_path)
        .map_err(|e| format!("Failed to read extracted package.json at {:?}: {}", pkg_path, e))?;
    let pkg: serde_json::Value = serde_json::from_str(&pkg_content)
        .map_err(|e| format!("Failed to parse extracted package.json: {}", e))?;

    let pkg_name = pkg.get("name").and_then(|v| v.as_str()).unwrap_or("");
    let pkg_version = pkg.get("version").and_then(|v| v.as_str()).unwrap_or("");
    let pkg_publisher = pkg.get("publisher").and_then(|v| v.as_str()).unwrap_or("");

    if pkg_name != identity.id {
        return Err(format!(
            "Package name mismatch: package.json says '{}', vsixmanifest says '{}'",
            pkg_name, identity.id
        ));
    }
    if pkg_version != identity.version {
        return Err(format!(
            "Package version mismatch: package.json says '{}', vsixmanifest says '{}'",
            pkg_version, identity.version
        ));
    }
    if pkg_publisher != identity.publisher {
        return Err(format!(
            "Package publisher mismatch: package.json says '{}', vsixmanifest says '{}'",
            pkg_publisher, identity.publisher
        ));
    }

    info!("VSIX manifest verification passed for {}.{}", identity.publisher, identity.id);
    Ok(())
}

fn install_vsix(vsix_path: String, extensions_root: PathBuf) -> Result<InstalledExtension, String> {
    // Compute SHA256 hash of the VSIX file before any processing
    let vsix_hash = compute_file_hash(Path::new(&vsix_path))?;
    info!("VSIX file SHA256: {}", vsix_hash);

    let skip_verify = std::env::var("MRCODE_SKIP_VSX_VERIFY").is_ok();

    let file =
        fs::File::open(&vsix_path).map_err(|e| format!("Failed to open .vsix file: {}", e))?;

    let mut archive =
        ZipArchive::new(file).map_err(|e| format!("Failed to read .vsix archive: {}", e))?;

    let mut manifest: Option<ExtensionManifest> = None;
    let mut extension_folder: Option<String> = None;

    for i in 0..archive.len() {
        let mut file =
            archive.by_index(i).map_err(|e| format!("Failed to read archive entry: {}", e))?;

        let file_path = file.name().to_string();

        if file_path == "extension/package.json" {
            let mut contents = String::new();
            io::Read::read_to_string(&mut file, &mut contents)
                .map_err(|e| format!("Failed to read package.json: {}", e))?;

            manifest = Some(
                serde_json::from_str(&contents)
                    .map_err(|e| format!("Failed to parse package.json: {}", e))?,
            );
            extension_folder = Some("extension".to_string());
            break;
        }
    }

    let manifest = manifest.ok_or("No valid package.json found in .vsix file")?;
    let extension_folder = extension_folder.ok_or("No extension folder found")?;

    validate_manifest(&manifest)?;

    let new_version = Version::parse(&manifest.version).unwrap_or_else(|_| Version::new(0, 0, 0));
    let extension_id = format!("{}.{}", manifest.publisher, manifest.name);
    let install_path = extensions_root.join(&extension_id);

    if install_path.exists() {
        if let Some(existing_version) = read_existing_extension_version(&install_path) {
            if existing_version > new_version {
                return Err(format!(
                    "Installed version {} is newer than requested {} for {}",
                    existing_version, new_version, extension_id
                ));
            }
        }

        fs::remove_dir_all(&install_path)
            .map_err(|e| format!("Failed to replace existing extension directory: {}", e))?;
    }

    fs::create_dir_all(&install_path)
        .map_err(|e| format!("Failed to create extension directory: {}", e))?;

    let canonical_install = fs::canonicalize(&install_path).unwrap_or_else(|_| install_path.clone());

    let extraction_result: Result<(), String> = (|| {
    for i in 0..archive.len() {
        let mut file =
            archive.by_index(i).map_err(|e| format!("Failed to read archive entry: {}", e))?;

        let path = file.name().to_string();

        // Security: validate that the path does not contain directory traversal
        if path.contains("..") {
            continue; // Skip paths with parent directory references
        }

        if let Some(relative_path) = path.strip_prefix(&format!("{}/", extension_folder)) {
            let outpath = install_path.join(relative_path);

            // Security: verify the canonicalized output path is within the install directory
            // This prevents Zip Slip attacks where archive entries contain paths like "../../../etc/passwd"
            if let Some(parent) = outpath.parent() {
                if parent.exists() {
                    if let Ok(canonical_parent) = fs::canonicalize(parent) {
                        if !canonical_parent.starts_with(&canonical_install) {
                            warn!("Skipping path outside install dir: {}", relative_path);
                            continue;
                        }
                    }
                } else {
                    // Parent doesn't exist yet — verify the path itself doesn't escape
                    let clean_relative = Path::new(relative_path);
                    let mut depth = 0isize;
                    for component in clean_relative.components() {
                        match component {
                            std::path::Component::ParentDir => {
                                depth -= 1;
                                if depth < 0 {
                                    warn!("Skipping path with traversal: {}", relative_path);
                                    continue;
                                }
                            }
                            std::path::Component::Normal(_) => depth += 1,
                            _ => {}
                        }
                    }
                }

                fs::create_dir_all(parent)
                    .map_err(|e| format!("Failed to create parent directory: {}", e))?;
            }

            if file.is_dir() {
                fs::create_dir_all(&outpath)
                    .map_err(|e| format!("Failed to create directory: {}", e))?;
            } else {
                // Enforce maximum single file size of 500MB
                const MAX_SINGLE_FILE_SIZE: u64 = 500 * 1024 * 1024;
                if file.size() > MAX_SINGLE_FILE_SIZE {
                    warn!("Skipping oversized file: {} ({} bytes)", relative_path, file.size());
                    continue;
                }

                let mut outfile = fs::File::create(&outpath)
                    .map_err(|e| format!("Failed to create file: {}", e))?;

                io::copy(&mut file, &mut outfile)
                    .map_err(|e| format!("Failed to extract file: {}", e))?;
                #[cfg(unix)]
                {
                    use std::os::unix::fs::PermissionsExt;
                    if let Some(mode) = file.unix_mode() {
                        let _ = fs::set_permissions(
                            &outpath,
                            fs::Permissions::from_mode(mode & 0o777),
                        );
                    }
                }
            }
        }
    }

    // VSIX manifest verification (skip if MRCODE_SKIP_VSX_VERIFY is set)
    if skip_verify {
        warn!(
            "Skipping VSIX manifest verification for {} (MRCODE_SKIP_VSX_VERIFY is set)",
            extension_id
        );
    } else {
        verify_vsix_manifest(&mut archive, &install_path)?;
    }

    Ok(())
    })();

    if let Err(err) = extraction_result {
        let _ = fs::remove_dir_all(&install_path);
        return Err(err);
    }

    let mut dependency_list = manifest.extension_dependencies.clone().unwrap_or_default();
    if let Some(pack) = manifest.extension_pack.clone() {
        dependency_list.extend(pack);
    }
    dependency_list.sort();
    dependency_list.dedup();

    let categories = manifest.categories.clone().unwrap_or_default();
    let repository = manifest.repository.as_ref().and_then(extract_repository_url);

    info!(
        "Successfully installed extension {} v{} (SHA256: {})",
        extension_id, manifest.version, vsix_hash
    );

    Ok(InstalledExtension {
        id: extension_id,
        name: manifest.name,
        display_name: manifest.display_name,
        version: manifest.version,
        publisher: manifest.publisher,
        description: manifest.description,
        path: install_path.to_string_lossy().to_string(),
        contributes: manifest.contributes.as_ref().map(ExtensionContributes::from_json),
        dependencies: dependency_list,
        categories,
        repository,
    })
}

fn validate_manifest(manifest: &ExtensionManifest) -> Result<(), String> {
    if manifest.name.is_empty() {
        return Err("Extension name is required".to_string());
    }

    if manifest.version.is_empty() {
        return Err("Extension version is required".to_string());
    }

    if manifest.publisher.is_empty() {
        return Err("Extension publisher is required".to_string());
    }

    if !manifest.name.chars().all(|c| c.is_lowercase() || c.is_numeric() || c == '-') {
        return Err("Extension name must be lowercase alphanumeric with hyphens".to_string());
    }

    if Version::parse(&manifest.version).is_err() {
        return Err("Extension version must follow semantic versioning".to_string());
    }

    Ok(())
}

fn read_existing_extension_version(path: &Path) -> Option<Version> {
    let manifest = read_extension_manifest_from_disk(path).ok()?;
    Version::parse(&manifest.version).ok()
}

fn read_extension_manifest_from_disk(path: &Path) -> Result<ExtensionManifest, String> {
    let manifest_path = path.join("package.json");
    let contents =
        fs::read_to_string(manifest_path).map_err(|e| format!("Failed to read manifest: {}", e))?;
    serde_json::from_str(&contents).map_err(|e| format!("Failed to parse manifest: {}", e))
}

fn extract_repository_url(value: &serde_json::Value) -> Option<String> {
    if let Some(url) = value.as_str() {
        return Some(url.to_string());
    }

    if let Some(obj) = value.as_object() {
        if let Some(url) = obj.get("url").and_then(|v| v.as_str()) {
            return Some(url.to_string());
        }
    }

    None
}

async fn ensure_extension_dependencies(
    dependencies: &[String], app_dirs: &mrcode_core::AppDirectories,
) -> Result<Vec<InstalledExtension>, String> {
    if dependencies.is_empty() {
        return Ok(Vec::new());
    }

    let extensions_root = app_dirs.extensions_dir.clone();
    let mut visited = HashSet::new();
    let mut queue: VecDeque<String> = dependencies.iter().cloned().collect();
    let mut installed = Vec::new();

    while let Some(dep_id) = queue.pop_front() {
        if !visited.insert(dep_id.clone()) || dep_id.trim().is_empty() {
            continue;
        }

        let dependency_path = extensions_root.join(&dep_id);
        if dependency_path.exists() {
            for nested in read_manifest_dependencies_from_disk(&dependency_path) {
                queue.push_back(nested);
            }
            continue;
        }

        let (publisher, name) = match parse_extension_id(&dep_id) {
            Some(parts) => parts,
            None => {
                warn!("[Extensions] Invalid dependency identifier '{}'", dep_id);
                continue;
            }
        };

        info!("[Extensions] Auto-installing dependency {}", dep_id);

        let details = marketplace::get_extension_details(publisher.clone(), name.clone()).await?;
        let vsix_path =
            marketplace::download_extension(publisher, name, details.version.clone()).await?;
        let vsix_string = vsix_path.to_string_lossy().to_string();
        let extensions_root_clone = extensions_root.clone();

        let installed_dep =
            tokio::task::spawn_blocking(move || install_vsix(vsix_string, extensions_root_clone))
                .await
                .map_err(|e| format!("Task failed: {}", e))??;

        if let Err(err) = fs::remove_file(&vsix_path) {
            if err.kind() != ErrorKind::NotFound {
                warn!("[Extensions] Failed to delete temporary VSIX {:?}: {}", vsix_path, err);
            }
        }

        for nested in &installed_dep.dependencies {
            queue.push_back(nested.clone());
        }

        installed.push(installed_dep);
    }

    Ok(installed)
}

fn parse_extension_id(id: &str) -> Option<(String, String)> {
    let mut parts = id.splitn(2, '.');
    let publisher = parts.next()?.trim();
    let name = parts.next()?.trim();
    if publisher.is_empty() || name.is_empty() {
        return None;
    }
    Some((publisher.to_string(), name.to_string()))
}

fn read_manifest_dependencies_from_disk(path: &Path) -> Vec<String> {
    let manifest = match read_extension_manifest_from_disk(path) {
        Ok(value) => value,
        Err(_) => return Vec::new(),
    };

    let mut deps = manifest.extension_dependencies.unwrap_or_default();

    if let Some(pack) = manifest.extension_pack {
        deps.extend(pack);
    }

    deps.sort();
    deps.dedup();
    deps
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn engine_warning_flags_newer_vscode() {
        let newer = json!({"engines": {"vscode": "^1.115.0"}});
        assert!(extension_engine_warning(&newer).is_some());
        let supported = json!({"engines": {"vscode": "^1.110.0"}});
        assert!(extension_engine_warning(&supported).is_none());
        let older = json!({"engines": {"vscode": "^1.90.0"}});
        assert!(extension_engine_warning(&older).is_none());
    }

    #[test]
    fn collects_command_keybindings() {
        let package_json =
            json!({"contributes": {"keybindings": [{"command": "a.b", "key": "Ctrl+K"}]}});
        let map = collect_command_keybindings(&package_json);
        assert_eq!(map.get("a.b").map(String::as_str), Some("Ctrl+K"));
    }

    #[test]
    fn parses_jsonc_with_comments_and_trailing_commas() {
        let value = parse_jsonc(
            r#"{
                // comment
                "Export Constant": {
                    "prefix": "exc",
                    "body": "export const ${1:name} = '${2:value}'",
                },
                /* block */
                "Other": { "prefix": "o", "body": ["a", "b",], },
            }"#,
        )
        .unwrap();
        assert_eq!(value["Export Constant"]["prefix"], "exc");
        assert_eq!(value["Other"]["body"][1], "b");
    }

    #[test]
    fn collects_snippets_from_extension_dir() {
        let root = std::env::temp_dir()
            .join(format!("mrcode-snippets-test-{}", uuid::Uuid::new_v4()));
        let extension_dir = root.join("pub.ext");
        fs::create_dir_all(&extension_dir).unwrap();
        fs::write(
            extension_dir.join("package.json"),
            json!({
                "publisher": "pub",
                "name": "ext",
                "version": "1.0.0",
                "contributes": {
                    "snippets": [{"language": "javascript", "path": "./snippets.json"}]
                }
            })
            .to_string(),
        )
        .unwrap();
        fs::write(
            extension_dir.join("snippets.json"),
            json!({
                "Log": {"prefix": "log", "body": ["console.log($1);", "$0"], "description": "log"}
            })
            .to_string(),
        )
        .unwrap();

        let enabled_ids = HashSet::from(["pub.ext".to_string()]);
        let snippets = collect_extension_snippets(&root, &enabled_ids).unwrap();
        assert_eq!(snippets.len(), 1);
        assert_eq!(snippets[0].prefix, vec!["log"]);
        assert_eq!(snippets[0].scope, vec!["javascript"]);
        assert_eq!(snippets[0].body.len(), 2);

        let _ = fs::remove_dir_all(&root);
    }

    #[test]
    fn imports_vscode_extensions_highest_version() {
        let base =
            std::env::temp_dir().join(format!("mrcode-import-test-{}", uuid::Uuid::new_v4()));
        let source = base.join("source");
        let target = base.join("target");
        for (dir, version) in [("pub.ext-1.0.0", "1.0.0"), ("pub.ext-2.0.0", "2.0.0")] {
            let path = source.join(dir);
            fs::create_dir_all(&path).unwrap();
            fs::write(
                path.join("package.json"),
                json!({"publisher": "pub", "name": "ext", "version": version}).to_string(),
            )
            .unwrap();
            fs::write(path.join("main.js"), format!("// {}", version)).unwrap();
        }

        let imported = import_vscode_extensions_from(&source, &target).unwrap();
        assert_eq!(imported, vec!["pub.ext".to_string()]);
        assert_eq!(
            fs::read_to_string(target.join("pub.ext").join("main.js")).unwrap(),
            "// 2.0.0"
        );

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn lists_vscode_extensions_and_imports_only_selected() {
        let base =
            std::env::temp_dir().join(format!("mrcode-import-select-test-{}", uuid::Uuid::new_v4()));
        let source = base.join("source");
        let target = base.join("target");
        for (dir, publisher, name, version) in [
            ("pub.one-1.0.0", "pub", "one", "1.0.0"),
            ("pub.two-2.0.0", "pub", "two", "2.0.0"),
        ] {
            let path = source.join(dir);
            fs::create_dir_all(&path).unwrap();
            fs::write(
                path.join("package.json"),
                json!({
                    "publisher": publisher,
                    "name": name,
                    "displayName": format!("Extension {}", name),
                    "description": "desc",
                    "version": version
                })
                .to_string(),
            )
            .unwrap();
            fs::write(path.join("main.js"), format!("// {}", version)).unwrap();
        }

        let listed = list_vscode_extensions_from(&source, &target).unwrap();
        assert_eq!(listed.len(), 2);
        assert_eq!(listed[0].id, "pub.one");
        assert_eq!(listed[0].display_name.as_deref(), Some("Extension one"));
        assert_eq!(listed[0].installed_version, None);
        assert!(!listed[0].update_available);

        let selected = HashSet::from(["pub.two".to_string()]);
        let imported =
            import_vscode_extensions_from_selected(&source, &target, Some(&selected)).unwrap();
        assert_eq!(imported, vec!["pub.two".to_string()]);
        assert!(!target.join("pub.one").exists());
        assert_eq!(fs::read_to_string(target.join("pub.two/main.js")).unwrap(), "// 2.0.0");

        let updated_path = source.join("pub.two-2.1.0");
        fs::create_dir_all(&updated_path).unwrap();
        fs::write(
            updated_path.join("package.json"),
            json!({
                "publisher": "pub",
                "name": "two",
                "version": "2.1.0"
            })
            .to_string(),
        )
        .unwrap();
        fs::write(updated_path.join("main.js"), "// 2.1.0").unwrap();

        let listed = list_vscode_extensions_from(&source, &target).unwrap();
        let two = listed.iter().find(|entry| entry.id == "pub.two").unwrap();
        assert_eq!(two.version, "2.1.0");
        assert_eq!(two.installed_version.as_deref(), Some("2.0.0"));
        assert!(two.update_available);

        let empty = HashSet::new();
        let none = import_vscode_extensions_from_selected(&source, &target, Some(&empty)).unwrap();
        assert!(none.is_empty());

        let _ = fs::remove_dir_all(&base);
    }

    #[test]
    fn imports_updates_existing_extension_and_skips_unchanged() {
        let base =
            std::env::temp_dir().join(format!("mrcode-import-update-test-{}", uuid::Uuid::new_v4()));
        let source = base.join("source");
        let target = base.join("target");
        let source_ext = source.join("pub.ext-1.0.0");
        fs::create_dir_all(&source_ext).unwrap();
        fs::write(
            source_ext.join("package.json"),
            json!({"publisher": "pub", "name": "ext", "version": "1.0.0"}).to_string(),
        )
        .unwrap();
        fs::write(source_ext.join("main.js"), "// v1").unwrap();

        let first = import_vscode_extensions_from(&source, &target).unwrap();
        assert_eq!(first, vec!["pub.ext".to_string()]);
        assert_eq!(fs::read_to_string(target.join("pub.ext/main.js")).unwrap(), "// v1");

        let second = import_vscode_extensions_from(&source, &target).unwrap();
        assert!(second.is_empty());

        fs::write(
            source_ext.join("package.json"),
            json!({"publisher": "pub", "name": "ext", "version": "1.0.0"}).to_string(),
        )
        .unwrap();
        fs::write(source_ext.join("main.js"), "// v1 rebuilt").unwrap();
        let third = import_vscode_extensions_from(&source, &target).unwrap();
        assert_eq!(third, vec!["pub.ext".to_string()]);
        assert_eq!(fs::read_to_string(target.join("pub.ext/main.js")).unwrap(), "// v1 rebuilt");

        fs::write(
            source_ext.join("package.json"),
            json!({"publisher": "pub", "name": "ext", "version": "1.1.0"}).to_string(),
        )
        .unwrap();
        fs::write(source_ext.join("main.js"), "// v1.1").unwrap();
        let fourth = import_vscode_extensions_from(&source, &target).unwrap();
        assert_eq!(fourth, vec!["pub.ext".to_string()]);
        assert_eq!(fs::read_to_string(target.join("pub.ext/main.js")).unwrap(), "// v1.1");

        let leftovers: Vec<_> = fs::read_dir(&target)
            .unwrap()
            .flatten()
            .map(|entry| entry.file_name().to_string_lossy().to_string())
            .filter(|name| name.starts_with('.'))
            .collect();
        assert!(leftovers.is_empty());

        let _ = fs::remove_dir_all(&base);
    }
}
