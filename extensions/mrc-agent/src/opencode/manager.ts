import type { AgentDetection, AgentEventEmitter, AgentStatus } from './types';
import { CatalogApi } from './api/catalog';
import { FormsApi } from './api/forms';
import { IntegrationsApi } from './api/integrations';
import { PermissionsApi } from './api/permissions';
import { SessionsApi } from './api/sessions';
import { ShellsApi } from './api/shells';
import { ApiClient } from './api/client';
import { AgentRuntime } from './runtime';

export type {
  AgentDetection,
  AgentEventEmitter,
  AgentPermission,
  AgentStatus,
} from './types';

export class AgentManager {
  private readonly runtime: AgentRuntime;
  private readonly api: {
    sessions: SessionsApi;
    permissions: PermissionsApi;
    catalog: CatalogApi;
    integrations: IntegrationsApi;
    shells: ShellsApi;
    forms: FormsApi;
  };

  constructor(private readonly emit: AgentEventEmitter) {
    this.runtime = new AgentRuntime(emit);
    const client = new ApiClient(() => this.runtime.getConnection());
    this.api = {
      sessions: new SessionsApi(client),
      permissions: new PermissionsApi(client, (requestId) => this.runtime.resolvePermission(requestId)),
      catalog: new CatalogApi(client),
      integrations: new IntegrationsApi(client),
      shells: new ShellsApi(client),
      forms: new FormsApi(client),
    };
  }

  onEvent(listener: AgentEventEmitter): () => void {
    return this.runtime.onEvent(listener);
  }


  getStatus(): AgentStatus {
    return this.runtime.getStatus();
  }




  detect(binaryPath?: string | null): Promise<AgentDetection> {
    return this.runtime.detect(binaryPath);
  }

  startServer(
    workspace: string | null = null,
    binaryPath: string | null = null
  ): Promise<AgentStatus> {
    return this.runtime.startServer(workspace, binaryPath);
  }











  stopServer(): Promise<AgentStatus> {
    return this.runtime.stopServer();
  }


  shutdown(): Promise<void> {
    return this.runtime.shutdown();
  }




  async listSessions(options: {
    directory?: string | null;
    parentId?: string | null;
    archived?: boolean | null;
    search?: string | null;
    limit?: number | null;
    order?: string | null;
    cursor?: string | null;
  }): Promise<unknown> {
    return this.api.sessions.listSessions(options);
  }

  async createSession(options: {
    title?: string | null;
    agent?: string | null;
    model?: unknown;
    parentId?: string | null;
    location?: string | null;
    permissions?: unknown;
  }): Promise<unknown> {
    return this.api.sessions.createSession(options);
  }

  setSessionPermissions(sessionId: string, permissions: unknown): Promise<unknown> {
    return this.api.sessions.setSessionPermissions(sessionId, permissions);
  }

  getSession(sessionId: string): Promise<unknown> {
    return this.api.sessions.getSession(sessionId);
  }

  updateSession(
    sessionId: string,
    updates: { title?: string | null; archived?: boolean | null }
  ): Promise<unknown> {
    return this.api.sessions.updateSession(sessionId, updates);
  }

  deleteSession(sessionId: string): Promise<unknown> {
    return this.api.sessions.deleteSession(sessionId);
  }

  forkSession(sessionId: string, before?: string | null): Promise<unknown> {
    return this.api.sessions.forkSession(sessionId, before);
  }

  compactSession(sessionId: string): Promise<unknown> {
    return this.api.sessions.compactSession(sessionId);
  }

  getContextUsage(sessionId: string): Promise<unknown> {
    return this.api.sessions.getContextUsage(sessionId);
  }

  generateFromSession(sessionId: string, prompt: string, extra?: unknown): Promise<unknown> {
    return this.api.sessions.generateFromSession(sessionId, prompt, extra);
  }

  revertStage(sessionId: string, messageId: string, files?: boolean | null): Promise<unknown> {
    return this.api.sessions.revertStage(sessionId, messageId, files);
  }

  revertCommit(sessionId: string): Promise<unknown> {
    return this.api.sessions.revertCommit(sessionId);
  }

  revertClear(sessionId: string): Promise<unknown> {
    return this.api.sessions.revertClear(sessionId);
  }

  async getMessages(sessionId: string): Promise<unknown> {
    return this.api.sessions.getMessages(sessionId);
  }

  sendPrompt(sessionId: string, text: string, extra?: unknown): Promise<unknown> {
    return this.api.sessions.sendPrompt(sessionId, text, extra);
  }

  runCommand(
    sessionId: string,
    name: string,
    text: string,
    extra?: unknown
  ): Promise<unknown> {
    return this.api.sessions.runCommand(sessionId, name, text, extra);
  }

  async setSessionAgent(sessionId: string, agent: string): Promise<unknown> {
    return this.api.sessions.setSessionAgent(sessionId, agent);
  }

  setSessionModel(sessionId: string, model: unknown): Promise<unknown> {
    return this.api.sessions.setSessionModel(sessionId, model);
  }

  abortSession(sessionId: string): Promise<unknown> {
    return this.api.sessions.abortSession(sessionId);
  }

  listActiveSessions(): Promise<unknown> {
    return this.api.sessions.listActiveSessions();
  }

  listPermissions(sessionId: string): Promise<unknown> {
    return this.api.permissions.listPermissions(sessionId);
  }

  async respondPermission(
    sessionId: string,
    requestId: string,
    decision: string,
    message?: string | null
  ): Promise<unknown> {
    return this.api.permissions.respondPermission(sessionId, requestId, decision, message);
  }

  listProjects(): Promise<unknown> {
    return this.api.permissions.listProjects();
  }

  listPendingPermissions(): Promise<unknown> {
    return this.api.permissions.listPendingPermissions();
  }

  listSavedPermissions(): Promise<unknown> {
    return this.api.permissions.listSavedPermissions();
  }

  updateSavedPermission(
    permissionId: string,
    updates: { action?: string | null; resource?: string | null }
  ): Promise<unknown> {
    return this.api.permissions.updateSavedPermission(permissionId, updates);
  }

  deleteSavedPermission(permissionId: string): Promise<unknown> {
    return this.api.permissions.deleteSavedPermission(permissionId);
  }

  listAgents(): Promise<unknown> {
    return this.api.catalog.listAgents();
  }

  listCommands(): Promise<unknown> {
    return this.api.catalog.listCommands();
  }

  listModels(): Promise<unknown> {
    return this.api.catalog.listModels();
  }

  getDefaultModel(): Promise<unknown> {
    return this.api.catalog.getDefaultModel();
  }

  listProviders(): Promise<unknown> {
    return this.api.catalog.listProviders();
  }

  listSkills(directory?: string | null): Promise<unknown> {
    return this.api.catalog.listSkills(directory);
  }

  listMcp(directory?: string | null): Promise<unknown> {
    return this.api.catalog.listMcp(directory);
  }

  listMcpResources(directory?: string | null): Promise<unknown> {
    return this.api.catalog.listMcpResources(directory);
  }

  listPlugins(): Promise<unknown> {
    return this.api.catalog.listPlugins();
  }

  checkPluginUpdates(target?: string | null): Promise<unknown> {
    return this.api.catalog.checkPluginUpdates(target);
  }

  updatePlugins(targets: string[]): Promise<unknown> {
    return this.api.catalog.updatePlugins(targets);
  }

  getConfig(): Promise<unknown> {
    return this.api.catalog.getConfig();
  }

  async reloadConfig(): Promise<unknown> {
    return this.api.catalog.reloadConfig();
  }

  async getConfigSource(
    scope?: 'global' | 'workspace',
    directory?: string | null
  ): Promise<{ path: string; content: string; scope: 'global' | 'workspace' }> {
    return this.api.catalog.getConfigSource(scope, directory);
  }

  async saveConfigSource(
    content: string,
    scope?: 'global' | 'workspace',
    directory?: string | null
  ): Promise<{ path: string; content: string; scope: 'global' | 'workspace' }> {
    return this.api.catalog.saveConfigSource(content, scope, directory);
  }

  async createSkill(input: {
    scope?: 'global' | 'workspace';
    id: string;
    name?: string;
    description?: string;
    content?: string;
    directory?: string | null;
  }): Promise<{ path: string; id: string; scope: 'global' | 'workspace' }> {
    return this.api.catalog.createSkill(input);
  }

  listIntegrations(): Promise<unknown> {
    return this.api.integrations.listIntegrations();
  }

  getIntegration(integrationId: string): Promise<unknown> {
    return this.api.integrations.getIntegration(integrationId);
  }

  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.api.integrations.connectIntegrationOAuth(integrationId, methodId, answer, label);
  }

  getIntegrationOAuthAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.api.integrations.getIntegrationOAuthAttempt(integrationId, attemptId);
  }

  completeIntegrationOAuth(
    integrationId: string,
    attemptId: string,
    code?: string | null
  ): Promise<unknown> {
    return this.api.integrations.completeIntegrationOAuth(integrationId, attemptId, code);
  }

  cancelIntegrationOAuth(integrationId: string, attemptId: string): Promise<unknown> {
    return this.api.integrations.cancelIntegrationOAuth(integrationId, attemptId);
  }

  connectIntegrationKey(
    integrationId: string,
    key: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.api.integrations.connectIntegrationKey(integrationId, key, answer, label);
  }

  connectIntegrationCommand(
    integrationId: string,
    methodId: string,
    label?: string | null
  ): Promise<unknown> {
    return this.api.integrations.connectIntegrationCommand(integrationId, methodId, label);
  }

  getIntegrationCommandAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.api.integrations.getIntegrationCommandAttempt(integrationId, attemptId);
  }

  cancelIntegrationCommand(integrationId: string, attemptId: string): Promise<unknown> {
    return this.api.integrations.cancelIntegrationCommand(integrationId, attemptId);
  }

  connectIntegrationExternal(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.api.integrations.connectIntegrationExternal(integrationId, methodId, answer, label);
  }

  listCredentials(): Promise<unknown> {
    return this.api.integrations.listCredentials();
  }

  createCredential(input: unknown): Promise<unknown> {
    return this.api.integrations.createCredential(input);
  }

  updateCredential(credentialId: string, label: string): Promise<unknown> {
    return this.api.integrations.updateCredential(credentialId, label);
  }

  deleteCredential(credentialId: string): Promise<unknown> {
    return this.api.integrations.deleteCredential(credentialId);
  }

  activateCredential(credentialId: string): Promise<unknown> {
    return this.api.integrations.activateCredential(credentialId);
  }

  runSessionShell(sessionId: string, command: string): Promise<unknown> {
    return this.api.shells.runSessionShell(sessionId, command);
  }

  listShells(): Promise<unknown> {
    return this.api.shells.listShells();
  }

  runShell(command: string): Promise<unknown> {
    return this.api.shells.runShell(command);
  }

  getShell(shellId: string): Promise<unknown> {
    return this.api.shells.getShell(shellId);
  }

  deleteShell(shellId: string): Promise<unknown> {
    return this.api.shells.deleteShell(shellId);
  }

  getShellOutput(shellId: string, cursor?: number | null, limit?: number | null): Promise<unknown> {
    return this.api.shells.getShellOutput(shellId, cursor, limit);
  }

  listInbox(sessionId: string): Promise<unknown> {
    return this.api.sessions.listInbox(sessionId);
  }

  updateInbox(sessionId: string, inboxId: string, delivery: unknown): Promise<unknown> {
    return this.api.sessions.updateInbox(sessionId, inboxId, delivery);
  }

  cancelInbox(sessionId: string, inboxId: string): Promise<unknown> {
    return this.api.sessions.cancelInbox(sessionId, inboxId);
  }

  listForms(): Promise<unknown> {
    return this.api.forms.listForms();
  }

  listSessionForms(sessionId: string): Promise<unknown> {
    return this.api.forms.listSessionForms(sessionId);
  }

  getSessionForm(sessionId: string, formId: string): Promise<unknown> {
    return this.api.forms.getSessionForm(sessionId, formId);
  }

  replyForm(sessionId: string, formId: string, answer: unknown): Promise<unknown> {
    return this.api.forms.replyForm(sessionId, formId, answer);
  }

  cancelForm(sessionId: string, formId: string, message?: string | null): Promise<unknown> {
    return this.api.forms.cancelForm(sessionId, formId, message);
  }

  findFiles(query: string, directory?: string | null, fileType?: string | null): Promise<unknown> {
    return this.api.catalog.findFiles(query, directory, fileType);
  }
}