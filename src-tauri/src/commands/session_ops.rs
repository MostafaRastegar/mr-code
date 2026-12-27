use crate::session::{ExtensionInfo, SessionManager, SessionState};
use std::sync::Arc;
use tauri::State;

/// Initialize the session
#[tauri::command]
pub async fn initialize_session(
    session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.initialize().await
}

/// Get current session state
#[tauri::command]
pub async fn get_session_state(
    session: State<'_, Arc<SessionManager>>,
) -> Result<SessionState, String> {
    Ok(session.get_state().await)
}

/// Get current session lifecycle
#[tauri::command]
pub async fn get_session_lifecycle(
    session: State<'_, Arc<SessionManager>>,
) -> Result<String, String> {
    let lifecycle = session.lifecycle().await;
    Ok(format!("{:?}", lifecycle))
}

/// Get list of installed extensions
#[tauri::command]
pub async fn get_installed_extensions(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<ExtensionInfo>, String> {
    Ok(session.get_installed_extensions().await)
}

/// Get list of active extensions
#[tauri::command]
pub async fn get_active_extensions(
    session: State<'_, Arc<SessionManager>>,
) -> Result<Vec<ExtensionInfo>, String> {
    Ok(session.get_active_extensions().await)
}

/// Load/activate an extension
#[tauri::command]
pub async fn session_load_extension(
    extension_id: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.load_extension(&extension_id).await
}

/// Unload/deactivate an extension
#[tauri::command]
pub async fn session_unload_extension(
    extension_id: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.unload_extension(&extension_id).await
}

/// Delete an extension
#[tauri::command]
pub async fn session_delete_extension(
    extension_id: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.delete_extension(&extension_id).await
}

/// Add a workspace folder
#[tauri::command]
pub async fn add_workspace_folder(
    path: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.add_workspace_folder(std::path::PathBuf::from(path)).await
}

/// Remove a workspace folder
#[tauri::command]
pub async fn remove_workspace_folder(
    path: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.remove_workspace_folder(&std::path::PathBuf::from(path)).await
}

/// Remove a project from the recent projects list
#[tauri::command]
pub async fn remove_recent_project(
    path: String, session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.remove_recent_project(std::path::Path::new(&path)).await
}

/// Notify selection change from editor
#[tauri::command]
pub async fn editor_selection_changed(
    session: State<'_, Arc<SessionManager>>, uri: String, selection: serde_json::Value,
    selections: serde_json::Value,
) -> Result<(), String> {
    session.notify_editor_selection(&uri, selection, selections).await
}

/// Notify visible ranges change from editor
#[tauri::command]
pub async fn editor_visible_ranges_changed(
    session: State<'_, Arc<SessionManager>>, uri: String, ranges: serde_json::Value,
) -> Result<(), String> {
    session.notify_editor_visible_ranges(&uri, ranges).await
}

/// Notify workspace diagnostics change from editor
#[tauri::command]
pub async fn editor_diagnostics_changed(
    session: State<'_, Arc<SessionManager>>, uri: String, diagnostics: serde_json::Value,
) -> Result<(), String> {
    session.notify_editor_diagnostics(&uri, diagnostics).await
}

#[tauri::command]
pub async fn editor_document_opened(
    session: State<'_, Arc<SessionManager>>, path: String, content: String, language_id: String,
    version: u64, is_dirty: bool,
) -> Result<(), String> {
    session.notify_editor_document_opened(&path, &content, &language_id, version, is_dirty).await
}

#[tauri::command]
pub async fn editor_document_changed(
    session: State<'_, Arc<SessionManager>>, path: String, content: String, language_id: String,
    version: u64, is_dirty: bool,
) -> Result<(), String> {
    session.notify_editor_document_changed(&path, &content, &language_id, version, is_dirty).await
}

#[tauri::command]
pub async fn editor_document_saved(
    session: State<'_, Arc<SessionManager>>, path: String, content: String, language_id: String,
    version: u64,
) -> Result<(), String> {
    session.notify_editor_document_saved(&path, &content, &language_id, version).await
}

#[tauri::command]
pub async fn editor_document_closed(
    session: State<'_, Arc<SessionManager>>, path: String,
) -> Result<(), String> {
    session.notify_editor_document_closed(&path).await
}

#[tauri::command]
pub async fn editor_active_editor_changed(
    session: State<'_, Arc<SessionManager>>, path: Option<String>,
) -> Result<(), String> {
    session.notify_editor_active_changed(path.as_deref()).await
}

#[tauri::command]
pub async fn reconnect_extension_host(
    session: State<'_, Arc<SessionManager>>,
) -> Result<(), String> {
    session.reconnect_extension_host().await
}
