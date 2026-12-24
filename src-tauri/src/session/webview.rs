use super::{SessionEvent, SessionManager};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use tracing::{debug, warn};

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WebviewViewState {
    pub view_id: String,
    pub owner: Option<String>,
    pub html: String,
    pub options: Value,
    pub visible: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
#[serde(rename_all = "camelCase")]
pub struct WebviewPanelState {
    pub panel_id: String,
    pub view_type: String,
    pub title: String,
    pub owner: Option<String>,
    pub html: String,
    pub options: Value,
    pub visible: bool,
    pub active: bool,
    pub view_column: Option<i64>,
}

fn state_value<T: Serialize>(value: &T) -> Value {
    serde_json::to_value(value).unwrap_or(Value::Null)
}

fn payload_str(payload: &Value, key: &str) -> Option<String> {
    payload
        .get(key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
}

impl SessionManager {
    pub async fn resolve_extension_webview_view(&self, view_id: String) -> Result<(), String> {
        self.trigger_extension_activation("onView", Some(&view_id)).await?;
        let response = self
            .request_extension_host("webviewView:resolve", json!({ "viewId": view_id }))
            .await?;

        let success = response
            .get("success")
            .and_then(Value::as_bool)
            .unwrap_or(false);
        if !success {
            let error = response
                .get("error")
                .and_then(Value::as_str)
                .unwrap_or("Webview view provider is not registered");
            return Err(error.to_string());
        }
        Ok(())
    }

    pub async fn webview_view_state(&self, view_id: &str) -> Result<Option<Value>, String> {
        let views = self.webview_views.read().await;
        Ok(views.get(view_id).map(state_value))
    }

    pub async fn webview_view_post_message(
        &self, view_id: String, message: Value,
    ) -> Result<(), String> {
        self.request_extension_host(
            "webviewView:message",
            json!({ "viewId": view_id, "message": message }),
        )
        .await
        .map(|_| ())
    }

    pub async fn webview_view_set_visible(
        &self, view_id: String, visible: bool,
    ) -> Result<(), String> {
        {
            let mut views = self.webview_views.write().await;
            if let Some(state) = views.get_mut(&view_id) {
                state.visible = visible;
            }
        }
        self.request_extension_host(
            "webviewView:visibility",
            json!({ "viewId": view_id, "visible": visible }),
        )
        .await
        .map(|_| ())
    }

    pub async fn webview_view_dispose(&self, view_id: String) -> Result<(), String> {
        {
            let mut views = self.webview_views.write().await;
            views.remove(&view_id);
        }
        self.emit_event(SessionEvent::WebviewViewDisposed { view_id: view_id.clone() });
        self.request_extension_host("webviewView:dispose", json!({ "viewId": view_id }))
            .await
            .map(|_| ())
    }

    pub async fn webview_panel_state(&self, panel_id: &str) -> Result<Option<Value>, String> {
        let panels = self.webview_panels.read().await;
        Ok(panels.get(panel_id).map(state_value))
    }

    pub async fn webview_panel_post_message(
        &self, panel_id: String, message: Value,
    ) -> Result<(), String> {
        self.request_extension_host(
            "webviewPanel:message",
            json!({ "panelId": panel_id, "message": message }),
        )
        .await
        .map(|_| ())
    }

    pub async fn webview_panel_dispose(&self, panel_id: String) -> Result<(), String> {
        {
            let mut panels = self.webview_panels.write().await;
            panels.remove(&panel_id);
        }
        self.emit_event(SessionEvent::WebviewPanelDisposed { panel_id: panel_id.clone() });
        self.request_extension_host("webviewPanel:dispose", json!({ "panelId": panel_id }))
            .await
            .map(|_| ())
    }

    pub async fn handle_webview_incoming(
        &self, msg_type: &str, payload: Value,
    ) -> Option<Result<Value, String>> {
        match msg_type {
            "webviewView:updateHtml" => Some(self.handle_webview_view_update_html(payload).await),
            "webviewView:updateOptions" => {
                Some(self.handle_webview_view_update_options(payload).await)
            }
            "webviewView:postMessage" => Some(self.handle_webview_view_outgoing_message(payload).await),
            "webviewView:dispose" => Some(self.handle_webview_view_dispose(payload).await),
            "webviewPanel:create" => Some(self.handle_webview_panel_create(payload).await),
            "webviewPanel:updateHtml" => Some(self.handle_webview_panel_update_html(payload).await),
            "webviewPanel:updateOptions" => {
                Some(self.handle_webview_panel_update_options(payload).await)
            }
            "webviewPanel:postMessage" => {
                Some(self.handle_webview_panel_outgoing_message(payload).await)
            }
            "webviewPanel:updateTitle" => Some(self.handle_webview_panel_update_title(payload).await),
            "webviewPanel:reveal" => Some(self.handle_webview_panel_reveal(payload).await),
            "webviewPanel:dispose" => Some(self.handle_webview_panel_dispose(payload).await),
            _ => None,
        }
    }

    async fn handle_webview_view_update_html(&self, payload: Value) -> Result<Value, String> {
        let view_id = payload_str(&payload, "viewId")
            .ok_or_else(|| "Missing webview view id".to_string())?;
        let html = payload
            .get("html")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();
        let owner = payload_str(&payload, "owner");

        let state = {
            let mut views = self.webview_views.write().await;
            let state = views.entry(view_id.clone()).or_insert_with(|| WebviewViewState {
                view_id: view_id.clone(),
                owner: owner.clone(),
                visible: true,
                ..WebviewViewState::default()
            });
            if owner.is_some() {
                state.owner = owner;
            }
            state.html = html;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewViewUpdated {
            view_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_view_update_options(&self, payload: Value) -> Result<Value, String> {
        let view_id = payload_str(&payload, "viewId")
            .ok_or_else(|| "Missing webview view id".to_string())?;
        let options = payload.get("options").cloned().unwrap_or(Value::Null);
        let owner = payload_str(&payload, "owner");

        let state = {
            let mut views = self.webview_views.write().await;
            let state = views.entry(view_id.clone()).or_insert_with(|| WebviewViewState {
                view_id: view_id.clone(),
                owner: owner.clone(),
                visible: true,
                ..WebviewViewState::default()
            });
            if owner.is_some() {
                state.owner = owner;
            }
            state.options = options;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewViewUpdated {
            view_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_view_outgoing_message(&self, payload: Value) -> Result<Value, String> {
        let view_id = payload_str(&payload, "viewId")
            .ok_or_else(|| "Missing webview view id".to_string())?;
        let message = payload.get("message").cloned().unwrap_or(Value::Null);
        self.emit_event(SessionEvent::WebviewViewMessage { view_id, message });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_view_dispose(&self, payload: Value) -> Result<Value, String> {
        if let Some(view_id) = payload_str(&payload, "viewId") {
            let removed = {
                let mut views = self.webview_views.write().await;
                views.remove(&view_id).is_some()
            };
            if removed {
                self.emit_event(SessionEvent::WebviewViewDisposed { view_id });
            }
        }
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_create(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;
        let view_type = payload_str(&payload, "viewType").unwrap_or_default();
        let title = payload_str(&payload, "title").unwrap_or_default();
        let owner = payload_str(&payload, "owner");
        let view_column = payload.get("viewColumn").and_then(Value::as_i64);
        let options = payload.get("options").cloned().unwrap_or(Value::Null);

        let state = WebviewPanelState {
            panel_id: panel_id.clone(),
            view_type,
            title,
            owner,
            html: String::new(),
            options,
            visible: true,
            active: true,
            view_column,
        };

        {
            let mut panels = self.webview_panels.write().await;
            panels.insert(panel_id.clone(), state.clone());
        }

        debug!("[SessionManager] Webview panel created: {}", panel_id);
        self.emit_event(SessionEvent::WebviewPanelCreated {
            panel_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_update_html(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;
        let html = payload
            .get("html")
            .and_then(Value::as_str)
            .unwrap_or_default()
            .to_string();

        let state = {
            let mut panels = self.webview_panels.write().await;
            let Some(state) = panels.get_mut(&panel_id) else {
                warn!("[SessionManager] Update for unknown webview panel: {}", panel_id);
                return Ok(json!({ "success": false }));
            };
            state.html = html;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewPanelUpdated {
            panel_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_update_options(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;
        let options = payload.get("options").cloned().unwrap_or(Value::Null);

        let state = {
            let mut panels = self.webview_panels.write().await;
            let Some(state) = panels.get_mut(&panel_id) else {
                return Ok(json!({ "success": false }));
            };
            state.options = options;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewPanelUpdated {
            panel_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_outgoing_message(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;
        let message = payload.get("message").cloned().unwrap_or(Value::Null);
        self.emit_event(SessionEvent::WebviewPanelMessage { panel_id, message });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_update_title(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;
        let title = payload_str(&payload, "title").unwrap_or_default();

        let state = {
            let mut panels = self.webview_panels.write().await;
            let Some(state) = panels.get_mut(&panel_id) else {
                return Ok(json!({ "success": false }));
            };
            state.title = title;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewPanelUpdated {
            panel_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_reveal(&self, payload: Value) -> Result<Value, String> {
        let panel_id = payload_str(&payload, "panelId")
            .ok_or_else(|| "Missing webview panel id".to_string())?;

        let state = {
            let mut panels = self.webview_panels.write().await;
            let Some(state) = panels.get_mut(&panel_id) else {
                return Ok(json!({ "success": false }));
            };
            state.visible = true;
            state.active = true;
            state.clone()
        };

        self.emit_event(SessionEvent::WebviewPanelUpdated {
            panel_id,
            state: state_value(&state),
        });
        Ok(json!({ "success": true }))
    }

    async fn handle_webview_panel_dispose(&self, payload: Value) -> Result<Value, String> {
        if let Some(panel_id) = payload_str(&payload, "panelId") {
            let removed = {
                let mut panels = self.webview_panels.write().await;
                panels.remove(&panel_id).is_some()
            };
            if removed {
                self.emit_event(SessionEvent::WebviewPanelDisposed { panel_id });
            }
        }
        Ok(json!({ "success": true }))
    }
}

fn content_type_for_path(path: &std::path::Path) -> &'static str {
    match path
        .extension()
        .and_then(|ext| ext.to_str())
        .map(|ext| ext.to_ascii_lowercase())
        .as_deref()
    {
        Some("html") | Some("htm") => "text/html; charset=utf-8",
        Some("js") | Some("mjs") | Some("cjs") => "text/javascript; charset=utf-8",
        Some("css") => "text/css; charset=utf-8",
        Some("json") | Some("map") => "application/json; charset=utf-8",
        Some("svg") => "image/svg+xml",
        Some("png") => "image/png",
        Some("jpg") | Some("jpeg") => "image/jpeg",
        Some("gif") => "image/gif",
        Some("webp") => "image/webp",
        Some("ico") => "image/x-icon",
        Some("woff") => "font/woff",
        Some("woff2") => "font/woff2",
        Some("ttf") => "font/ttf",
        Some("otf") => "font/otf",
        Some("wasm") => "application/wasm",
        Some("txt") | Some("md") => "text/plain; charset=utf-8",
        _ => "application/octet-stream",
    }
}

fn protocol_error(status: tauri::http::StatusCode, message: &str) -> tauri::http::Response<Vec<u8>> {
    tauri::http::Response::builder()
        .status(status)
        .header(tauri::http::header::CONTENT_TYPE, "text/plain; charset=utf-8")
        .body(message.as_bytes().to_vec())
        .unwrap_or_else(|_| tauri::http::Response::new(Vec::new()))
}

pub(crate) fn handle_extension_resource_protocol(
    request: tauri::http::Request<Vec<u8>>,
) -> tauri::http::Response<Vec<u8>> {
    use base64::Engine;
    use tauri::http::{header, Response, StatusCode};

    let path = request.uri().path().trim_start_matches('/');
    let Some(encoded) = path.strip_prefix("file/") else {
        return protocol_error(StatusCode::NOT_FOUND, "Not found");
    };

    let decoded = match base64::engine::general_purpose::URL_SAFE_NO_PAD.decode(encoded) {
        Ok(bytes) => bytes,
        Err(_) => return protocol_error(StatusCode::BAD_REQUEST, "Invalid resource path"),
    };
    let target_path = match String::from_utf8(decoded) {
        Ok(path) => std::path::PathBuf::from(path),
        Err(_) => return protocol_error(StatusCode::BAD_REQUEST, "Invalid resource path"),
    };

    let app_dirs = match mrcode_core::AppDirectories::resolve() {
        Ok(dirs) => dirs,
        Err(error) => return protocol_error(StatusCode::INTERNAL_SERVER_ERROR, &error),
    };
    let root = match std::fs::canonicalize(&app_dirs.extensions_dir) {
        Ok(path) => path,
        Err(_) => return protocol_error(StatusCode::NOT_FOUND, "Extensions directory not found"),
    };
    let canonical = match std::fs::canonicalize(&target_path) {
        Ok(path) => path,
        Err(_) => return protocol_error(StatusCode::NOT_FOUND, "Resource not found"),
    };

    if !canonical.starts_with(&root) {
        return protocol_error(StatusCode::FORBIDDEN, "Resource outside extensions directory");
    }
    if !canonical.is_file() {
        return protocol_error(StatusCode::NOT_FOUND, "Resource not found");
    }

    let bytes = match std::fs::read(&canonical) {
        Ok(bytes) => bytes,
        Err(error) => {
            return protocol_error(StatusCode::INTERNAL_SERVER_ERROR, &error.to_string())
        }
    };

    Response::builder()
        .status(StatusCode::OK)
        .header(header::CONTENT_TYPE, content_type_for_path(&canonical))
        .header(header::CACHE_CONTROL, "no-cache")
        .header(header::ACCESS_CONTROL_ALLOW_ORIGIN, "*")
        .body(bytes)
        .unwrap_or_else(|_| protocol_error(StatusCode::INTERNAL_SERVER_ERROR, "Response error"))
}
