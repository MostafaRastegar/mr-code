import { statSync } from 'node:fs';
import * as vscode from 'vscode';
import { createHostDeps, type HostDepsController } from './extension/hostDeps';
import { currentWorkspaceRoot, readHostConfig, readSettings } from './extension/workspace';
import { getWebviewHtml, type BootstrapConfig } from './extension/webviewHtml';
import { AgentManager, type AgentStatus } from './opencode/manager';
import { handleRpcRequest, type HostConfig } from './rpc';
import { errorMessage } from './rpc/types';
import { showHostNotification } from './extension/notifications';
import { installBuiltinOpenCodeAssets } from './extension/builtinOpenCode';
import { TerminalBridge } from './extension/terminalBridge';
import {
  normalizeTerminalOptions,
  normalizeTerminalSnapshot,
  type TerminalContentSnapshot,
  type TerminalReadOptions,
} from './terminalContent';

function isMRCodeHost(): boolean {
  return vscode.env?.appName === 'MRCode';
}
import {
  buildWorkspacePermissionRules,
  describePermission,
  evaluateAutoApproval,
  managedActionsDeniedByRules,
  mergeSessionPermissionRules,
  normalizePermissionRules,
  samePermissionRules,
  type AutoApproveEvaluation,
  type AutoApproveSettings,
  type OpenCodePermissionRule,
  type PermissionLike,
} from './autoApprove';
import {
  detectGitChanges,
  generateCommitSuggestions,
  stopActiveCommitGenerations,
  type CommitGenerationPhase,
  type CommitSuggestion,
} from './git-commit';

const VIEW_ID = 'mrc-agent.view';
const CENTER_PANEL_TYPE = 'mrc-agent.center';
const FULLSCREEN_PANEL_TYPE = 'mrc-agent.fullscreen';

type AgentActionId = 'fix' | 'explain' | 'review' | 'refactor' | 'debug' | 'deep-plan';

const AGENT_ACTIONS: Record<AgentActionId, { command: string; skill: string }> = {
  fix: { command: 'mrc-fix', skill: 'mrc-fix' },
  explain: { command: 'mrc-explain', skill: 'mrc-explain' },
  review: { command: 'mrc-review', skill: 'mrc-review' },
  refactor: { command: 'mrc-refactor', skill: 'mrc-refactor' },
  debug: { command: 'mrc-debug', skill: 'mrc-debug' },
  'deep-plan': { command: 'mrc-deep-plan', skill: 'mrc-deep-plan' },
};

interface WebviewEntry {
  webview: vscode.Webview;
  kind: 'agent' | 'center';
}

function extractObject(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const record = value as Record<string, unknown>;
  const nested = record.data;
  if (nested && typeof nested === 'object' && !Array.isArray(nested)) {
    return nested as Record<string, unknown>;
  }
  return record;
}

class AgentViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | null = null;

  constructor(private readonly controller: ExtensionController) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.controller.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.controller.extensionUri, 'media'),
      ],
    };
    const disposeRegistration = this.controller.registerWebview(webviewView.webview, 'agent');
    webviewView.webview.html = getWebviewHtml(webviewView.webview, this.controller.extensionUri, {
      kind: 'agent',
      host: this.controller.getHostConfig(),
    });
    webviewView.onDidDispose(() => {
      disposeRegistration();
      if (this.view === webviewView) this.view = null;
    });
  }

  async reveal(): Promise<void> {
    try {
      await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
    } catch {
      return;
    }
  }
}

class ExtensionController implements vscode.Disposable, HostDepsController {
  readonly manager: AgentManager;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly webviews = new Map<vscode.Webview, WebviewEntry>();
  private readonly viewProvider: AgentViewProvider;
  private centerPanel: vscode.WebviewPanel | null = null;
  private fullscreenPanel: vscode.WebviewPanel | null = null;
  private statusBar: vscode.StatusBarItem;
  private pendingActions: Array<{ action: string; detail: Record<string, unknown> }> = [];
  private editorsTimer: ReturnType<typeof setTimeout> | null = null;
  private prewarmTimer: ReturnType<typeof setTimeout> | null = null;
  private builtinInstall: Promise<{ changed: boolean }> | null = null;
  private builtinReloadDone = false;
  private builtinReloadInFlight: Promise<void> | null = null;
  private autoApprovedRequests = new Set<string>();
  private autoApproveInFlight = new Set<string>();
  private notifiedPermissions = new Set<string>();
  private pendingPermissionCheck: Promise<void> | null = null;
  private sessionPermissionSyncs = new Map<string, Promise<void>>();
  private agentPermissionRulesCache: {
    expiresAt: number;
    rules: Map<string, OpenCodePermissionRule[]>;
  } | null = null;
  private recentAutoApprovedCommands: Array<{
    command: string;
    sessionId: string;
    expiresAt: number;
  }> = [];
  private activeShellCommands = new Map<string, string>();
  private shellTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private terminalBridge: TerminalBridge | null = null;
  private disposed = false;

  constructor(readonly extensionUri: vscode.Uri) {
    this.manager = new AgentManager((event, payload) => {
      this.handleManagerEvent(event, payload);
    });
    this.viewProvider = new AgentViewProvider(this);
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBar.command = 'mrc-agent.openView';
    this.statusBar.show();
    this.updateStatusBar(this.manager.getStatus());
  }

  activate(context: vscode.ExtensionContext): void {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(VIEW_ID, this.viewProvider, {
        webviewOptions: { retainContextWhenHidden: true },
      })
    );

    const commands: Array<[string, (...args: any[]) => unknown]> = [
      ['mrc-agent.openView', async () => this.viewProvider.reveal()],
      ['mrc-agent.openCenter', async () => this.openCenter('overview')],
      ['mrc-agent.newSession', () => this.dispatchAction('new-session')],
      ['mrc-agent.abortRun', () => this.dispatchAction('abort')],
      ['mrc-agent.refresh', () => this.dispatchAction('refresh')],
      ['mrc-agent.startServer', async () => this.startServerFromCommand()],
      ['mrc-agent.stopServer', async () => this.stopServerFromCommand()],
      ['mrc-agent.reloadWindow', async () => this.reloadWindowFromCommand()],
      ['mrc-agent.generateCommitMessages', (arg?: unknown) => this.generateCommitMessages(arg)],
      ['mrc-agent.generateCommitMessage', (arg?: unknown) => this.generateCommitMessage(arg)],
      ['mrc-agent.stopCommitGeneration', () => stopActiveCommitGenerations()],
      ['mrc-agent.addSelectionToChat', (arg?: unknown) => this.addSelectionToChat(arg)],
      ['mrc-agent.addFileToChat', (arg?: unknown) => this.addFileToChat(arg)],
      ['mrc-agent.addTerminalToChat', () => this.addTerminalToChat()],
      ['mrc-agent.fixWithAgent', (arg?: unknown) => this.runAgentAction('fix', arg)],
      ['mrc-agent.explainWithAgent', (arg?: unknown) => this.runAgentAction('explain', arg)],
      ['mrc-agent.reviewWithAgent', (arg?: unknown) => this.runAgentAction('review', arg)],
      ['mrc-agent.refactorWithAgent', (arg?: unknown) => this.runAgentAction('refactor', arg)],
      ['mrc-agent.debugWithAgent', (arg?: unknown) => this.runAgentAction('debug', arg)],
      ['mrc-agent.deepPlanWithAgent', (arg?: unknown) => this.runAgentAction('deep-plan', arg)],
    ];
    for (const [id, handler] of commands) {
      this.disposables.push(vscode.commands.registerCommand(id, handler));
    }

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mrc-agent')) {
          void this.broadcastEvent('host/config', this.getHostConfig());
          void this.syncAllSessionPermissions();
          void this.evaluatePendingPermissions();
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.broadcastEvent('host/config', this.getHostConfig());
        this.schedulePrewarm();
      }),
      vscode.workspace.onDidOpenTextDocument(() => this.scheduleEditorsSync()),
      vscode.workspace.onDidCloseTextDocument(() => this.scheduleEditorsSync()),
      vscode.workspace.onDidChangeTextDocument(() => this.scheduleEditorsSync()),
      vscode.window.onDidChangeActiveTextEditor(() => this.scheduleEditorsSync())
    );

    context.subscriptions.push(this);
    this.installBuiltins();
    this.startTerminalBridge();
    this.scheduleEditorsSync();
    this.schedulePrewarm();
    void this.broadcastEvent('host/config', this.getHostConfig());
  }

  private startTerminalBridge(): void {
    const bridge = new TerminalBridge(
      (options) => this.readTerminalContent(options),
      () => currentWorkspaceRoot(),
      undefined,
      isMRCodeHost() ? undefined : 'vscode'
    );
    this.terminalBridge = bridge;
    void bridge.start().catch((error) => {
      if (this.terminalBridge === bridge) this.terminalBridge = null;
      console.warn('[mrc-agent] Failed to start terminal bridge:', errorMessage(error));
    });
  }

  private installBuiltins(): void {
    const sourceDir = vscode.Uri.joinPath(this.extensionUri, 'builtin', 'opencode').fsPath;
    this.builtinInstall = installBuiltinOpenCodeAssets(sourceDir)
      .then((result) => ({
        changed:
          result.written.length > 0 || result.updated.length > 0 || result.removed.length > 0,
      }))
      .catch((error) => {
        console.warn('[mrc-agent] Failed to install builtin OpenCode assets:', errorMessage(error));
        return { changed: false };
      });
  }

  private async reloadBuiltinsIfNeeded(): Promise<void> {
    if (this.builtinReloadDone) return;
    if (this.builtinReloadInFlight) return this.builtinReloadInFlight;
    this.builtinReloadInFlight = (async () => {
      const result = await this.builtinInstall;
      this.builtinReloadDone = true;
      if (!result?.changed) return;
      try {
        await this.manager.reloadConfig();
        await this.broadcastEvent('agent://resync', {});
      } catch (error) {
        console.warn('[mrc-agent] Failed to reload OpenCode config:', errorMessage(error));
      }
    })().finally(() => {
      this.builtinReloadInFlight = null;
    });
    return this.builtinReloadInFlight;
  }

  dispose(): void {
    this.disposed = true;
    this.clearShellTracking();
    if (this.editorsTimer) clearTimeout(this.editorsTimer);
    if (this.prewarmTimer) clearTimeout(this.prewarmTimer);
    this.centerPanel?.dispose();
    this.fullscreenPanel?.dispose();
    void this.terminalBridge?.dispose();
    this.terminalBridge = null;
    this.statusBar.dispose();
    for (const disposable of this.disposables.splice(0)) {
      try {
        disposable.dispose();
      } catch {
        // ignore
      }
    }
    for (const webview of this.webviews.keys()) {
      try {
        webview.onDidReceiveMessage;
      } catch {
        // ignore
      }
    }
    this.webviews.clear();
    void this.manager.shutdown();
  }

  getHostConfig(): HostConfig {
    return readHostConfig();
  }

  async onAutoApproveSettingsUpdated(_settings: AutoApproveSettings): Promise<void> {
    void this.broadcastEvent('host/config', this.getHostConfig());
    void this.syncAllSessionPermissions();
    await this.evaluatePendingPermissions();
  }

  async onAgentProfileSettingsUpdated(): Promise<void> {
    void this.broadcastEvent('host/config', this.getHostConfig());
  }

  async onAgentConfigUpdated(): Promise<void> {
    void this.broadcastEvent('host/config', this.getHostConfig());
  }

  private asPermission(payload: unknown): PermissionLike | null {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) return null;
    const record = payload as Record<string, unknown>;
    const id = typeof record.id === 'string' ? record.id : '';
    const sessionID =
      typeof record.sessionID === 'string'
        ? record.sessionID
        : typeof record.sessionId === 'string'
          ? record.sessionId
          : typeof record.session_id === 'string'
            ? record.session_id
            : '';
    const action = typeof record.action === 'string' ? record.action : '';
    if (!id || !action) return null;
    return {
      id,
      sessionID,
      action,
      resources: Array.isArray(record.resources)
        ? record.resources.filter((item): item is string => typeof item === 'string')
        : [],
      metadata:
        record.metadata && typeof record.metadata === 'object' && !Array.isArray(record.metadata)
          ? (record.metadata as Record<string, unknown>)
          : null,
      message: typeof record.message === 'string' ? record.message : null,
    };
  }

  private evaluatePermission(permission: PermissionLike): AutoApproveEvaluation {
    const config = this.getHostConfig();
    const workspaceRoot = config.workspaceRoot ?? this.manager.getStatus().workspace ?? null;
    return evaluateAutoApproval(permission, config.autoApprove, { workspaceRoot });
  }

  private handleManagerEvent(event: string, payload: unknown): void {
    if (event === 'agent://status') {
      this.updateStatusBar(payload as AgentStatus);
      const status = payload as AgentStatus;
      if (status.state === 'ready') {
        void this.syncAllSessionPermissions();
        void this.evaluatePendingPermissions();
        void this.reloadBuiltinsIfNeeded();
      }
      void this.broadcastEvent(event, payload);
      return;
    }
    if (event === 'agent://resync') {
      void this.syncAllSessionPermissions();
      void this.evaluatePendingPermissions();
      void this.broadcastEvent(event, payload);
      return;
    }
    if (event === 'agent://permission') {
      const permission = this.asPermission(payload);
      if (permission?.id) {
        if (this.autoApprovedRequests.has(permission.id) || this.autoApproveInFlight.has(permission.id)) {
          return;
        }
        const evaluation = this.evaluatePermission(permission);
        if (evaluation.approved) {
          this.autoApprovedRequests.add(permission.id);
          void this.respondAutoApproved(permission, evaluation);
          return;
        }
        void this.notifyApprovalRequired(permission);
      }
      void this.broadcastEvent(event, payload);
      return;
    }
    if (event === 'agent://permission-resolved') {
      const record = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const requestId = typeof record?.requestId === 'string' ? record.requestId : '';
      if (requestId) {
        setTimeout(() => {
          this.autoApprovedRequests.delete(requestId);
          this.autoApproveInFlight.delete(requestId);
        }, 5000);
      }
      void this.broadcastEvent(event, payload);
      return;
    }
    if (event === 'agent://event') {
      const record =
        payload && typeof payload === 'object' && !Array.isArray(payload)
          ? (payload as Record<string, unknown>)
          : null;
      const eventType = typeof record?.type === 'string' ? record.type : '';
      const data =
        record?.data && typeof record.data === 'object' && !Array.isArray(record.data)
          ? (record.data as Record<string, unknown>)
          : record ?? {};
      if (eventType === 'permission.asked') {
        const permission = this.asPermission(data);
        if (
          permission?.id &&
          (this.autoApprovedRequests.has(permission.id) || this.autoApproveInFlight.has(permission.id))
        ) {
          return;
        }
      } else if (eventType === 'session.created') {
        const sessionId = this.sessionIdFromEvent(data);
        if (sessionId) void this.syncSessionPermissions(sessionId);
      } else if (eventType === 'session.agent.selected') {
        const sessionId = this.sessionIdFromEvent(data);
        if (sessionId) void this.syncSessionPermissions(sessionId);
      } else if (eventType === 'agent.updated') {
        this.agentPermissionRulesCache = null;
      } else if (eventType === 'session.shell.started') {
        this.handleShellStarted(data);
      } else if (eventType === 'session.shell.ended') {
        this.handleShellEnded(data);
      }
      void this.broadcastEvent(event, payload);
      return;
    }
    void this.broadcastEvent(event, payload);
  }

  private async respondAutoApproved(
    permission: PermissionLike,
    evaluation: AutoApproveEvaluation
  ): Promise<void> {
    const permissionId = permission.id ?? '';
    const sessionId =
      permission.sessionID ?? permission.sessionId ?? permission.session_id ?? '';
    if (!permissionId || !sessionId) {
      this.autoApprovedRequests.delete(permissionId);
      void this.broadcastEvent('agent://permission', permission);
      return;
    }
    this.autoApproveInFlight.add(permissionId);
    const action = String(permission.action ?? '').toLowerCase();
    if (action === 'shell' || action === 'bash') {
      this.recordAutoApprovedShell(permission);
    }
    try {
      await this.manager.respondPermission(sessionId, permissionId, 'once');
      this.autoApprovedRequests.add(permissionId);
      await this.broadcastEvent('agent://permission-auto-approved', {
        permissionId,
        sessionId,
        action: permission.action,
        category: evaluation.category,
        reason: evaluation.reason,
      });
      await this.broadcastEvent('agent://log', {
        stream: 'stderr',
        line: `Auto-approved ${describePermission(permission)} (${evaluation.category})`,
      });
    } catch (error) {
      this.autoApprovedRequests.delete(permissionId);
      const failedCommands = new Set(
        (permission.resources ?? [])
          .map((resource) => this.normalizeShellCommand(resource))
          .filter(Boolean)
      );
      this.recentAutoApprovedCommands = this.recentAutoApprovedCommands.filter(
        (item) => !failedCommands.has(item.command)
      );
      await this.broadcastEvent('agent://permission', permission);
      void this.notifyApprovalRequired(permission);
      await this.broadcastEvent('agent://log', {
        stream: 'stderr',
        line: `Auto-approve failed for ${describePermission(permission)}: ${errorMessage(error)}`,
      });
    } finally {
      this.autoApproveInFlight.delete(permissionId);
    }
  }

  private async notifyApprovalRequired(permission: PermissionLike): Promise<void> {
    if (!this.getHostConfig().autoApprove.notifications) return;
    const id = permission.id ?? '';
    if (!id || this.notifiedPermissions.has(id)) return;
    this.notifiedPermissions.add(id);
    if (this.notifiedPermissions.size > 500) {
      const first = this.notifiedPermissions.values().next().value;
      if (typeof first === 'string') this.notifiedPermissions.delete(first);
    }
    await showHostNotification({
      title: 'MRCode Agent',
      level: 'warning',
      message: `Approval required: ${describePermission(permission)}`,
      actionLabel: 'Open Agent',
      onAction: () => {
        void this.viewProvider.reveal();
      },
    });
  }

  private async evaluatePendingPermissions(): Promise<void> {
    if (this.disposed || this.pendingPermissionCheck) {
      return this.pendingPermissionCheck ?? Promise.resolve();
    }
    if (this.manager.getStatus().state !== 'ready') return;
    const task = (async () => {
      try {
        const response = await this.manager.listPendingPermissions();
        const record =
          response && typeof response === 'object' ? (response as Record<string, unknown>) : null;
        const list = Array.isArray(response)
          ? response
          : Array.isArray(record?.data)
            ? (record?.data as unknown[])
            : [];
        for (const item of list) {
          const permission = this.asPermission(item);
          if (!permission?.id || !permission.sessionID) continue;
          if (
            this.autoApprovedRequests.has(permission.id) ||
            this.autoApproveInFlight.has(permission.id)
          ) {
            continue;
          }
          const evaluation = this.evaluatePermission(permission);
          if (evaluation.approved) {
            this.autoApprovedRequests.add(permission.id);
            void this.respondAutoApproved(permission, evaluation);
          } else {
            void this.notifyApprovalRequired(permission);
            await this.broadcastEvent('agent://permission', permission);
          }
        }
      } catch {
        // Pending permission lookup is best-effort.
      }
    })();
    const wrapped = task.finally(() => {
      if (this.pendingPermissionCheck === wrapped) this.pendingPermissionCheck = null;
    });
    this.pendingPermissionCheck = wrapped;
    return wrapped;
  }

  private sessionIdFromEvent(data: Record<string, unknown>): string {
    const info =
      data.info && typeof data.info === 'object' && !Array.isArray(data.info)
        ? (data.info as Record<string, unknown>)
        : null;
    const candidates = [data.sessionID, data.sessionId, data.id, info?.id, info?.sessionID];
    for (const candidate of candidates) {
      if (typeof candidate === 'string' && candidate) return candidate;
    }
    return '';
  }

  syncSessionPermissions(sessionId: string): Promise<void> {
    if (!sessionId || this.disposed) return Promise.resolve();
    const previous = this.sessionPermissionSyncs.get(sessionId) ?? Promise.resolve();
    const task = previous
      .then(() => this.applySessionPermissions(sessionId))
      .catch(() => {});
    this.sessionPermissionSyncs.set(sessionId, task);
    void task.finally(() => {
      if (this.sessionPermissionSyncs.get(sessionId) === task) {
        this.sessionPermissionSyncs.delete(sessionId);
      }
    });
    return task;
  }

  private async loadAgentPermissionRules(): Promise<Map<string, OpenCodePermissionRule[]>> {
    const now = Date.now();
    if (this.agentPermissionRulesCache && this.agentPermissionRulesCache.expiresAt > now) {
      return this.agentPermissionRulesCache.rules;
    }
    const response = await this.manager.listAgents();
    const record =
      response && typeof response === 'object' && !Array.isArray(response)
        ? (response as Record<string, unknown>)
        : null;
    const list = Array.isArray(response)
      ? response
      : Array.isArray(record?.data)
        ? (record.data as unknown[])
        : [];
    const rules = new Map<string, OpenCodePermissionRule[]>();
    for (const item of list) {
      const agent = extractObject(item);
      if (!agent) continue;
      const id = typeof agent.id === 'string' ? agent.id : '';
      if (!id) continue;
      rules.set(id, normalizePermissionRules(agent.permissions));
    }
    this.agentPermissionRulesCache = { expiresAt: now + 5000, rules };
    return rules;
  }

  private async applySessionPermissions(sessionId: string): Promise<void> {
    if (this.disposed || this.manager.getStatus().state !== 'ready') return;
    const session = extractObject(await this.manager.getSession(sessionId));
    if (!session) return;
    const existing = normalizePermissionRules(session.permissions);
    const agentId = typeof session.agent === 'string' ? session.agent : '';
    const agentRules = agentId
      ? (await this.loadAgentPermissionRules()).get(agentId) ?? []
      : [];
    const deniedActions = managedActionsDeniedByRules(agentRules);
    const managed = buildWorkspacePermissionRules(deniedActions);
    const merged = mergeSessionPermissionRules(existing, managed);
    if (samePermissionRules(existing, merged)) return;
    await this.manager.setSessionPermissions(sessionId, merged);
  }

  private async syncAllSessionPermissions(): Promise<void> {
    if (this.disposed || this.manager.getStatus().state !== 'ready') return;
    try {
      const response = await this.manager.listSessions({ limit: 200 });
      const record =
        response && typeof response === 'object' && !Array.isArray(response)
          ? (response as Record<string, unknown>)
          : null;
      const list = Array.isArray(response)
        ? response
        : Array.isArray(record?.data)
          ? (record.data as unknown[])
          : [];
      const ids = new Set<string>();
      for (const item of list) {
        const session = extractObject(item);
        if (!session) continue;
        if (session.parentID || session.parentId) continue;
        const id = typeof session.id === 'string' ? session.id : '';
        if (id) ids.add(id);
      }
      await Promise.all(Array.from(ids).map((id) => this.syncSessionPermissions(id)));
    } catch {
      // Session permission sync is best-effort.
    }
  }

  private normalizeShellCommand(command: string): string {
    return command.trim().replace(/\s+/g, ' ');
  }

  private recordAutoApprovedShell(permission: PermissionLike): void {
    const sessionId = permission.sessionID ?? '';
    const now = Date.now();
    for (const resource of permission.resources ?? []) {
      const command = this.normalizeShellCommand(resource);
      if (!command) continue;
      this.recentAutoApprovedCommands.push({
        command,
        sessionId,
        expiresAt: now + 60_000,
      });
    }
    this.recentAutoApprovedCommands = this.recentAutoApprovedCommands
      .filter((item) => item.expiresAt > now)
      .slice(-100);
  }

  private handleShellStarted(data: Record<string, unknown>): void {
    const shell =
      data.shell && typeof data.shell === 'object' && !Array.isArray(data.shell)
        ? (data.shell as Record<string, unknown>)
        : null;
    const shellId = typeof shell?.id === 'string' ? shell.id : '';
    const command = typeof shell?.command === 'string' ? shell.command : '';
    const sessionId = typeof data.sessionID === 'string' ? data.sessionID : '';
    if (!shellId || !command) return;
    const normalized = this.normalizeShellCommand(command);
    const now = Date.now();
    this.recentAutoApprovedCommands = this.recentAutoApprovedCommands.filter(
      (item) => item.expiresAt > now
    );
    const index = this.recentAutoApprovedCommands.findIndex(
      (item) =>
        (item.sessionId === sessionId || !item.sessionId) &&
        (normalized === item.command || normalized.startsWith(`${item.command} `))
    );
    if (index === -1) return;
    this.recentAutoApprovedCommands.splice(index, 1);
    this.activeShellCommands.set(shellId, command);
    if (!this.getHostConfig().autoApprove.notifications) return;
    const timer = setTimeout(() => {
      this.shellTimers.delete(shellId);
      if (this.disposed || !this.activeShellCommands.has(shellId)) return;
      if (!this.getHostConfig().autoApprove.notifications) return;
      const shown = command.length > 120 ? `${command.slice(0, 117)}...` : command;
      void showHostNotification({
        title: 'MRCode Agent',
        level: 'info',
        message: `Command still running after 30s: ${shown}`,
        actionLabel: 'Open Agent',
        onAction: () => {
          void this.viewProvider.reveal();
        },
      });
    }, 30_000);
    this.shellTimers.set(shellId, timer);
  }

  private handleShellEnded(data: Record<string, unknown>): void {
    const shell =
      data.shell && typeof data.shell === 'object' && !Array.isArray(data.shell)
        ? (data.shell as Record<string, unknown>)
        : null;
    const shellId = typeof shell?.id === 'string' ? shell.id : '';
    if (!shellId) return;
    this.activeShellCommands.delete(shellId);
    const timer = this.shellTimers.get(shellId);
    if (timer) clearTimeout(timer);
    this.shellTimers.delete(shellId);
  }

  private clearShellTracking(): void {
    for (const timer of this.shellTimers.values()) clearTimeout(timer);
    this.shellTimers.clear();
    this.activeShellCommands.clear();
    this.recentAutoApprovedCommands = [];
  }

  registerWebview(webview: vscode.Webview, kind: 'agent' | 'center'): () => void {
    const subscription = webview.onDidReceiveMessage((message) => {
      void this.handleMessage(webview, message);
    });
    this.webviews.set(webview, { webview, kind });
    return () => {
      subscription.dispose();
      this.webviews.delete(webview);
    };
  }

  private async handleMessage(webview: vscode.Webview, message: any): Promise<void> {
    if (!message || typeof message !== 'object') return;
    if (message.type === 'request') {
      const id = message.id;
      try {
        const result = await handleRpcRequest(
          String(message.method ?? ''),
          message.args && typeof message.args === 'object' ? message.args : {},
          this.deps()
        );
        void webview.postMessage({ type: 'response', id, result });
      } catch (error) {
        void webview.postMessage({ type: 'response', id, error: errorMessage(error) });
      }
      return;
    }
    if (message.type === 'host/command') {
      const command = String(message.command ?? '');
      const detail = message.detail && typeof message.detail === 'object' ? message.detail : {};
      if (command === 'open_center') {
        const tab = typeof detail.tab === 'string' ? detail.tab : 'overview';
        void this.openCenter(tab);
      } else if (command === 'open_settings') {
        void this.deps().openSettings();
      }
      return;
    }
    if (message.type === 'ready') {
      this.flushPendingActions();
    }
  }

  private deps() {
    return createHostDeps(this.manager, this);
  }

  private async broadcastEvent(event: string, payload: unknown): Promise<void> {
    for (const entry of Array.from(this.webviews.values())) {
      try {
        await entry.webview.postMessage({ type: 'event', event, payload });
      } catch {
        // webview may be disposed
      }
    }
  }

  private dispatchAction(action: string, detail: Record<string, unknown> = {}): void {
    const agentWebviews = Array.from(this.webviews.values()).filter(
      (entry) => entry.kind === 'agent'
    );
    if (agentWebviews.length === 0) {
      this.pendingActions.push({ action, detail });
      void this.viewProvider.reveal();
      return;
    }
    for (const entry of agentWebviews) {
      void Promise.resolve(
        entry.webview.postMessage({
          type: 'event',
          event: 'host/action',
          payload: { action, ...detail },
        })
      ).catch(() => {});
    }
  }

  private flushPendingActions(): void {
    if (this.webviews.size === 0 || this.pendingActions.length === 0) return;
    for (const pending of this.pendingActions.splice(0)) {
      this.dispatchAction(pending.action, pending.detail);
    }
  }

  async closeCenter(): Promise<void> {
    this.centerPanel?.dispose();
  }

  async openAgentFullscreen(): Promise<void> {
    if (this.fullscreenPanel) {
      this.fullscreenPanel.reveal(vscode.ViewColumn.Active);
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      FULLSCREEN_PANEL_TYPE,
      'MRC Agent',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, 'dist'),
          vscode.Uri.joinPath(this.extensionUri, 'media'),
        ],
      }
    );
    try {
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agent.svg');
    } catch {
      // icon is optional
    }
    this.fullscreenPanel = panel;
    const unregister = this.registerWebview(panel.webview, 'agent');
    panel.webview.html = getWebviewHtml(panel.webview, this.extensionUri, {
      kind: 'agent',
      fullscreen: true,
      host: this.getHostConfig(),
    });
    panel.onDidDispose(() => {
      unregister();
      if (this.fullscreenPanel === panel) this.fullscreenPanel = null;
    });
  }

  async closeAgentFullscreen(): Promise<void> {
    this.fullscreenPanel?.dispose();
  }

  async openCenter(tab = 'overview'): Promise<void> {
    if (this.centerPanel) {
      this.centerPanel.reveal(vscode.ViewColumn.Active);
      void Promise.resolve(
        this.centerPanel.webview.postMessage({
          type: 'event',
          event: 'host/center-tab',
          payload: { tab },
        })
      ).catch(() => {});
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      CENTER_PANEL_TYPE,
      'Agent Center',
      vscode.ViewColumn.Active,
      {
        enableScripts: true,
        retainContextWhenHidden: true,
        localResourceRoots: [
          vscode.Uri.joinPath(this.extensionUri, 'dist'),
          vscode.Uri.joinPath(this.extensionUri, 'media'),
        ],
      }
    );
    try {
      panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'agent.svg');
    } catch {
      // icon is optional
    }
    this.centerPanel = panel;
    const unregister = this.registerWebview(panel.webview, 'center');
    panel.webview.html = getWebviewHtml(panel.webview, this.extensionUri, {
      kind: 'center',
      tab,
      host: this.getHostConfig(),
    });
    panel.onDidDispose(() => {
      unregister();
      if (this.centerPanel === panel) this.centerPanel = null;
    });
  }

  private async startServerFromCommand(): Promise<void> {
    const config = this.getHostConfig();
    try {
      await this.manager.startServer(config.workspaceRoot, config.binaryPath || null);
    } catch (error) {
      void vscode.window.showErrorMessage(`MRCode Agent: ${errorMessage(error)}`);
    }
  }

  private async stopServerFromCommand(): Promise<void> {
    try {
      await this.manager.stopServer();
    } catch (error) {
      void vscode.window.showErrorMessage(`MRCode Agent: ${errorMessage(error)}`);
    }
  }

  private async reloadWindowFromCommand(): Promise<void> {
    try {
      await vscode.commands.executeCommand('workbench.action.reloadWindow');
    } catch (error) {
      void vscode.window.showErrorMessage(`MRCode Agent: ${errorMessage(error)}`);
    }
  }

  private async generateCommitMessages(arg?: unknown): Promise<CommitSuggestion[]> {
    const explicit = arg && typeof arg === 'object' ? (arg as Record<string, unknown>) : null;
    let input: {
      repoPath: string;
      branch: string;
      changes: Array<{ path: string; status: string; staged: boolean }>;
    };
    if (
      explicit &&
      typeof explicit.repoPath === 'string' &&
      Array.isArray(explicit.changes)
    ) {
      input = {
        repoPath: explicit.repoPath,
        branch: typeof explicit.branch === 'string' ? explicit.branch : '',
        changes: explicit.changes
          .map((item) => item as Record<string, unknown>)
          .filter((item) => typeof item.path === 'string' && typeof item.status === 'string')
          .map((item) => ({
            path: String(item.path),
            status: String(item.status),
            staged: Boolean(item.staged),
          })),
      };
    } else {
      const workspaceRoot = currentWorkspaceRoot();
      if (!workspaceRoot) {
        throw new Error('MRCode Agent: open a folder before generating commit messages');
      }
      input = await detectGitChanges(workspaceRoot);
    }

    if (input.changes.length === 0) {
      if (!explicit) void vscode.window.showInformationMessage('No git changes found.');
      return [];
    }

    try {
      const suggestions = await generateCommitSuggestions(input, this.manager, {
        workspaceRoot: currentWorkspaceRoot(),
        binaryPath: this.getHostConfig().binaryPath || null,
      });
      if (!explicit && suggestions.length > 0) {
        const picked = await vscode.window.showQuickPick(
          suggestions.map((suggestion) => ({
            label: suggestion.message,
            description: suggestion.files.join(', '),
            suggestion,
          })),
          { placeHolder: 'Generated commit message(s)' }
        );
        if (picked) {
          await vscode.env.clipboard.writeText(picked.suggestion.message);
          void vscode.window.showInformationMessage('Commit message copied to clipboard.');
        }
      }
      return suggestions;
    } catch (error) {
      if (!explicit) {
        void vscode.window.showErrorMessage(
          `MRCode Agent: failed to generate commit messages: ${errorMessage(error)}`
        );
      }
      throw error;
    }
  }

  private async resolveCommitTarget(arg?: unknown): Promise<{
    repoPath: string;
    inputBox: vscode.SourceControlInputBox;
  } | null> {
    const candidate = arg && typeof arg === 'object' ? (arg as Partial<vscode.SourceControl>) : null;
    if (candidate?.rootUri && candidate.inputBox) {
      return { repoPath: candidate.rootUri.fsPath, inputBox: candidate.inputBox };
    }
    const extension = vscode.extensions.getExtension('vscode.git');
    if (!extension) return null;
    if (!extension.isActive) await extension.activate();
    const api = extension.exports?.getAPI?.(1) as
      | {
          repositories?: Array<{
            rootUri?: vscode.Uri;
            inputBox?: vscode.SourceControlInputBox;
            ui?: { selected?: boolean };
          }>;
        }
      | undefined;
    const repositories = (api?.repositories ?? []).filter(
      (repo) => repo.rootUri && repo.inputBox
    );
    if (repositories.length === 0) return null;
    let repository = repositories.find((repo) => repo.ui?.selected);
    if (!repository && repositories.length > 1) {
      const picked = await vscode.window.showQuickPick(
        repositories.map((repo) => ({
          label: repo.rootUri?.fsPath ?? 'Git repository',
          repository,
        })),
        { placeHolder: 'Select a Git repository' }
      );
      if (picked) repository = picked.repository;
    }
    repository = repository ?? repositories[0];
    if (!repository?.rootUri || !repository.inputBox) return null;
    return { repoPath: repository.rootUri.fsPath, inputBox: repository.inputBox };
  }

  private async generateCommitMessage(arg?: unknown): Promise<void> {
    const target = await this.resolveCommitTarget(arg);
    if (!target) {
      void vscode.window.showErrorMessage(
        'MRCode Agent: open a Git repository before generating a commit message.'
      );
      return;
    }
    const phaseLabels: Record<CommitGenerationPhase, string> = {
      preparing: 'Reading changes…',
      'starting-agent': 'Starting agent…',
      thinking: 'Thinking…',
      finishing: 'Writing message…',
    };
    await vscode.commands.executeCommand('setContext', 'mrcAgent.isGeneratingCommit', true);
    try {
      const message = await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: 'Generating commit message with MRCode Agent…',
          cancellable: true,
        },
        async (progress, token) => {
          const cancellation = token.onCancellationRequested(() => stopActiveCommitGenerations());
          try {
            const detected = await detectGitChanges(target.repoPath);
            const stagedChanges = detected.changes.filter((change) => change.staged);
            const changes = stagedChanges.length > 0 ? stagedChanges : detected.changes;
            if (changes.length === 0) {
              throw new Error('No git changes found. Stage or modify files first.');
            }
            const suggestions = await generateCommitSuggestions(
              { repoPath: target.repoPath, branch: detected.branch, changes },
              this.manager,
              {
                workspaceRoot: currentWorkspaceRoot() ?? target.repoPath,
                binaryPath: this.getHostConfig().binaryPath || null,
                singleCommit: true,
              },
              (phase) => progress.report({ message: phaseLabels[phase] ?? phase })
            );
            return suggestions[0]?.message ?? '';
          } finally {
            cancellation.dispose();
          }
        }
      );
      if (!message) throw new Error('Agent did not return a commit message');
      target.inputBox.value = message;
    } catch (error) {
      const message = errorMessage(error);
      if (!/stopped/i.test(message)) {
        void vscode.window.showErrorMessage(
          `MRCode Agent: failed to generate commit message: ${message}`
        );
      }
    } finally {
      await vscode.commands.executeCommand('setContext', 'mrcAgent.isGeneratingCommit', false);
    }
  }

  private resolveChatContext(arg?: unknown): {
    path?: string;
    text?: string;
    languageId?: string;
    startLine?: number;
    endLine?: number;
  } {
    let raw = arg;
    if (Array.isArray(raw)) raw = raw[0];
    const record =
      raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : undefined;
    const editor = vscode.window.activeTextEditor;
    const normalizePath = (value: unknown): string | undefined => {
      const candidate = typeof value === 'string' ? value.trim() : '';
      if (!candidate || candidate.startsWith('untitled:')) return undefined;
      return candidate;
    };

    const explicitPath = normalizePath(
      typeof raw === 'string' ? raw : record?.fsPath ?? record?.path
    );
    const activePath = normalizePath(
      editor?.document.uri.scheme === 'file' ? editor.document.uri.fsPath : undefined
    );
    const path = explicitPath ?? activePath;
    const selectionApplies = !!editor && (!explicitPath || explicitPath === activePath);

    let text = typeof record?.text === 'string' ? record.text : undefined;
    let startLine: number | undefined;
    let endLine: number | undefined;
    if (text === undefined && selectionApplies) {
      const selection = editor.selection;
      if (selection && !selection.isEmpty) {
        text = editor.document.getText(selection);
        startLine = selection.start.line + 1;
        endLine = selection.end.line + 1;
      }
    }

    const languageId =
      typeof record?.languageId === 'string'
        ? record.languageId
        : selectionApplies
          ? editor?.document.languageId
          : undefined;

    return { path, text, languageId, startLine, endLine };
  }

  private isDirectoryPath(path: string): boolean {
    try {
      return statSync(path).isDirectory();
    } catch {
      return false;
    }
  }

  private collectDiagnosticsForChat(context: {
    path?: string;
    text?: string;
    startLine?: number;
    endLine?: number;
  }): Array<Record<string, unknown>> {
    if (!context.path) return [];
    let diagnostics: vscode.Diagnostic[] = [];
    try {
      diagnostics = vscode.languages.getDiagnostics(vscode.Uri.file(context.path)) ?? [];
    } catch {
      return [];
    }
    const mapped = diagnostics
      .map((diagnostic) => {
        const rawCode = diagnostic.code;
        const code =
          rawCode && typeof rawCode === 'object' && 'value' in rawCode
            ? (rawCode as { value?: unknown }).value
            : rawCode;
        return {
          line: diagnostic.range.start.line + 1,
          column: diagnostic.range.start.character + 1,
          endLine: diagnostic.range.end.line + 1,
          endColumn: diagnostic.range.end.character + 1,
          severity: diagnostic.severity,
          message: diagnostic.message,
          source: diagnostic.source,
          code: typeof code === 'string' || typeof code === 'number' ? code : undefined,
        };
      })
      .sort((left, right) => left.line - right.line || left.column - right.column);
    let filtered = mapped;
    if (context.text && context.startLine && context.endLine) {
      const inSelection = mapped.filter(
        (diagnostic) =>
          diagnostic.endLine >= context.startLine! && diagnostic.line <= context.endLine!
      );
      filtered = inSelection.length > 0 ? inSelection : mapped;
    }
    return filtered.slice(0, 30);
  }

  private async runAgentAction(action: AgentActionId, arg?: unknown): Promise<void> {
    const context = this.resolveChatContext(arg);
    if (!context.path) {
      void vscode.window.showInformationMessage(
        'MRCode Agent: open or select a file to run this action'
      );
      return;
    }
    if (this.isDirectoryPath(context.path)) {
      void vscode.window.showInformationMessage('MRCode Agent: choose a file, not a folder');
      return;
    }
    const config = AGENT_ACTIONS[action];
    const detail: Record<string, unknown> = {
      action,
      command: config.command,
      skill: config.skill,
      path: context.path,
      scope: context.text ? 'selection' : 'file',
      diagnostics: this.collectDiagnosticsForChat(context),
    };
    if (context.text) detail.text = context.text;
    if (context.languageId) detail.languageId = context.languageId;
    if (context.startLine !== undefined) detail.startLine = context.startLine;
    if (context.endLine !== undefined) detail.endLine = context.endLine;
    this.dispatchChatAction(action, detail);
  }

  private dispatchChatAction(action: string, detail: Record<string, unknown>): void {
    this.dispatchAction(action, detail);
    void this.viewProvider.reveal().catch(() => {});
  }

  private addSelectionToChat(arg?: unknown): void {
    const context = this.resolveChatContext(arg);
    if (!context.text || !context.text.trim()) {
      void vscode.window.showInformationMessage('MRCode Agent: select some text to add to chat');
      return;
    }
    const detail: Record<string, unknown> = { text: context.text };
    if (context.path) detail.path = context.path;
    if (context.languageId) detail.languageId = context.languageId;
    this.dispatchChatAction('add-selection-to-chat', detail);
  }

  private addFileToChat(arg?: unknown): void {
    const context = this.resolveChatContext(arg);
    if (!context.path) {
      void vscode.window.showInformationMessage('MRCode Agent: open a file to add to chat');
      return;
    }
    const detail: Record<string, unknown> = { path: context.path };
    if (context.languageId) detail.languageId = context.languageId;
    this.dispatchChatAction('add-file-to-chat', detail);
  }

  async readTerminalContent(
    options: TerminalReadOptions = normalizeTerminalOptions({})
  ): Promise<TerminalContentSnapshot> {
    if (!isMRCodeHost()) {
      return this.readVSCodeTerminalContent(options);
    }
    try {
      const raw = await vscode.commands.executeCommand(
        'mrcode.terminal.getContent',
        options
      );
      return normalizeTerminalSnapshot(raw);
    } catch (error) {
      return normalizeTerminalSnapshot(
        null,
        `Live terminal content is not available in this host (${errorMessage(error)}). Open MRCode with an integrated terminal to read it.`
      );
    }
  }

  private async readVSCodeTerminalContent(
    options: TerminalReadOptions
  ): Promise<TerminalContentSnapshot> {
    const terminals = vscode.window.terminals ?? [];
    if (terminals.length === 0) {
      return normalizeTerminalSnapshot(null, 'No terminal is open in Visual Studio Code.');
    }
    const active = vscode.window.activeTerminal ?? terminals[terminals.length - 1];
    const readClipboard = async (): Promise<string> => {
      try {
        return await vscode.env.clipboard.readText();
      } catch {
        return '';
      }
    };
    const writeClipboard = async (value: string): Promise<void> => {
      try {
        await vscode.env.clipboard.writeText(value);
      } catch {
        // clipboard unavailable
      }
    };
    const savedClipboard = await readClipboard();
    let selection = '';
    let content = '';
    try {
      await vscode.commands.executeCommand('workbench.action.terminal.copySelection');
      const selected = await readClipboard();
      if (selected.trim() && selected !== savedClipboard) {
        selection = selected.trim();
      }
      await writeClipboard(savedClipboard);
      await vscode.commands.executeCommand('workbench.action.terminal.clearSelection');
      await vscode.commands.executeCommand('workbench.action.terminal.selectAll');
      await vscode.commands.executeCommand('workbench.action.terminal.copySelection');
      await vscode.commands.executeCommand('workbench.action.terminal.clearSelection');
      const copied = await readClipboard();
      if (copied && copied !== savedClipboard) {
        content = copied;
      }
    } catch (error) {
      return normalizeTerminalSnapshot(
        null,
        `Could not read the VS Code terminal buffer (${errorMessage(error)}).`
      );
    } finally {
      await writeClipboard(savedClipboard);
    }

    const lines = content.replace(/\r\n/g, '\n').split('\n');
    while (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
    const maxLines = options.maxLines;
    const start = Math.max(0, lines.length - maxLines);
    const terminalInfos = terminals.map((terminal, index) => ({
      id: String(index),
      name: terminal.name,
      active: terminal === active,
    }));
    const activeIndex = Math.max(0, terminals.indexOf(active));
    const visibleContent = lines.slice(start).join('\n');
    const visibleSelection = options.includeSelection ? selection : '';
    if (!visibleContent.trim() && !visibleSelection.trim()) {
      return normalizeTerminalSnapshot({
        available: false,
        source: 'vscode',
        id: String(activeIndex),
        name: active.name,
        terminals: terminalInfos,
        error: 'No terminal output is available yet.',
      });
    }
    return normalizeTerminalSnapshot({
      available: true,
      source: 'vscode',
      id: String(activeIndex),
      name: active.name,
      active: true,
      content: visibleContent,
      selection: visibleSelection,
      truncated: start > 0,
      lineCount: lines.length - start,
      totalLines: lines.length,
      terminals: terminalInfos,
    });
  }

  private async addTerminalToChat(): Promise<void> {
    const snapshot = await this.readTerminalContent();
    if (!snapshot.available || (!snapshot.content.trim() && !snapshot.selection.trim())) {
      void vscode.window.showInformationMessage(
        snapshot.error || 'MRCode Agent: no terminal output is available to add to chat'
      );
      return;
    }
    this.dispatchChatAction('add-terminal-to-chat', { terminal: snapshot });
  }

  private scheduleEditorsSync(): void {
    if (this.editorsTimer) clearTimeout(this.editorsTimer);
    this.editorsTimer = setTimeout(() => {
      this.editorsTimer = null;
      const dirtyPaths: string[] = [];
      const openPaths: string[] = [];
      for (const document of vscode.workspace.textDocuments) {
        if (document.uri.scheme !== 'file') continue;
        const path = document.uri.fsPath;
        openPaths.push(path);
        if ((document as unknown as { isDirty?: boolean }).isDirty) dirtyPaths.push(path);
      }
      for (const entry of this.webviews.values()) {
        void Promise.resolve(
          entry.webview.postMessage({
            type: 'event',
            event: 'host/editors',
            payload: { dirtyPaths, openPaths },
          })
        ).catch(() => {});
      }
    }, 150);
  }

  private schedulePrewarm(): void {
    if (this.prewarmTimer) clearTimeout(this.prewarmTimer);
    const settings = readSettings();
    if (!settings.prewarm) return;
    const workspaceRoot = currentWorkspaceRoot();
    if (!workspaceRoot) return;
    this.prewarmTimer = setTimeout(() => {
      this.prewarmTimer = null;
      void (async () => {
        const host = readHostConfig();
        if (!host.workspaceRoot) return;
        const status = this.manager.getStatus();
        if (status.state === 'ready' && status.workspace === host.workspaceRoot) return;
        const detection = await this.manager.detect(host.binaryPath || null);
        if (!detection.available) return;
        try {
          await this.manager.startServer(host.workspaceRoot, host.binaryPath || null);
        } catch {
          // status event reports the failure
        }
      })();
    }, 600);
  }

  private updateStatusBar(status: AgentStatus): void {
    this.statusBar.text =
      status.state === 'ready'
        ? 'MRCode Agent'
        : status.state === 'starting'
          ? 'MRCode Agent: Starting'
          : status.state === 'error'
            ? 'MRCode Agent: Error'
            : 'MRCode Agent: Stopped';
    const parts = [`OpenCode: ${status.state}`];
    if (status.version) parts.push(status.version);
    if (status.binary) parts.push(status.binary);
    if (status.error) parts.push(status.error);
    this.statusBar.tooltip = parts.join('\n');
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const controller = new ExtensionController(context.extensionUri);
  controller.activate(context);
}

export function deactivate(): Thenable<void> | undefined {
  return undefined;
}

