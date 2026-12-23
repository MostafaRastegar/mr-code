use mrcode_agent::AgentManager;
use serde_json::Value;

fn arg_str(args: &Value, key: &str) -> Result<String, String> {
    args.get(key)
        .and_then(Value::as_str)
        .map(ToString::to_string)
        .ok_or_else(|| format!("Missing argument: {key}"))
}

fn opt_str(args: &Value, key: &str) -> Option<String> {
    args.get(key).and_then(Value::as_str).filter(|v| !v.is_empty()).map(ToString::to_string)
}

fn opt_bool(args: &Value, key: &str) -> Option<bool> {
    args.get(key).and_then(Value::as_bool)
}

fn opt_u32(args: &Value, key: &str) -> Option<u32> {
    args.get(key).and_then(Value::as_u64).map(|v| v as u32)
}

fn opt_u64(args: &Value, key: &str) -> Option<u64> {
    args.get(key).and_then(Value::as_u64)
}

fn opt_value(args: &Value, key: &str) -> Option<Value> {
    match args.get(key) {
        None | Some(Value::Null) => None,
        Some(value) => Some(value.clone()),
    }
}

fn required_value(args: &Value, key: &str) -> Result<Value, String> {
    args.get(key).cloned().ok_or_else(|| format!("Missing argument: {key}"))
}

fn to_value<T: serde::Serialize>(value: T) -> Result<Value, String> {
    serde_json::to_value(value).map_err(|e| e.to_string())
}

pub async fn dispatch(agent: AgentManager, command: &str, args: &Value) -> Result<Value, String> {
    match command {
        "agent_get_status" => to_value(agent.status().await),
        "agent_detect" => to_value(agent.detect(opt_str(args, "binaryPath")).await),
        "agent_start_server" => to_value(
            agent.start_server(opt_str(args, "workspace"), opt_str(args, "binaryPath")).await?,
        ),
        "agent_stop_server" => to_value(agent.stop_server().await?),
        "agent_list_sessions" => {
            agent
                .list_sessions(
                    opt_str(args, "directory"),
                    opt_str(args, "parentId"),
                    opt_bool(args, "archived"),
                    opt_str(args, "search"),
                    opt_u32(args, "limit"),
                    opt_str(args, "order"),
                    opt_str(args, "cursor"),
                )
                .await
        }
        "agent_create_session" => {
            agent
                .create_session(
                    opt_str(args, "title"),
                    opt_str(args, "agent"),
                    opt_value(args, "model"),
                    opt_str(args, "parentId"),
                )
                .await
        }
        "agent_get_session" => agent.get_session(&arg_str(args, "sessionId")?).await,
        "agent_update_session" => {
            agent
                .update_session(
                    &arg_str(args, "sessionId")?,
                    opt_str(args, "title"),
                    opt_bool(args, "archived"),
                )
                .await
        }
        "agent_delete_session" => agent.delete_session(&arg_str(args, "sessionId")?).await,
        "agent_fork_session" => {
            agent
                .fork_session(&arg_str(args, "sessionId")?, opt_str(args, "before"))
                .await
        }
        "agent_compact_session" => agent.compact_session(&arg_str(args, "sessionId")?).await,
        "agent_revert_stage" => {
            agent
                .revert_stage(
                    &arg_str(args, "sessionId")?,
                    arg_str(args, "messageId")?,
                    opt_bool(args, "files"),
                )
                .await
        }
        "agent_revert_commit" => agent.revert_commit(&arg_str(args, "sessionId")?).await,
        "agent_revert_clear" => agent.revert_clear(&arg_str(args, "sessionId")?).await,
        "agent_get_messages" => agent.get_messages(&arg_str(args, "sessionId")?).await,
        "agent_send_prompt" => {
            agent
                .send_prompt(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "text")?,
                    opt_value(args, "extra"),
                )
                .await
        }
        "agent_run_command" => {
            agent
                .run_command(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "name")?,
                    &arg_str(args, "text")?,
                    opt_value(args, "extra"),
                )
                .await
        }
        "agent_abort_session" => agent.abort_session(&arg_str(args, "sessionId")?).await,
        "agent_set_mode" => {
            agent
                .set_session_agent(&arg_str(args, "sessionId")?, &arg_str(args, "agent")?)
                .await
        }
        "agent_set_model" => {
            agent
                .set_session_model(
                    &arg_str(args, "sessionId")?,
                    required_value(args, "model")?,
                )
                .await
        }
        "agent_list_permissions" => agent.list_permissions(&arg_str(args, "sessionId")?).await,
        "agent_respond_permission" => {
            agent
                .respond_permission(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "requestId")?,
                    &arg_str(args, "decision")?,
                    opt_str(args, "message"),
                )
                .await
        }
        "agent_list_saved_permissions" => agent.list_saved_permissions().await,
        "agent_update_saved_permission" => {
            agent
                .update_saved_permission(
                    &arg_str(args, "permissionId")?,
                    opt_str(args, "action"),
                    opt_str(args, "resource"),
                )
                .await
        }
        "agent_delete_saved_permission" => {
            agent.delete_saved_permission(&arg_str(args, "permissionId")?).await
        }
        "agent_list_agents" => agent.list_agents().await,
        "agent_list_commands" => agent.list_commands().await,
        "agent_list_models" => agent.list_models().await,
        "agent_get_default_model" => agent.get_default_model().await,
        "agent_list_providers" => agent.list_providers().await,
        "agent_list_skills" => agent.list_skills().await,
        "agent_list_mcp" => agent.list_mcp().await,
        "agent_list_mcp_resources" => agent.list_mcp_resources().await,
        "agent_list_plugins" => agent.list_plugins().await,
        "agent_check_plugin_updates" => agent.check_plugin_updates(opt_str(args, "target")).await,
        "agent_update_plugins" => {
            let targets = args
                .get("targets")
                .and_then(Value::as_array)
                .map(|items| items.iter().filter_map(Value::as_str).map(ToString::to_string).collect())
                .unwrap_or_default();
            agent.update_plugins(targets).await
        }
        "agent_get_config" => agent.get_config().await,
        "agent_reload_config" => agent.reload_config().await,
        "agent_get_config_source" => agent.get_config_source().await,
        "agent_save_config_source" => {
            agent.save_config_source(arg_str(args, "content")?).await
        }
        "agent_list_integrations" => agent.list_integrations().await,
        "agent_get_integration" => agent.get_integration(&arg_str(args, "integrationId")?).await,
        "agent_connect_integration_oauth" => {
            agent
                .connect_integration_oauth(
                    &arg_str(args, "integrationId")?,
                    arg_str(args, "methodId")?,
                    opt_value(args, "answer"),
                    opt_str(args, "label"),
                )
                .await
        }
        "agent_get_integration_oauth_attempt" => {
            agent
                .get_integration_oauth_attempt(
                    &arg_str(args, "integrationId")?,
                    &arg_str(args, "attemptId")?,
                )
                .await
        }
        "agent_complete_integration_oauth" => {
            agent
                .complete_integration_oauth(
                    &arg_str(args, "integrationId")?,
                    &arg_str(args, "attemptId")?,
                    opt_str(args, "code"),
                )
                .await
        }
        "agent_cancel_integration_oauth" => {
            agent
                .cancel_integration_oauth(
                    &arg_str(args, "integrationId")?,
                    &arg_str(args, "attemptId")?,
                )
                .await
        }
        "agent_connect_integration_key" => {
            agent
                .connect_integration_key(
                    &arg_str(args, "integrationId")?,
                    arg_str(args, "key")?,
                    opt_value(args, "answer"),
                    opt_str(args, "label"),
                )
                .await
        }
        "agent_connect_integration_command" => {
            agent
                .connect_integration_command(
                    &arg_str(args, "integrationId")?,
                    arg_str(args, "methodId")?,
                    opt_str(args, "label"),
                )
                .await
        }
        "agent_get_integration_command_attempt" => {
            agent
                .get_integration_command_attempt(
                    &arg_str(args, "integrationId")?,
                    &arg_str(args, "attemptId")?,
                )
                .await
        }
        "agent_cancel_integration_command" => {
            agent
                .cancel_integration_command(
                    &arg_str(args, "integrationId")?,
                    &arg_str(args, "attemptId")?,
                )
                .await
        }
        "agent_connect_integration_external" => {
            agent
                .connect_integration_external(
                    &arg_str(args, "integrationId")?,
                    arg_str(args, "methodId")?,
                    opt_value(args, "answer"),
                    opt_str(args, "label"),
                )
                .await
        }
        "agent_list_credentials" => agent.list_credentials().await,
        "agent_create_credential" => agent.create_credential(required_value(args, "input")?).await,
        "agent_update_credential" => {
            agent
                .update_credential(&arg_str(args, "credentialId")?, arg_str(args, "label")?)
                .await
        }
        "agent_delete_credential" => {
            agent.delete_credential(&arg_str(args, "credentialId")?).await
        }
        "agent_activate_credential" => {
            agent.activate_credential(&arg_str(args, "credentialId")?).await
        }
        "agent_run_session_shell" => {
            agent
                .run_session_shell(&arg_str(args, "sessionId")?, &arg_str(args, "command")?)
                .await
        }
        "agent_list_shells" => agent.list_shells().await,
        "agent_run_shell" => agent.run_shell(&arg_str(args, "command")?).await,
        "agent_get_shell" => agent.get_shell(&arg_str(args, "shellId")?).await,
        "agent_delete_shell" => agent.delete_shell(&arg_str(args, "shellId")?).await,
        "agent_get_shell_output" => {
            agent
                .get_shell_output(
                    &arg_str(args, "shellId")?,
                    opt_u64(args, "cursor"),
                    opt_u32(args, "limit"),
                )
                .await
        }
        "agent_list_inbox" => agent.list_inbox(&arg_str(args, "sessionId")?).await,
        "agent_update_inbox" => {
            agent
                .update_inbox(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "inboxId")?,
                    required_value(args, "delivery")?,
                )
                .await
        }
        "agent_cancel_inbox" => {
            agent
                .cancel_inbox(&arg_str(args, "sessionId")?, &arg_str(args, "inboxId")?)
                .await
        }
        "agent_list_forms" => agent.list_forms().await,
        "agent_list_session_forms" => agent.list_session_forms(&arg_str(args, "sessionId")?).await,
        "agent_get_session_form" => {
            agent
                .get_session_form(&arg_str(args, "sessionId")?, &arg_str(args, "formId")?)
                .await
        }
        "agent_reply_form" => {
            agent
                .reply_form(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "formId")?,
                    required_value(args, "answer")?,
                )
                .await
        }
        "agent_cancel_form" => {
            agent
                .cancel_form(
                    &arg_str(args, "sessionId")?,
                    &arg_str(args, "formId")?,
                    opt_str(args, "message"),
                )
                .await
        }
        "agent_search_files" => {
            agent
                .find_files(
                    &arg_str(args, "query")?,
                    opt_str(args, "directory"),
                    opt_str(args, "fileType"),
                )
                .await
        }
        _ => Err(format!("Unknown agent command: {command}")),
    }
}
