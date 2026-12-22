import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import { AgentManager, type AgentStatus } from './opencode/manager';
import { handleRpcRequest, type HostDeps } from './rpc';

const VIEW_ID = 'mrcodeAgent.view';
const CENTER_VIEW_ID = 'mrcodeAgent.center';

interface HostConfig {
  workspaceRoot: string | null;
  binaryPath: string;
  readPermissionPolicy: string;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function safeJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, '\\u003c').replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

function getWebviewHtml(
  webview: vscode.Webview,
  extensionUri: vscode.Uri,
  view: { kind: 'agent' | 'center'; tab?: string },
  config: HostConfig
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
    window.__MRCODE_CONFIG__ = ${safeJson(config)};
    window.__MRCODE_VIEW__ = ${safeJson(view)};
  </script>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
}

function currentWorkspaceRoot(): string | null {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? null;
}

function readHostConfig(): HostConfig {
  const configuration = vscode.workspace.getConfiguration('mrcodeAgent');
  return {
    workspaceRoot: currentWorkspaceRoot(),
    binaryPath: configuration.get<string>('binaryPath', '').trim(),
    readPermissionPolicy: configuration.get<string>('readPermissionPolicy', 'ask'),
  };
}

class AgentViewProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | null = null;

  constructor(private readonly extension: ExtensionController) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extension.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extension.extensionUri, 'media'),
      ],
    };
    webviewView.webview.html = getWebviewHtml(
      webviewView.webview,
      this.extension.extensionUri,
      { kind: 'agent' },
      this.extension.getHostConfig()
    );
    this.extension.registerWebview(webviewView.webview, webviewView.onDidDispose(() => {
      this.extension.unregisterWebview(webviewView.webview);
      if (this.view === webviewView) this.view = null;
    }));
  }

  async reveal(): Promise<void> {
    await vscode.commands.executeCommand(`${VIEW_ID}.focus`);
  }
}

class ExtensionController implements vscode.Disposable {
  readonly manager: AgentManager;
  readonly webviews = new Set<vscode.Webview>();
  private readonly disposables: vscode.Disposable[] = [];
  private centerPanel: vscode.WebviewPanel | null = null;
  private statusBar: vscode.StatusBarItem;
  private pendingActions: string[] = [];
  private provider: AgentViewProvider;
  private editorsTimer: NodeJS.Timeout | null = null;

  constructor(readonly extensionUri: vscode.Uri) {
    this.manager = new AgentManager((event, payload) => {
      void this.broadcast(event, payload);
      if (event === 'agent://status') this.updateStatusBar(payload as AgentStatus);
    });
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 100);
    this.statusBar.command = 'mrcodeAgent.openView';
    this.statusBar.show();
    this.updateStatusBar(this.manager.getStatus());
    this.provider = new AgentViewProvider(this);
  }

  activate(context: vscode.ExtensionContext): void {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(VIEW_ID, this.provider, {
        webviewOptions: { retainContextWhenHidden: true },
      })
    );

    const commands: Array<[string, (...args: any[]) => any]> = [
      ['mrcodeAgent.openView', async () => this.provider.reveal()],
      ['mrcodeAgent.openCenter', async () => this.openCenter('overview')],
      ['mrcodeAgent.newSession', () => this.dispatchAction('new-session')],
      ['mrcodeAgent.abortRun', () => this.dispatchAction('abort')],
      ['mrcodeAgent.toggleMode', () => this.dispatchAction('toggle-mode')],
      ['mrcodeAgent.refresh', () => this.dispatchAction('refresh')],
      ['mrcodeAgent.startServer', async () => this.startServerFromCommand()],
      ['mrcodeAgent.stopServer', async () => this.stopServerFromCommand()],
    ];
    for (const [id, handler] of commands) {
      this.disposables.push(vscode.commands.registerCommand(id, handler));
    }

    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mrcodeAgent')) {
          void this.broadcast('host/config', this.getHostConfig());
        }
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.broadcast('host/config', this.getHostConfig());
      }),
      vscode.workspace.onDidOpenTextDocument(() => this.scheduleEditorsSync()),
      vscode.workspace.onDidCloseTextDocument(() => this.scheduleEditorsSync()),
      vscode.workspace.onDidChangeTextDocument(() => this.scheduleEditorsSync()),
      vscode.window.onDidChangeActiveTextEditor(() => this.scheduleEditorsSync())
    );

    context.subscriptions.push(this);
    this.scheduleEditorsSync();
  }

  dispose(): void {
    if (this.editorsTimer) clearTimeout(this.editorsTimer);
    this.centerPanel?.dispose();
    this.statusBar.dispose();
    for (const disposable of this.disposables.splice(0)) {
      disposable.dispose();
    }
    void this.manager.shutdown();
  }

  getHostConfig(): HostConfig {
    return readHostConfig();
  }

  registerWebview(webview: vscode.Webview, onDispose?: vscode.Disposable): void {
    this.webviews.add(webview);
    const subscription = webview.onDidReceiveMessage((message) =>
      this.handleMessage(webview, message)
    );
    const cleanup = () => {
      subscription.dispose();
      onDispose?.dispose();
      this.unregisterWebview(webview);
    };
    this.disposables.push({
      dispose: () => {
        cleanup();
      },
    });
  }

  unregisterWebview(webview: vscode.Webview): void {
    this.webviews.delete(webview);
  }

  private async broadcast(event: string, payload: unknown): Promise<void> {
    for (const webview of Array.from(this.webviews)) {
      try {
        await webview.postMessage({ type: 'event', event, payload });
      } catch {
        // Webview may have been disposed.
      }
    }
  }

  private async dispatchAction(action: string): Promise<void> {
    if (this.webviews.size === 0) {
      this.pendingActions.push(action);
      await this.provider.reveal();
      return;
    }
    await this.broadcast('host/action', { action });
  }

  private flushPendingActions(): void {
    if (this.webviews.size === 0 || this.pendingActions.length === 0) return;
    const actions = this.pendingActions.splice(0);
    for (const action of actions) {
      void this.broadcast('host/action', { action });
    }
  }

  private findCenterPanelWebview(): vscode.Webview | null {
    return this.centerPanel?.webview ?? null;
  }

  async openCenter(tab = 'overview'): Promise<void> {
    if (this.centerPanel) {
      this.centerPanel.reveal(vscode.ViewColumn.Active);
      const webview = this.findCenterPanelWebview();
      if (webview) {
        void webview.postMessage({ type: 'event', event: 'host/center-tab', payload: { tab } });
      }
      return;
    }
    const panel = vscode.window.createWebviewPanel(
      CENTER_VIEW_ID,
      'OpenCode Center',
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
    panel.iconPath = vscode.Uri.joinPath(this.extensionUri, 'media', 'icon.png');
    this.centerPanel = panel;
    panel.webview.html = getWebviewHtml(
      panel.webview,
      this.extensionUri,
      { kind: 'center', tab },
      this.getHostConfig()
    );
    this.registerWebview(panel.webview);
    panel.onDidDispose(() => {
      this.unregisterWebview(panel.webview);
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

  private scheduleEditorsSync(): void {
    if (this.editorsTimer) clearTimeout(this.editorsTimer);
    this.editorsTimer = setTimeout(() => {
      this.editorsTimer = null;
      void this.broadcast('host/editors', this.getEditorsState());
    }, 150);
  }

  private getEditorsState(): { dirtyPaths: string[]; openPaths: string[] } {
    const dirtyPaths: string[] = [];
    const openPaths: string[] = [];
    for (const document of vscode.workspace.textDocuments) {
      if (document.uri.scheme !== 'file') continue;
      const path = document.uri.fsPath;
      openPaths.push(path);
      if (document.isDirty) dirtyPaths.push(path);
    }
    return { dirtyPaths, openPaths };
  }

  private deps(): HostDeps {
    return {
      manager: this.manager,
      get workspaceRoot() {
        return currentWorkspaceRoot();
      },
      getBinaryPath: () => this.getHostConfig().binaryPath,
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
        await vscode.commands.executeCommand(
          'workbench.action.openSettings',
          '@ext:mrcode.mrcode-agent'
        );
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

  private updateStatusBar(status: AgentStatus): void {
    const label =
      status.state === 'ready'
        ? 'Agent'
        : status.state === 'starting'
          ? 'Agent: Starting'
          : status.state === 'error'
            ? 'Agent: Error'
            : 'Agent: Stopped';
    this.statusBar.text = `$(robot) ${label}`;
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
