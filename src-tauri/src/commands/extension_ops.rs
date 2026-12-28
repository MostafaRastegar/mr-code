use crate::marketplace;
use crate::session::{
    ExtensionContribution, ExtensionSnippet, InstalledExtension, SessionManager,
    VscodeExtensionCandidate,
};
use mrcode_core::AppDirectories;
use mrcode_extension_host::ExtensionHostError;
use serde_json::Value;
use std::path::PathBuf;
use std::sync::Arc;
use tauri::State;
use tracing::info;

#[tauri::command]
pub async fn start_extension_host(
    session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    info!("start_extension_host called");
    session.ensure_extension_host_started().await
}

#[tauri::command]
pub fn get_extensions_dir(app_dirs: State<'_, AppDirectories>) -> Result<String, String> {
    app_dirs
        .extensions_dir
        .to_str()
        .ok_or_else(|| {
            ExtensionHostError::ExtensionNotFound(
                "Failed to convert extensions directory path to UTF-8 string".to_string(),
            )
            .to_string()
        })
        .map(String::from)
}

#[tauri::command]
pub async fn install_extension(
    vsix_path: String, session: State<'_, Arc<SessionManager>>,
) -> Result<InstalledExtension, String> {
    session.install_vsix_package(vsix_path).await
}

#[tauri::command]
pub async fn uninstall_extension(
    session: State<'_, Arc<SessionManager>>, extension_id: String,
) -> Result<(), String> {
    session.delete_extension(&extension_id).await
}

#[tauri::command]
pub async fn list_extensions(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<InstalledExtension>, String> {
    session.list_extensions_detailed().await
}

#[tauri::command]
pub async fn get_extension_contributions(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<ExtensionContribution>, String> {
    session.get_extension_contributions_detailed().await
}

#[tauri::command]
pub async fn list_vscode_extensions(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<VscodeExtensionCandidate>, String> {
    session.list_vscode_extensions().await
}

#[tauri::command]
pub async fn import_vscode_extensions(
    session: State<'_, Arc<SessionManager>>, extension_ids: Option<Vec<String>>,
) -> Result<Vec<String>, String> {
    session.import_vscode_extensions(extension_ids).await
}

fn vscode_settings_candidates() -> Vec<PathBuf> {
    let mut candidates = Vec::new();
    if let Ok(path) = std::env::var("VSCODE_USER_SETTINGS") {
        candidates.push(PathBuf::from(path));
    }

    #[cfg(target_os = "linux")]
    {
        if let Ok(config) = std::env::var("XDG_CONFIG_HOME") {
            for app in ["Code", "Code - OSS", "VSCodium"] {
                candidates.push(
                    PathBuf::from(&config).join(app).join("User").join("settings.json"),
                );
            }
        }
        if let Ok(home) = std::env::var("HOME") {
            for app in ["Code", "Code - OSS", "VSCodium"] {
                candidates.push(
                    PathBuf::from(&home)
                        .join(".config")
                        .join(app)
                        .join("User")
                        .join("settings.json"),
                );
            }
        }
    }

    #[cfg(target_os = "macos")]
    {
        if let Ok(home) = std::env::var("HOME") {
            for app in ["Code", "Code - OSS", "VSCodium"] {
                candidates.push(
                    PathBuf::from(&home)
                        .join("Library")
                        .join("Application Support")
                        .join(app)
                        .join("User")
                        .join("settings.json"),
                );
            }
        }
    }

    #[cfg(target_os = "windows")]
    {
        if let Ok(appdata) = std::env::var("APPDATA") {
            for app in ["Code", "Code - OSS", "VSCodium"] {
                candidates.push(PathBuf::from(&appdata).join(app).join("User").join("settings.json"));
            }
        }
    }

    candidates
}

#[tauri::command]
pub async fn import_vscode_settings() -> Result<Value, String> {
    tokio::task::spawn_blocking(|| {
        let path = vscode_settings_candidates()
            .into_iter()
            .find(|candidate| candidate.is_file())
            .ok_or_else(|| "VS Code settings.json not found".to_string())?;
        let content = std::fs::read_to_string(&path)
            .map_err(|e| format!("Failed to read VS Code settings {:?}: {}", path, e))?;
        crate::session::parse_jsonc(&content)
            .map_err(|e| format!("Failed to parse VS Code settings {:?}: {}", path, e))
    })
    .await
    .map_err(|e| format!("Task failed: {}", e))?
}

#[tauri::command]
pub async fn sync_vscode_settings(
    session: State<'_, Arc<SessionManager>>, settings: Value,
) -> Result<(), String> {
    session.sync_configuration(settings).await
}

#[tauri::command]
pub async fn get_session_configuration(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Value, String> {
    Ok(session.get_user_configuration().await)
}

#[tauri::command]
pub async fn set_core_configuration_defaults(
    session: State<'_, Arc<SessionManager>>, settings: Value,
) -> Result<(), String> {
    session.set_core_configuration_defaults(settings).await
}

#[tauri::command]
pub async fn trigger_extension_activation(
    session: State<'_, Arc<SessionManager>>, event: String, value: Option<String>,
) -> Result<(), String> {
    session.trigger_extension_activation(&event, value.as_deref()).await
}

#[tauri::command]
pub async fn get_extension_snippets(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<ExtensionSnippet>, String> {
    session.get_extension_snippets().await
}

#[tauri::command]
pub async fn search_marketplace(
    query: String, page: Option<i32>, page_size: Option<i32>,
) -> Result<Vec<marketplace::MarketplaceExtension>, String> {
    marketplace::search_marketplace(query, page.unwrap_or(1), page_size.unwrap_or(50)).await
}

#[tauri::command]
pub async fn get_marketplace_extension(
    publisher: String, name: String,
) -> Result<marketplace::MarketplaceExtension, String> {
    marketplace::get_extension_details(publisher, name).await
}

#[tauri::command]
pub async fn install_from_marketplace(
    session: State<'_, Arc<SessionManager>>, publisher: String, name: String,
    version: String,
) -> Result<InstalledExtension, String> {
    session.install_marketplace_extension(publisher, name, version).await
}

#[tauri::command]
pub async fn list_repo_marketplace(
    app_dirs: State<'_, AppDirectories>,
    session: State<'_, Arc<SessionManager>>,
    force_refresh: Option<bool>,
) -> Result<marketplace::repo::RepoMarketplaceCatalog, String> {
    let mut catalog = marketplace::repo::list_repo_extensions(
        &app_dirs.storage_dir,
        force_refresh.unwrap_or(true),
    )
    .await?;
    let installed = session.list_extensions_detailed().await.unwrap_or_default();
    let installed_versions: Vec<(String, String)> = installed
        .into_iter()
        .map(|extension| (extension.id, extension.version))
        .collect();
    marketplace::repo::apply_installed_versions(&mut catalog, &installed_versions);
    Ok(catalog)
}

#[tauri::command]
pub async fn install_repo_marketplace(
    app_dirs: State<'_, AppDirectories>,
    session: State<'_, Arc<SessionManager>>,
    publisher: String,
    name: String,
    version: String,
) -> Result<InstalledExtension, String> {
    let vsix_path = marketplace::repo::download_repo_extension(
        &app_dirs.storage_dir,
        &publisher,
        &name,
        &version,
    )
    .await?;
    let vsix_string = vsix_path.to_string_lossy().to_string();
    let installed = session.install_vsix_package(vsix_string).await;
    if let Err(err) = tokio::fs::remove_file(&vsix_path).await {
        if err.kind() != std::io::ErrorKind::NotFound {
            tracing::warn!("[MarketplaceRepo] Failed to delete temporary VSIX {:?}: {}", vsix_path, err);
        }
    }
    installed
}

#[tauri::command]
pub async fn extension_tree_get_children(
    session: State<'_, Arc<SessionManager>>, view_id: String, element: Option<Value>,
) -> Result<Vec<Value>, String> {
    session.get_extension_tree_children(view_id, element).await
}

#[tauri::command]
pub async fn extension_tree_get_item(
    session: State<'_, Arc<SessionManager>>, view_id: String, element: Value,
) -> Result<Value, String> {
    session.get_extension_tree_item(view_id, element).await
}

#[tauri::command]
pub async fn extension_execute_command(
    session: State<'_, Arc<SessionManager>>, command: String, args: Vec<Value>,
) -> Result<Value, String> {
    session.execute_extension_command(command, args).await
}

#[tauri::command]
pub async fn extension_tree_notify_event(
    session: State<'_, Arc<SessionManager>>, view_id: String, event: String,
    element: Option<Value>, selection: Option<Vec<Value>>, visible: Option<bool>,
) -> Result<(), String> {
    session.notify_extension_tree_event(view_id, event, element, selection, visible).await
}

#[tauri::command]
pub async fn extension_webview_view_resolve(
    session: State<'_, Arc<SessionManager>>, view_id: String,
) -> Result<(), String> {
    session.resolve_extension_webview_view(view_id).await
}

#[tauri::command]
pub async fn extension_webview_view_state(
    session: State<'_, Arc<SessionManager>>, view_id: String,
) -> Result<Option<Value>, String> {
    session.webview_view_state(&view_id).await
}

#[tauri::command]
pub async fn extension_webview_view_post_message(
    session: State<'_, Arc<SessionManager>>, view_id: String, message: Value,
) -> Result<(), String> {
    session.webview_view_post_message(view_id, message).await
}

#[tauri::command]
pub async fn extension_webview_view_set_visible(
    session: State<'_, Arc<SessionManager>>, view_id: String, visible: bool,
) -> Result<(), String> {
    session.webview_view_set_visible(view_id, visible).await
}

#[tauri::command]
pub async fn extension_webview_view_dispose(
    session: State<'_, Arc<SessionManager>>, view_id: String,
) -> Result<(), String> {
    session.webview_view_dispose(view_id).await
}

#[tauri::command]
pub async fn extension_webview_panel_state(
    session: State<'_, Arc<SessionManager>>, panel_id: String,
) -> Result<Option<Value>, String> {
    session.webview_panel_state(&panel_id).await
}

#[tauri::command]
pub async fn extension_webview_panel_post_message(
    session: State<'_, Arc<SessionManager>>, panel_id: String, message: Value,
) -> Result<(), String> {
    session.webview_panel_post_message(panel_id, message).await
}

#[tauri::command]
pub async fn extension_webview_panel_dispose(
    session: State<'_, Arc<SessionManager>>, panel_id: String,
) -> Result<(), String> {
    session.webview_panel_dispose(panel_id).await
}
