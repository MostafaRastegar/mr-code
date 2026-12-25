import type { AgentManager } from './opencode/manager';
import { detectGitChanges } from './git-commit';

export interface HostConfig {
  workspaceRoot: string | null;
  binaryPath: string;
  readPermissionPolicy: string;
}

export interface HostDeps {
  manager: AgentManager;
  getWorkspaceRoot(): string | null;
  getHostConfig(): HostConfig;
  openFileDialog(multiple: boolean, title?: string): Promise<string[] | null>;
  openSettings(): Promise<void>;
  reloadWindow(): Promise<void>;
  openCenter(tab?: string): Promise<void>;
  closeCenter(): Promise<void>;
  confirm(
    message: string,
    options: {
      level?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      secondaryLabel?: string;
    }
  ): Promise<boolean | undefined>;
  input(
    prompt: string,
    options: { placeholder?: string; value?: string }
  ): Promise<string | null>;
  notify(type: string, message: string): Promise<void>;
  readFile(path: string): Promise<string>;
  openTextDocument(path: string): Promise<void>;
}

function value<T = any>(args: Record<string, any>, key: string, fallback: T | null = null): T | null {
  return args[key] === undefined || args[key] === null ? fallback : (args[key] as T);
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function handleRpcRequest(
  method: string,
  args: Record<string, any>,
  deps: HostDeps
): Promise<unknown> {
  const manager = deps.manager;
  switch (method) {
    case 'agent_get_status':
      return manager.getStatus();
    case 'agent_detect':
      return manager.detect(value<string>(args, 'binaryPath'));
    case 'agent_start_server':
      return manager.startServer(
        value<string>(args, 'workspace', deps.getWorkspaceRoot()),
        value<string>(args, 'binaryPath', deps.getHostConfig().binaryPath || null)
      );
    case 'agent_stop_server':
      return manager.stopServer();
    case 'agent_list_sessions':
      return manager.listSessions({
        directory: value(args, 'directory'),
        parentId: value(args, 'parentId'),
        archived: value(args, 'archived'),
        search: value(args, 'search'),
        limit: value(args, 'limit'),
        order: value(args, 'order'),
        cursor: value(args, 'cursor'),
      });
    case 'agent_create_session':
      return manager.createSession({
        title: value(args, 'title'),
        agent: value(args, 'agent'),
        model: value(args, 'model'),
        parentId: value(args, 'parentId'),
      });
    case 'agent_get_session':
      return manager.getSession(args.sessionId);
    case 'agent_update_session':
      return manager.updateSession(args.sessionId, {
        title: value(args, 'title'),
        archived: value(args, 'archived'),
      });
    case 'agent_delete_session':
      return manager.deleteSession(args.sessionId);
    case 'agent_fork_session':
      return manager.forkSession(args.sessionId, value(args, 'before'));
    case 'agent_compact_session':
      return manager.compactSession(args.sessionId);
    case 'agent_get_context_usage':
      return manager.getContextUsage(args.sessionId);
    case 'agent_generate_from_session':
      return manager.generateFromSession(
        args.sessionId,
        String(args.prompt ?? ''),
        value(args, 'extra')
      );
    case 'agent_revert_stage':
      return manager.revertStage(args.sessionId, args.messageId, value(args, 'files'));
    case 'agent_revert_commit':
      return manager.revertCommit(args.sessionId);
    case 'agent_revert_clear':
      return manager.revertClear(args.sessionId);
    case 'agent_get_messages':
      return manager.getMessages(args.sessionId);
    case 'agent_send_prompt':
      return manager.sendPrompt(args.sessionId, args.text, value(args, 'extra'));
    case 'agent_run_command':
      return manager.runCommand(args.sessionId, args.name, args.text, value(args, 'extra'));
    case 'agent_abort_session':
      return manager.abortSession(args.sessionId);
    case 'agent_set_mode':
      return manager.setSessionAgent(args.sessionId, args.agent);
    case 'agent_set_model':
      return manager.setSessionModel(args.sessionId, args.model);
    case 'agent_list_permissions':
      return manager.listPermissions(args.sessionId);
    case 'agent_respond_permission':
      return manager.respondPermission(
        args.sessionId,
        args.requestId,
        args.decision,
        value(args, 'message')
      );
    case 'agent_list_saved_permissions':
      return manager.listSavedPermissions();
    case 'agent_update_saved_permission':
      return manager.updateSavedPermission(args.permissionId, {
        action: value(args, 'action'),
        resource: value(args, 'resource'),
      });
    case 'agent_delete_saved_permission':
      return manager.deleteSavedPermission(args.permissionId);
    case 'agent_list_agents':
      return manager.listAgents();
    case 'agent_list_commands':
      return manager.listCommands();
    case 'agent_list_models':
      return manager.listModels();
    case 'agent_get_default_model':
      return manager.getDefaultModel();
    case 'agent_list_providers':
      return manager.listProviders();
    case 'agent_list_skills':
      return manager.listSkills();
    case 'agent_list_mcp':
      return manager.listMcp();
    case 'agent_list_mcp_resources':
      return manager.listMcpResources();
    case 'agent_list_plugins':
      return manager.listPlugins();
    case 'agent_check_plugin_updates':
      return manager.checkPluginUpdates(value(args, 'target'));
    case 'agent_update_plugins':
      return manager.updatePlugins(Array.isArray(args.targets) ? args.targets : []);
    case 'agent_get_config':
      return manager.getConfig();
    case 'agent_reload_config':
      return manager.reloadConfig();
    case 'agent_get_config_source':
      return manager.getConfigSource();
    case 'agent_save_config_source':
      return manager.saveConfigSource(String(args.content ?? ''));
    case 'agent_list_integrations':
      return manager.listIntegrations();
    case 'agent_get_integration':
      return manager.getIntegration(args.integrationId);
    case 'agent_connect_integration_oauth':
      return manager.connectIntegrationOAuth(
        args.integrationId,
        args.methodId,
        value(args, 'answer'),
        value(args, 'label')
      );
    case 'agent_get_integration_oauth_attempt':
      return manager.getIntegrationOAuthAttempt(args.integrationId, args.attemptId);
    case 'agent_complete_integration_oauth':
      return manager.completeIntegrationOAuth(
        args.integrationId,
        args.attemptId,
        value(args, 'code')
      );
    case 'agent_cancel_integration_oauth':
      return manager.cancelIntegrationOAuth(args.integrationId, args.attemptId);
    case 'agent_connect_integration_key':
      return manager.connectIntegrationKey(
        args.integrationId,
        args.key,
        value(args, 'answer'),
        value(args, 'label')
      );
    case 'agent_connect_integration_command':
      return manager.connectIntegrationCommand(
        args.integrationId,
        args.methodId,
        value(args, 'label')
      );
    case 'agent_get_integration_command_attempt':
      return manager.getIntegrationCommandAttempt(args.integrationId, args.attemptId);
    case 'agent_cancel_integration_command':
      return manager.cancelIntegrationCommand(args.integrationId, args.attemptId);
    case 'agent_connect_integration_external':
      return manager.connectIntegrationExternal(
        args.integrationId,
        args.methodId,
        value(args, 'answer'),
        value(args, 'label')
      );
    case 'agent_list_credentials':
      return manager.listCredentials();
    case 'agent_create_credential':
      return manager.createCredential(args.input);
    case 'agent_update_credential':
      return manager.updateCredential(args.credentialId, args.label);
    case 'agent_delete_credential':
      return manager.deleteCredential(args.credentialId);
    case 'agent_activate_credential':
      return manager.activateCredential(args.credentialId);
    case 'agent_run_session_shell':
      return manager.runSessionShell(args.sessionId, args.command);
    case 'agent_list_shells':
      return manager.listShells();
    case 'agent_run_shell':
      return manager.runShell(args.command);
    case 'agent_get_shell':
      return manager.getShell(args.shellId);
    case 'agent_delete_shell':
      return manager.deleteShell(args.shellId);
    case 'agent_get_shell_output':
      return manager.getShellOutput(
        args.shellId,
        value(args, 'cursor'),
        value(args, 'limit')
      );
    case 'agent_list_inbox':
      return manager.listInbox(args.sessionId);
    case 'agent_update_inbox':
      return manager.updateInbox(args.sessionId, args.inboxId, args.delivery);
    case 'agent_cancel_inbox':
      return manager.cancelInbox(args.sessionId, args.inboxId);
    case 'agent_list_forms':
      return manager.listForms();
    case 'agent_list_session_forms':
      return manager.listSessionForms(args.sessionId);
    case 'agent_get_session_form':
      return manager.getSessionForm(args.sessionId, args.formId);
    case 'agent_reply_form':
      return manager.replyForm(args.sessionId, args.formId, args.answer);
    case 'agent_cancel_form':
      return manager.cancelForm(args.sessionId, args.formId, value(args, 'message'));
    case 'agent_search_files':
      return manager.findFiles(
        args.query,
        value(args, 'directory'),
        value(args, 'fileType')
      );
    case 'host_open_dialog':
      return deps.openFileDialog(Boolean(args.multiple), args.title);
    case 'host_open_settings':
      await deps.openSettings();
      return null;
    case 'host_reload_window':
      await deps.reloadWindow();
      return null;
    case 'host_open_center':
      await deps.openCenter(args.tab ?? 'overview');
      return null;
    case 'host_close_center':
      await deps.closeCenter();
      return null;
    case 'host_confirm':
      return deps.confirm(args.message, args.options ?? {});
    case 'host_input':
      return deps.input(args.prompt, args.options ?? {});
    case 'host_notify':
      await deps.notify(args.type ?? 'info', args.message ?? '');
      return null;
    case 'host_read_file':
      return deps.readFile(args.path);
    case 'host_open_text_document':
      await deps.openTextDocument(args.path);
      return null;
    case 'host_get_config':
      return deps.getHostConfig();
    case 'host_git_changes': {
      const workspaceRoot = deps.getWorkspaceRoot();
      if (!workspaceRoot) {
        return { repoPath: '', branch: '', changes: [] };
      }
      return detectGitChanges(workspaceRoot);
    }
    default:
      throw new Error(`Unknown host method: ${method}`);
  }
}

export { errorMessage };
