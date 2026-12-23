use mrcode_agent::{AgentDetection, AgentManager, AgentStatus};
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
    directory: Option<String>, parent_id: Option<String>, archived: Option<bool>,
    search: Option<String>, limit: Option<u32>, order: Option<String>, cursor: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .list_sessions(directory, parent_id, archived, search, limit, order, cursor)
        .await
}

#[tauri::command]
pub async fn agent_create_session(
    title: Option<String>, agent: Option<String>, model: Option<Value>,
    parent_id: Option<String>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .create_session(title, agent, model, parent_id)
        .await
}

#[tauri::command]
pub async fn agent_get_session(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_session(&session_id).await
}

#[tauri::command]
pub async fn agent_update_session(
    session_id: String, title: Option<String>, archived: Option<bool>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.update_session(&session_id, title, archived).await
}

#[tauri::command]
pub async fn agent_delete_session(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.delete_session(&session_id).await
}

#[tauri::command]
pub async fn agent_fork_session(
    session_id: String, before: Option<String>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.fork_session(&session_id, before).await
}

#[tauri::command]
pub async fn agent_compact_session(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.compact_session(&session_id).await
}

#[tauri::command]
pub async fn agent_revert_stage(
    session_id: String, message_id: String, files: Option<bool>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.revert_stage(&session_id, message_id, files).await
}

#[tauri::command]
pub async fn agent_revert_commit(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.revert_commit(&session_id).await
}

#[tauri::command]
pub async fn agent_revert_clear(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.revert_clear(&session_id).await
}

#[tauri::command]
pub async fn agent_get_messages(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_messages(&session_id).await
}

#[tauri::command]
pub async fn agent_send_prompt(
    session_id: String, text: String, extra: Option<Value>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.send_prompt(&session_id, &text, extra).await
}

#[tauri::command]
pub async fn agent_run_command(
    session_id: String, name: String, text: String, extra: Option<Value>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.run_command(&session_id, &name, &text, extra).await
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
pub async fn agent_set_model(
    session_id: String, model: Value, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.set_session_model(&session_id, model).await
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

#[tauri::command]
pub async fn agent_list_saved_permissions(
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.list_saved_permissions().await
}

#[tauri::command]
pub async fn agent_update_saved_permission(
    permission_id: String, action: Option<String>, resource: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .update_saved_permission(&permission_id, action, resource)
        .await
}

#[tauri::command]
pub async fn agent_delete_saved_permission(
    permission_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.delete_saved_permission(&permission_id).await
}

#[tauri::command]
pub async fn agent_list_agents(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_agents().await
}

#[tauri::command]
pub async fn agent_list_commands(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_commands().await
}

#[tauri::command]
pub async fn agent_list_models(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_models().await
}

#[tauri::command]
pub async fn agent_get_default_model(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.get_default_model().await
}

#[tauri::command]
pub async fn agent_list_providers(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_providers().await
}

#[tauri::command]
pub async fn agent_list_skills(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_skills().await
}

#[tauri::command]
pub async fn agent_list_mcp(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_mcp().await
}

#[tauri::command]
pub async fn agent_list_mcp_resources(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_mcp_resources().await
}

#[tauri::command]
pub async fn agent_list_plugins(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_plugins().await
}

#[tauri::command]
pub async fn agent_check_plugin_updates(
    target: Option<String>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.check_plugin_updates(target).await
}

#[tauri::command]
pub async fn agent_update_plugins(
    targets: Vec<String>, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.update_plugins(targets).await
}

#[tauri::command]
pub async fn agent_get_config(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.get_config().await
}

#[tauri::command]
pub async fn agent_reload_config(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.reload_config().await
}

#[tauri::command]
pub async fn agent_get_config_source(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.get_config_source().await
}

#[tauri::command]
pub async fn agent_save_config_source(
    content: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.save_config_source(content).await
}

#[tauri::command]
pub async fn agent_list_integrations(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_integrations().await
}

#[tauri::command]
pub async fn agent_get_integration(
    integration_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_integration(&integration_id).await
}

#[tauri::command]
pub async fn agent_connect_integration_oauth(
    integration_id: String, method_id: String, answer: Option<Value>, label: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .connect_integration_oauth(&integration_id, method_id, answer, label)
        .await
}

#[tauri::command]
pub async fn agent_get_integration_oauth_attempt(
    integration_id: String, attempt_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .get_integration_oauth_attempt(&integration_id, &attempt_id)
        .await
}

#[tauri::command]
pub async fn agent_complete_integration_oauth(
    integration_id: String, attempt_id: String, code: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .complete_integration_oauth(&integration_id, &attempt_id, code)
        .await
}

#[tauri::command]
pub async fn agent_cancel_integration_oauth(
    integration_id: String, attempt_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .cancel_integration_oauth(&integration_id, &attempt_id)
        .await
}

#[tauri::command]
pub async fn agent_connect_integration_key(
    integration_id: String, key: String, answer: Option<Value>, label: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .connect_integration_key(&integration_id, key, answer, label)
        .await
}

#[tauri::command]
pub async fn agent_connect_integration_command(
    integration_id: String, method_id: String, label: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .connect_integration_command(&integration_id, method_id, label)
        .await
}

#[tauri::command]
pub async fn agent_get_integration_command_attempt(
    integration_id: String, attempt_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .get_integration_command_attempt(&integration_id, &attempt_id)
        .await
}

#[tauri::command]
pub async fn agent_cancel_integration_command(
    integration_id: String, attempt_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .cancel_integration_command(&integration_id, &attempt_id)
        .await
}

#[tauri::command]
pub async fn agent_connect_integration_external(
    integration_id: String, method_id: String, answer: Option<Value>, label: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager
        .connect_integration_external(&integration_id, method_id, answer, label)
        .await
}

#[tauri::command]
pub async fn agent_list_credentials(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_credentials().await
}

#[tauri::command]
pub async fn agent_create_credential(
    input: Value, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.create_credential(input).await
}

#[tauri::command]
pub async fn agent_update_credential(
    credential_id: String, label: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.update_credential(&credential_id, label).await
}

#[tauri::command]
pub async fn agent_delete_credential(
    credential_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.delete_credential(&credential_id).await
}

#[tauri::command]
pub async fn agent_activate_credential(
    credential_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.activate_credential(&credential_id).await
}

#[tauri::command]
pub async fn agent_run_session_shell(
    session_id: String, command: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.run_session_shell(&session_id, &command).await
}

#[tauri::command]
pub async fn agent_list_shells(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_shells().await
}

#[tauri::command]
pub async fn agent_run_shell(
    command: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.run_shell(&command).await
}

#[tauri::command]
pub async fn agent_get_shell(
    shell_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_shell(&shell_id).await
}

#[tauri::command]
pub async fn agent_delete_shell(
    shell_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.delete_shell(&shell_id).await
}

#[tauri::command]
pub async fn agent_get_shell_output(
    shell_id: String, cursor: Option<u64>, limit: Option<u32>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_shell_output(&shell_id, cursor, limit).await
}

#[tauri::command]
pub async fn agent_list_inbox(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.list_inbox(&session_id).await
}

#[tauri::command]
pub async fn agent_update_inbox(
    session_id: String, inbox_id: String, delivery: Value, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.update_inbox(&session_id, &inbox_id, delivery).await
}

#[tauri::command]
pub async fn agent_cancel_inbox(
    session_id: String, inbox_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.cancel_inbox(&session_id, &inbox_id).await
}

#[tauri::command]
pub async fn agent_list_forms(manager: State<'_, AgentManager>) -> Result<Value, String> {
    manager.list_forms().await
}

#[tauri::command]
pub async fn agent_list_session_forms(
    session_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.list_session_forms(&session_id).await
}

#[tauri::command]
pub async fn agent_get_session_form(
    session_id: String, form_id: String, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.get_session_form(&session_id, &form_id).await
}

#[tauri::command]
pub async fn agent_reply_form(
    session_id: String, form_id: String, answer: Value, manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.reply_form(&session_id, &form_id, answer).await
}

#[tauri::command]
pub async fn agent_cancel_form(
    session_id: String, form_id: String, message: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.cancel_form(&session_id, &form_id, message).await
}

#[tauri::command]
pub async fn agent_search_files(
    query: String, directory: Option<String>, file_type: Option<String>,
    manager: State<'_, AgentManager>,
) -> Result<Value, String> {
    manager.find_files(&query, directory, file_type).await
}
