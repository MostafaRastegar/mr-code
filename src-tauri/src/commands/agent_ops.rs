use crate::agent::{AgentDetection, AgentManager, AgentStatus};
use serde_json::Value;
use tauri::State;

#[tauri::command]
pub async fn agent_get_status(
    manager: State<'_, AgentManager>,
) -> Result<AgentStatus, String> {
    Ok(manager.status().await)
}

#[tauri::command]
pub async fn agent_detect(
    binary_path: Option<String>, manager: State<'_, AgentManager>,
) -> Result<AgentDetection, String> {
    Ok(manager.detect(binary_path).await)
}

#[tauri::command]
pub async fn agent_start_server(
    workspace: Option<String>, binary_path: Option<String>, manager: State<'_, AgentManager>,
) -> Result<AgentStatus, String> {
    manager.start_server(workspace, binary_path).await
}

#[tauri::command]
pub async fn agent_stop_server(
    manager: State<'_, AgentManager>,
) -> Result<AgentStatus, String> {
    manager.stop_server().await
}

#[tauri::command]
pub async fn agent_list_sessions(
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.list_sessions().await
}

#[tauri::command]
pub async fn agent_create_session(
    title: Option<String>, agent: Option<String>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.create_session(title, agent).await
}

#[tauri::command]
pub async fn agent_get_messages(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_messages(&session_id).await
}

#[tauri::command]
pub async fn agent_send_prompt(
    session_id: String, text: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.send_prompt(&session_id, &text).await
}

#[tauri::command]
pub async fn agent_abort_session(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.abort_session(&session_id).await
}

#[tauri::command]
pub async fn agent_set_mode(
    session_id: String, agent: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.set_session_agent(&session_id, &agent).await
}

#[tauri::command]
pub async fn agent_list_permissions(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.list_permissions(&session_id).await
}

#[tauri::command]
pub async fn agent_respond_permission(
    session_id: String, request_id: String, decision: String, message: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .respond_permission(&session_id, &request_id, &decision, message)
        .await
}
