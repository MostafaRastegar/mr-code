import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as vscode from 'vscode';
import { AgentManager, type AgentStatus } from './opencode/manager';
import { handleRpcRequest, type HostConfig, type HostDeps } from './rpc';
import {
  detectGitChanges,
  generateCommitSuggestions,
  stopActiveCommitGenerations,
  type CommitSuggestion,
} from './git-commit';

const VIEW_ID = 'mrc-agent.view';
const CENTER_PANEL_TYPE = 'mrc-agent.center';

interface WebviewEntry {
  webview: vscode.Webview;
  kind: 'agent' | 'center';
}

interface BootstrapConfig {
  kind: 'agent' | 'center';
  tab?: string;
  host: HostConfig;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeJson(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function currentWorkspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

function readSettings(): {
  binaryPath: string;
  readPermissionPolicy: string;
  prewarm: boolean;
} {
  const config = vscode.workspace.getConfiguration('mrc-agent');
  return {
    binaryPath: config.get<string>('binaryPath', '').trim(),
    readPermissionPolicy: config.get<string>('readPermissionPolicy', 'ask'),
    prewarm: config.get<boolean>('prewarm', true),
  };
}

function readHostConfig(): HostConfig {
  const settings = readSettings();
  return {
    workspaceRoot: currentWorkspaceRoot(),
    binaryPath: settings.binaryPath,
    readPermissionPolicy: settings.readPermissionPolicy,
  };
}

function getWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  bootstrap: BootstrapConfig
): string {
  const nonce = randomBytes(16).toString('base64');
  const scriptUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview.js')
  );
  const styleUri = webview.asWebviewUri(
    vscode.Uri.joinPath(extensionUri, 'dist', 'webview.css')
  );
  const csp = [
    "default-src 'none'",
    `style-src ${webview.cspSource} 'unsafe-inline'`,
    `script-src 'nonce-${nonce}'`,
    `img-src ${webview.cspSource} data: https:`,
    `font-src ${webview.cspSource} data:`,
    "connect-src 'none'",
  ].join('; ');

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <link rel="stylesheet" href="${styleUri}" />
  <title>MRCode Agent</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}">
    window.__MRC_AGENT_BOOTSTRAP__ = ${safeJson(bootstrap)};
  </script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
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

class ExtensionController implements vscode.Disposable {
  readonly manager: AgentManager;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly webviews = new Map<vscode.Webview, WebviewEntry>();
  private readonly viewProvider: AgentViewProvider;
  private centerPanel: vscode.WebviewPanel | null = null;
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

  private deps(): HostDeps {
    return {
      manager: this.manager,
      getWorkspaceRoot: () => currentWorkspaceRoot(),
      getHostConfig: () => this.getHostConfig(),
      openFileDialog: async (multiple, title) => {
        const selection = await vscode.window.showOpenDialog({
          canSelectMany: multiple,
          canSelectFiles: true,
          canSelectFolders: false,
          title: title ?? 'Attach files to prompt',
          openLabel: 'Attach',
        });
        if (!selection || selection.length === 0) return null;
        return selection.map((uri) => uri.fsPath);
      },
      openSettings: async () => {
        try {
          await vscode.commands.executeCommand(
            'workbench.action.openSettings',
            '@ext:mrcode.mrc-agent'
          );
        } catch (error) {
          void vscode.window.showInformationMessage(
            'MRCode Agent settings: mrc-agent.binaryPath, mrc-agent.readPermissionPolicy, mrc-agent.prewarm'
          );
          console.warn('[mrc-agent] Failed to open settings:', errorMessage(error));
        }
      },
      reloadWindow: async () => {
        await vscode.commands.executeCommand('workbench.action.reloadWindow');
      },
      openCenter: async (tab) => {
        await this.openCenter(tab ?? 'overview');
      },
      closeCenter: async () => {
        this.centerPanel?.dispose();
      },
      confirm: async (message, options) => {
        const confirmLabel = options.confirmLabel ?? 'Confirm';
        const cancelLabel = options.cancelLabel ?? 'Cancel';
        const actions = [confirmLabel, cancelLabel];
        if (options.secondaryLabel) actions.push(options.secondaryLabel);
        const level = options.level ?? 'warning';
        const choice =
          level === 'info'
            ? await vscode.window.showInformationMessage(message, { modal: true }, ...actions)
            : level === 'error'
              ? await vscode.window.showErrorMessage(message, { modal: true }, ...actions)
              : await vscode.window.showWarningMessage(message, { modal: true }, ...actions);
        if (choice === confirmLabel) return true;
        if (choice === cancelLabel) return false;
        return undefined;
      },
      input: async (prompt, options) => {
        const result = await vscode.window.showInputBox({
          prompt,
          placeHolder: options.placeholder,
          value: options.value,
        });
        return result === undefined ? null : result;
      },
      notify: async (type, message) => {
        if (type === 'error') void vscode.window.showErrorMessage(message);
        else if (type === 'warning') void vscode.window.showWarningMessage(message);
        else void vscode.window.showInformationMessage(message);
      },
      readFile: async (path) => fs.readFile(String(path), 'utf8'),
      openTextDocument: async (path) => {
        try {
          const document = await vscode.workspace.openTextDocument(vscode.Uri.file(String(path)));
          await vscode.window.showTextDocument(document, { preview: false, preserveFocus: false });
        } catch (error) {
          console.warn('[mrc-agent] Failed to open document:', errorMessage(error));
        }
      },
    };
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

