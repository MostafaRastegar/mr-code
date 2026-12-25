import { invoke } from '../tauri';

export interface OpenCodeAgent {
  id: string;
  name?: string;
  description?: string;
  mode?: string;
  hidden?: boolean;
  model?: AgentModelRef;
  permissions?: unknown[];
  [key: string]: unknown;
}

export interface AgentModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

export interface OpenCodeModel {
  id: string;
  modelID?: string;
  providerID?: string;
  name?: string;
  enabled?: boolean;
  status?: string;
  variants?: Array<{ id?: string; name?: string }>;
  limit?: { context?: number; output?: number };
  [key: string]: unknown;
}

export interface OpenCodeCommand {
  name: string;
  description?: string;
}

export interface OpenCodeSkill {
  id?: string;
  name: string;
  description?: string;
  path?: string;
  content?: string;
  [key: string]: unknown;
}

export interface OpenCodeProvider {
  id?: string;
  name?: string;
  models?: Record<string, unknown> | unknown[];
  [key: string]: unknown;
}

export interface AgentFormOption {
  value?: string;
  label?: string;
  id?: string;
  [key: string]: unknown;
}

export interface AgentFormField {
  key: string;
  type: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  placeholder?: string;
  default?: unknown;
  options?: AgentFormOption[];
  custom?: boolean;
  url?: string;
  [key: string]: unknown;
}

export interface AgentForm {
  id: string;
  sessionID?: string;
  title?: string;
  fields?: AgentFormField[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AgentContextUsage {
  sessionID: string;
  usedTokens: number;
  limit: number | null;
  estimatedTotal: number;
  measured: number;
  compacted: boolean;
  compactionCount: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface SavedPermission {
  id: string;
  projectID?: string;
  action?: string;
  resource?: string;
  time?: { created?: number; updated?: number };
  [key: string]: unknown;
}

export interface AgentInboxItem {
  id?: string;
  inboxID?: string;
  type?: string;
  item?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  delivery?: unknown;
  [key: string]: unknown;
}

export interface SessionListOptions {
  directory?: string;
  parentId?: string;
  archived?: boolean;
  search?: string;
  limit?: number;
  order?: 'asc' | 'desc';
  cursor?: string;
}

export interface PromptExtra {
  files?: Array<Record<string, unknown>>;
  agents?: Array<Record<string, unknown>>;
  skills?: Array<Record<string, unknown>>;
  delivery?: unknown;
  resume?: boolean;
  metadata?: Record<string, unknown>;
}

export const agentApi = {
  listSessions(options: SessionListOptions = {}) {
    return invoke<{ data?: unknown[]; cursor?: { next?: string | null } }>('agent_list_sessions', {
      directory: options.directory ?? null,
      parentId: options.parentId ?? null,
      archived: options.archived ?? null,
      search: options.search ?? null,
      limit: options.limit ?? null,
      order: options.order ?? null,
      cursor: options.cursor ?? null,
    });
  },
  createSession(options: {
    title?: string;
    agent?: string;
    model?: AgentModelRef;
    parentId?: string;
  }) {
    return invoke<{ data?: unknown }>('agent_create_session', {
      title: options.title ?? null,
      agent: options.agent ?? null,
      model: options.model ?? null,
      parentId: options.parentId ?? null,
    });
  },
  getSession(sessionId: string) {
    return invoke<{ data?: unknown }>('agent_get_session', { sessionId });
  },
  updateSession(sessionId: string, updates: { title?: string; archived?: boolean }) {
    return invoke('agent_update_session', {
      sessionId,
      title: updates.title ?? null,
      archived: updates.archived ?? null,
    });
  },
  deleteSession(sessionId: string) {
    return invoke('agent_delete_session', { sessionId });
  },
  forkSession(sessionId: string, before?: string) {
    return invoke<{ data?: unknown }>('agent_fork_session', {
      sessionId,
      before: before ?? null,
    });
  },
  compactSession(sessionId: string) {
    return invoke('agent_compact_session', { sessionId });
  },
  getContextUsage(sessionId: string) {
    return invoke<{ data?: unknown }>('agent_get_context_usage', { sessionId });
  },
  generateFromSession(sessionId: string, prompt: string, extra?: PromptExtra) {
    return invoke<{ data?: { text?: string; tokens?: unknown; cost?: unknown } }>(
      'agent_generate_from_session',
      {
        sessionId,
        prompt,
        extra: extra ?? null,
      }
    );
  },
  revertStage(sessionId: string, messageId: string, files?: boolean) {
    return invoke('agent_revert_stage', {
      sessionId,
      messageId,
      files: files ?? null,
    });
  },
  revertCommit(sessionId: string) {
    return invoke('agent_revert_commit', { sessionId });
  },
  revertClear(sessionId: string) {
    return invoke('agent_revert_clear', { sessionId });
  },
  getMessages(sessionId: string) {
    return invoke<{ data?: unknown[] }>('agent_get_messages', { sessionId });
  },
  sendPrompt(sessionId: string, text: string, extra?: PromptExtra) {
    return invoke('agent_send_prompt', {
      sessionId,
      text,
      extra: extra ?? null,
    });
  },
  runCommand(sessionId: string, name: string, text: string, extra?: PromptExtra) {
    return invoke('agent_run_command', {
      sessionId,
      name,
      text,
      extra: extra ?? null,
    });
  },
  abortSession(sessionId: string) {
    return invoke('agent_abort_session', { sessionId });
  },
  setMode(sessionId: string, agent: string) {
    return invoke('agent_set_mode', { sessionId, agent });
  },
  setModel(sessionId: string, model: AgentModelRef) {
    return invoke('agent_set_model', { sessionId, model });
  },
  listPermissions(sessionId: string) {
    return invoke<{ data?: unknown[] }>('agent_list_permissions', { sessionId });
  },
  respondPermission(
    sessionId: string,
    requestId: string,
    decision: 'once' | 'always' | 'reject',
    message?: string,
  ) {
    return invoke('agent_respond_permission', {
      sessionId,
      requestId,
      decision,
      message: message ?? null,
    });
  },
  listSavedPermissions() {
    return invoke<{ data?: SavedPermission[] }>('agent_list_saved_permissions');
  },
  updateSavedPermission(permissionId: string, updates: { action?: string; resource?: string }) {
    return invoke('agent_update_saved_permission', {
      permissionId,
      action: updates.action ?? null,
      resource: updates.resource ?? null,
    });
  },
  deleteSavedPermission(permissionId: string) {
    return invoke('agent_delete_saved_permission', { permissionId });
  },
  listAgents() {
    return invoke<{ data?: OpenCodeAgent[] }>('agent_list_agents');
  },
  listCommands() {
    return invoke<{ data?: OpenCodeCommand[] }>('agent_list_commands');
  },
  listModels() {
    return invoke<{ data?: OpenCodeModel[] }>('agent_list_models');
  },
  getDefaultModel() {
    return invoke<{ data?: OpenCodeModel | null }>('agent_get_default_model');
  },
  listProviders() {
    return invoke<{ data?: OpenCodeProvider[] }>('agent_list_providers');
  },
  listSkills() {
    return invoke<{ data?: OpenCodeSkill[] }>('agent_list_skills');
  },
  listMcp() {
    return invoke<{ data?: unknown[] }>('agent_list_mcp');
  },
  listMcpResources() {
    return invoke<{ data?: unknown }>('agent_list_mcp_resources');
  },
  listPlugins() {
    return invoke<{ data?: unknown[] }>('agent_list_plugins');
  },
  checkPluginUpdates(target?: string) {
    return invoke<{ data?: unknown[] }>('agent_check_plugin_updates', {
      target: target ?? null,
    });
  },
  updatePlugins(targets: string[]) {
    return invoke('agent_update_plugins', { targets });
  },
  getConfig() {
    return invoke<unknown>('agent_get_config');
  },
  reloadConfig() {
    return invoke('agent_reload_config');
  },
  getConfigSource() {
    return invoke<{ path?: string; content?: string }>('agent_get_config_source');
  },
  saveConfigSource(content: string) {
    return invoke<{ path?: string; content?: string }>('agent_save_config_source', { content });
  },
  listIntegrations() {
    return invoke<{ data?: unknown[] }>('agent_list_integrations');
  },
  getIntegration(integrationId: string) {
    return invoke<{ data?: unknown }>('agent_get_integration', { integrationId });
  },
  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string,
  ) {
    return invoke<{ data?: Record<string, unknown> }>('agent_connect_integration_oauth', {
      integrationId,
      methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  },
  getIntegrationOAuthAttempt(integrationId: string, attemptId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_integration_oauth_attempt', {
      integrationId,
      attemptId,
    });
  },
  completeIntegrationOAuth(integrationId: string, attemptId: string, code?: string) {
    return invoke('agent_complete_integration_oauth', {
      integrationId,
      attemptId,
      code: code ?? null,
    });
  },
  cancelIntegrationOAuth(integrationId: string, attemptId: string) {
    return invoke('agent_cancel_integration_oauth', { integrationId, attemptId });
  },
  connectIntegrationKey(integrationId: string, key: string, answer?: unknown, label?: string) {
    return invoke('agent_connect_integration_key', {
      integrationId,
      key,
      answer: answer ?? null,
      label: label ?? null,
    });
  },
  connectIntegrationCommand(integrationId: string, methodId: string, label?: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_connect_integration_command', {
      integrationId,
      methodId,
      label: label ?? null,
    });
  },
  getIntegrationCommandAttempt(integrationId: string, attemptId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_integration_command_attempt', {
      integrationId,
      attemptId,
    });
  },
  cancelIntegrationCommand(integrationId: string, attemptId: string) {
    return invoke('agent_cancel_integration_command', { integrationId, attemptId });
  },
  connectIntegrationExternal(integrationId: string, methodId: string, answer?: unknown, label?: string) {
    return invoke('agent_connect_integration_external', {
      integrationId,
      methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  },
  listCredentials() {
    return invoke<{ data?: unknown[] }>('agent_list_credentials');
  },
  createCredential(input: Record<string, unknown>) {
    return invoke<{ data?: unknown }>('agent_create_credential', { input });
  },
  updateCredential(credentialId: string, label: string) {
    return invoke('agent_update_credential', { credentialId, label });
  },
  deleteCredential(credentialId: string) {
    return invoke('agent_delete_credential', { credentialId });
  },
  activateCredential(credentialId: string) {
    return invoke('agent_activate_credential', { credentialId });
  },
  runSessionShell(sessionId: string, command: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_run_session_shell', {
      sessionId,
      command,
    });
  },
  listShells() {
    return invoke<{ data?: unknown[] }>('agent_list_shells');
  },
  runShell(command: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_run_shell', { command });
  },
  getShell(shellId: string) {
    return invoke<{ data?: Record<string, unknown> }>('agent_get_shell', { shellId });
  },
  deleteShell(shellId: string) {
    return invoke('agent_delete_shell', { shellId });
  },
  getShellOutput(shellId: string, cursor?: number, limit?: number) {
    return invoke<{ data?: { output?: string; cursor?: number; size?: number; truncated?: boolean } }>(
      'agent_get_shell_output',
      {
        shellId,
        cursor: cursor ?? null,
        limit: limit ?? null,
      },
    );
  },
  listInbox(sessionId: string) {
    return invoke<{ data?: AgentInboxItem[] }>('agent_list_inbox', { sessionId });
  },
  updateInbox(sessionId: string, inboxId: string, delivery: unknown) {
    return invoke('agent_update_inbox', { sessionId, inboxId, delivery });
  },
  cancelInbox(sessionId: string, inboxId: string) {
    return invoke('agent_cancel_inbox', { sessionId, inboxId });
  },
  listForms() {
    return invoke<{ data?: AgentForm[] }>('agent_list_forms');
  },
  listSessionForms(sessionId: string) {
    return invoke<{ data?: AgentForm[] }>('agent_list_session_forms', { sessionId });
  },
  getSessionForm(sessionId: string, formId: string) {
    return invoke<{ data?: AgentForm }>('agent_get_session_form', { sessionId, formId });
  },
  replyForm(sessionId: string, formId: string, answer: Record<string, unknown>) {
    return invoke('agent_reply_form', { sessionId, formId, answer });
  },
  cancelForm(sessionId: string, formId: string, message?: string) {
    return invoke('agent_cancel_form', {
      sessionId,
      formId,
      message: message ?? null,
    });
  },
  searchFiles(query: string, directory?: string, type?: string) {
    return invoke<{ data?: unknown }>('agent_search_files', {
      query,
      directory: directory ?? null,
      fileType: type ?? null,
    });
  },
};
