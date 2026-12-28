use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Arc;
use tracing::info;

use tauri::{
    AppHandle, Manager, State, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window,
};

use crate::session::SessionManager;

/// Hide window instead of closing it - enables instant "reopening"
#[tauri::command]
pub fn minimize_to_tray(window: WebviewWindow) -> Result<(), String> {
    window.hide().map_err(|e| e.to_string())?;
    crate::webkit_memory::clear_webkit_caches(&window);
    info!("[WindowPersistence] Window hidden");
    Ok(())
}

/// Show hidden window - instant since process is already running
#[tauri::command]
pub fn restore_from_tray(app: AppHandle) -> Result<(), String> {
    if let Some(window) = app.get_webview_window("main") {
        window.show().map_err(|e| e.to_string())?;
        window.set_focus().map_err(|e| e.to_string())?;
        info!("[WindowPersistence] Window restored");
    }
    Ok(())
}

/// Check if window is visible
#[tauri::command]
pub fn is_window_visible(window: Window) -> Result<bool, String> {
    window.is_visible().map_err(|e| e.to_string())
}

/// Respond to a pending window message prompt
#[tauri::command]
pub async fn window_message_action(
    session: State<'_, Arc<SessionManager>>, request_id: String, action: Option<String>,
) -> Result<(), String> {
    session.resolve_window_message(&request_id, action).await
}

/// Resolve a pending quick pick request
#[tauri::command]
pub async fn window_quick_pick_select(
    session: State<'_, Arc<SessionManager>>, request_id: String,
    selection: Option<serde_json::Value>,
) -> Result<(), String> {
    session.resolve_quick_pick(&request_id, selection).await
}

/// Resolve a pending input box request
#[tauri::command]
pub async fn window_input_box_submit(
    session: State<'_, Arc<SessionManager>>, request_id: String, value: Option<String>,
) -> Result<(), String> {
    session.resolve_input_box(&request_id, value).await
}

#[tauri::command]
pub async fn window_quick_pick_value(
    session: State<'_, Arc<SessionManager>>, request_id: String, value: String,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "quickPickValueChanged",
            serde_json::json!({ "requestId": request_id, "value": value }),
        )
        .await
}

#[tauri::command]
pub async fn window_quick_pick_active(
    session: State<'_, Arc<SessionManager>>, request_id: String, indices: Vec<usize>,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "quickPickActiveChanged",
            serde_json::json!({ "requestId": request_id, "indices": indices }),
        )
        .await
}

#[tauri::command]
pub async fn window_quick_pick_selection(
    session: State<'_, Arc<SessionManager>>, request_id: String, indices: Vec<usize>,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "quickPickSelectionChanged",
            serde_json::json!({ "requestId": request_id, "indices": indices }),
        )
        .await
}

#[tauri::command]
pub async fn window_quick_pick_button(
    session: State<'_, Arc<SessionManager>>, request_id: String, button_index: usize,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "quickPickButtonTriggered",
            serde_json::json!({ "requestId": request_id, "buttonIndex": button_index }),
        )
        .await
}

#[tauri::command]
pub async fn window_input_box_change(
    session: State<'_, Arc<SessionManager>>, request_id: String, value: String,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "inputBoxValueChanged",
            serde_json::json!({ "requestId": request_id, "value": value }),
        )
        .await
}

#[tauri::command]
pub async fn window_input_box_button(
    session: State<'_, Arc<SessionManager>>, request_id: String, button_index: usize,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "inputBoxButtonTriggered",
            serde_json::json!({ "requestId": request_id, "buttonIndex": button_index }),
        )
        .await
}

#[tauri::command]
pub async fn window_progress_cancel(
    session: State<'_, Arc<SessionManager>>, progress_id: String,
) -> Result<(), String> {
    session
        .forward_extension_host_event(
            "progressCancelled",
            serde_json::json!({ "progressId": progress_id }),
        )
        .await
}

/// Resolve a pending execute command request
#[tauri::command]
pub async fn window_execute_command_result(
    session: State<'_, Arc<SessionManager>>, request_id: String,
    result: Option<serde_json::Value>,
) -> Result<(), String> {
    session.resolve_execute_command(&request_id, result).await
}

static WINDOW_COUNTER: AtomicU64 = AtomicU64::new(1);

#[tauri::command]
pub async fn create_new_window(app: AppHandle) -> Result<(), String> {
    let mut index = WINDOW_COUNTER.fetch_add(1, Ordering::SeqCst) + 1;
    let label = loop {
        let candidate = format!("window-{index}");
        if app.get_webview_window(&candidate).is_none() {
            break candidate;
        }
        index += 1;
    };
    let window = WebviewWindowBuilder::new(&app, &label, WebviewUrl::App("index.html".into()))
        .title("MRCode")
        .inner_size(1400.0, 900.0)
        .min_inner_size(800.0, 600.0)
        .decorations(false)
        .build()
        .map_err(|e| e.to_string())?;
    window.set_focus().map_err(|e| e.to_string())?;
    let app_for_config = app.clone();
    let label_for_config = window.label().to_string();
    let _ = window.run_on_main_thread(move || {
        if let Some(webview_window) = app_for_config.get_webview_window(&label_for_config) {
            crate::webkit_memory::configure_and_attach_window(&webview_window);
        }
    });
    info!("[Window] Created new window {}", label);
    Ok(())
}

#[tauri::command]
pub async fn open_external_url(url: String) -> Result<(), String> {
    let target = url.trim().to_string();
    if !target.starts_with("https://") && !target.starts_with("http://") {
        return Err("Only http(s) URLs can be opened".to_string());
    }
    tokio::task::spawn_blocking(move || crate::session::ipc::open_external_target(&target))
        .await
        .map_err(|e| format!("Task failed: {}", e))?
}
