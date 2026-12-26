import * as vscode from 'vscode';
import { createHostDeps, type HostDepsController } from './extension/hostDeps';
import { currentWorkspaceRoot, readHostConfig, readSettings } from './extension/workspace';
import { getWebviewHtml, type BootstrapConfig } from './extension/webviewHtml';
import { AgentManager, type AgentStatus } from './opencode/manager';
import { handleRpcRequest, type HostConfig } from './rpc';
import { errorMessage } from './rpc/types';
import {
  detectGitChanges,
  generateCommitSuggestions,
  stopActiveCommitGenerations,
  type CommitSuggestion,
} from './git-commit';

const VIEW_ID = 'mrc-agent.view';
const CENTER_PANEL_TYPE = 'mrc-agent.center';
const FULLSCREEN_PANEL_TYPE = 'mrc-agent.fullscreen';

interface WebviewEntry {
  webview: vscode.Webview;
  kind: 'agent' | 'center';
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
    webviewView.webview.html = getWebviewHtml(webviewView.webview, this.controller.extensionUri, {
      kind: 'agent',
      host: this.controller.getHostConfig(),
    });
    const disposeRegistration = this.controller.registerWebview(webviewView.webview, 'agent');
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

  constructor(readonly extensionUri: vscode.Uri) {
    this.manager = new AgentManager((event, payload) => {
      void this.broadcastEvent(event, payload);
      if (event === 'agent://status') this.updateStatusBar(payload as AgentStatus);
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
      ['mrc-agent.stopCommitGeneration', () => stopActiveCommitGenerations()],
      ['mrc-agent.addSelectionToChat', (arg?: unknown) => this.addSelectionToChat(arg)],
      ['mrc-agent.addFileToChat', (arg?: unknown) => this.addFileToChat(arg)],
    ];
    for (const [id, handler] of commands) {
      this.disposables.push(vscode.commands.registerCommand(id, handler));
    }

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mrc-agent')) {
          void this.broadcastEvent('host/config', this.getHostConfig());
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
    this.scheduleEditorsSync();
    this.schedulePrewarm();
    void this.broadcastEvent('host/config', this.getHostConfig());
  }

  dispose(): void {
    if (this.editorsTimer) clearTimeout(this.editorsTimer);
    if (this.prewarmTimer) clearTimeout(this.prewarmTimer);
    this.centerPanel?.dispose();
    this.fullscreenPanel?.dispose();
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
    panel.webview.html = getWebviewHtml(panel.webview, this.extensionUri, {
      kind: 'agent',
      fullscreen: true,
      host: this.getHostConfig(),
    });
    const unregister = this.registerWebview(panel.webview, 'agent');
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
    panel.webview.html = getWebviewHtml(panel.webview, this.extensionUri, {
      kind: 'center',
      tab,
      host: this.getHostConfig(),
    });
    const unregister = this.registerWebview(panel.webview, 'center');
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

  private resolveChatContext(arg?: unknown): {
    path?: string;
    text?: string;
    languageId?: string;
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

    const path =
      normalizePath(typeof raw === 'string' ? raw : record?.path) ??
      normalizePath(editor?.document.uri.scheme === 'file' ? editor.document.uri.fsPath : undefined);

    let text = typeof record?.text === 'string' ? record.text : undefined;
    if (text === undefined && editor) {
      const selection = editor.selection;
      if (selection && !selection.isEmpty) {
        text = editor.document.getText(selection);
      }
    }

    const languageId =
      typeof record?.languageId === 'string' ? record.languageId : editor?.document.languageId;

    return { path, text, languageId };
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

