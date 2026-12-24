import { randomBytes } from 'node:crypto';
import * as vscode from 'vscode';
import type { ContainerController } from '../actions';
import { errorMessage } from '../util';

interface RequestMessage {
  type: 'request';
  id: number;
  method: string;
  args?: Record<string, unknown>;
}

function nonceValue(): string {
  return randomBytes(16).toString('base64');
}

function argsRecord(message: RequestMessage): Record<string, any> {
  return message.args && typeof message.args === 'object' ? (message.args as Record<string, any>) : {};
}

export class ContainerExplorerProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private refreshQueued = false;

  constructor(
    private readonly controller: ContainerController,
    private readonly extensionUri: vscode.Uri
  ) {}

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.view = webviewView;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extensionUri, 'media'),
      ],
    };
    const subscriptions: vscode.Disposable[] = [];
    subscriptions.push(
      webviewView.webview.onDidReceiveMessage((message) => {
        void this.handleMessage(message);
      })
    );
    subscriptions.push(
      webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          this.startAutoRefresh();
          this.scheduleSnapshot();
        } else {
          this.stopAutoRefresh();
        }
      })
    );
    webviewView.onDidDispose(() => {
      for (const subscription of subscriptions.splice(0)) {
        try {
          subscription.dispose();
        } catch {
          // ignore
        }
      }
      this.stopAutoRefresh();
      if (this.view === webviewView) this.view = null;
    });
    webviewView.webview.html = this.buildHtml(webviewView.webview);
    this.startAutoRefresh();
    setTimeout(() => this.scheduleSnapshot(), 400);
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = nonceValue();
    const scriptUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js'));
    const styleUri = webview.asWebviewUri(vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.css'));
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
      `img-src ${webview.cspSource} data: https:`,
      `font-src ${webview.cspSource} data:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html>
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="Content-Security-Policy" content="${csp}" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <link rel="stylesheet" href="${styleUri}" />
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${scriptUri}"></script>
</body>
</html>`;
  }

  private startAutoRefresh(): void {
    this.stopAutoRefresh();
    let enabled = true;
    let interval = 8000;
    try {
      const config = vscode.workspace.getConfiguration('containers');
      enabled = config.get<boolean>('autoRefresh', true);
      interval = Math.max(2000, config.get<number>('autoRefreshInterval', 8000) || 8000);
    } catch {
      // defaults
    }
    if (!enabled) return;
    this.timer = setInterval(() => {
      if (this.view?.visible !== false) this.scheduleSnapshot();
    }, interval);
  }

  private stopAutoRefresh(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  scheduleSnapshot(): void {
    if (!this.view) return;
    if (this.refreshing) {
      this.refreshQueued = true;
      return;
    }
    this.refreshing = true;
    void this.controller
      .getSnapshot()
      .then((snapshot) => {
        this.post({ type: 'event', event: 'snapshot', payload: snapshot });
      })
      .catch(() => {})
      .finally(() => {
        this.refreshing = false;
        if (this.refreshQueued) {
          this.refreshQueued = false;
          this.scheduleSnapshot();
        }
      });
  }

  private post(message: unknown): void {
    const view = this.view;
    if (!view) return;
    void Promise.resolve(view.webview.postMessage(message)).catch(() => {});
  }

  notify(kind: 'info' | 'success' | 'warning' | 'error', message: string): void {
    this.post({ type: 'event', event: 'toast', payload: { kind, message } });
  }

  private async handleMessage(raw: unknown): Promise<void> {
    if (!raw || typeof raw !== 'object') return;
    const message = raw as Record<string, any>;
    if (message.type === 'ready') {
      this.scheduleSnapshot();
      return;
    }
    if (message.type === 'request') {
      const request = message as RequestMessage;
      const args = argsRecord(request);
      try {
        const result = await this.dispatch(request.method, args);
        this.post({ type: 'response', id: request.id, result });
        if (!['getSnapshot', 'refresh', 'composeServices', 'searchHub', 'hubTags', 'acrRepositories', 'acrTags', 'listAzureApps'].includes(request.method)) {
          setTimeout(() => this.scheduleSnapshot(), 250);
        }
      } catch (error) {
        this.post({ type: 'response', id: request.id, error: errorMessage(error) });
      }
    }
  }

  private async dispatch(method: string, args: Record<string, any>): Promise<unknown> {
    const controller = this.controller;
    switch (method) {
      case 'getSnapshot':
      case 'refresh':
        return controller.getSnapshot();
      case 'containerAction':
        await controller.containerAction(String(args.id), args.action, args.name ? String(args.name) : undefined);
        return { ok: true };
      case 'containerLogs':
        await controller.openLogsForContainer(String(args.id), String(args.name ?? args.id));
        return { ok: true };
      case 'containerExec':
        await controller.execShell({
          id: String(args.id),
          name: String(args.name ?? args.id),
          state: String(args.state ?? ''),
        });
        return { ok: true };
      case 'runContainer': {
        const options = args.options && typeof args.options === 'object' ? args.options : {};
        await controller.runContainer(options);
        return { ok: true };
      }
      case 'inspect':
        await controller.inspect(args.kind, String(args.id), String(args.title ?? args.id));
        return { ok: true };
      case 'openPort':
        controller.openPort(Number(args.port), args.mode === 'external' ? 'external' : 'integrated');
        return { ok: true };
      case 'imagePull':
        await controller.pull(String(args.ref));
        return { ok: true };
      case 'imagePush':
        await controller.push(String(args.ref));
        return { ok: true };
      case 'imageRemove':
        await controller.removeImage(String(args.ref), args.force !== false);
        return { ok: true };
      case 'imageTag':
        await controller.tag(String(args.source), String(args.target));
        return { ok: true };
      case 'imageBuild': {
        const tag = String(args.tag ?? '').trim();
        if (!tag) throw new Error('A tag is required to build an image.');
        await controller.build({
          tag,
          dockerfile: args.dockerfile ? String(args.dockerfile) : undefined,
          context: args.context ? String(args.context) : undefined,
        });
        return { ok: true };
      }
      case 'prune':
        await controller.prune(args.scope, {
          all: args.all === true,
          volumes: args.volumes === true,
        });
        return { ok: true };
      case 'volumeCreate':
        await controller.lnVolumeCreate(String(args.name), args.driver ? String(args.driver) : undefined);
        return { ok: true };
      case 'volumeRemove':
        await controller.lnVolumeRemove(String(args.name), args.force === true);
        return { ok: true };
      case 'networkCreate':
        await controller.networkCreate(String(args.name), args.driver ? String(args.driver) : undefined);
        return { ok: true };
      case 'networkRemove':
        await controller.networkRemove(String(args.name));
        return { ok: true };
      case 'composeAction': {
        const action = String(args.action);
        if (!['up', 'down', 'start', 'stop', 'restart', 'ps', 'logs'].includes(action)) {
          throw new Error(`Unsupported Compose action: ${action}`);
        }
        const services = Array.isArray(args.services) ? args.services.map(String) : [];
        await controller.composeAction(
          String(args.project),
          Array.isArray(args.configFiles) ? args.configFiles.map(String) : [],
          action as 'up' | 'down' | 'start' | 'stop' | 'restart' | 'ps' | 'logs',
          services
        );
        return { ok: true };
      }
      case 'composeServices':
        return controller.composeServices(Array.isArray(args.configFiles) ? args.configFiles.map(String) : []);
      case 'searchHub':
        return controller.searchHub(String(args.query ?? ''));
      case 'hubTags':
        return controller.hubTags(String(args.image ?? ''));
      case 'acrRepositories':
        return controller.acrRepositories(String(args.registry ?? ''));
      case 'acrTags':
        return controller.acrTags(String(args.registry ?? ''), String(args.repository ?? ''));
      case 'registryLogin':
        await controller.login(
          String(args.registry),
          String(args.provider ?? 'generic'),
          String(args.username ?? ''),
          String(args.password ?? '')
        );
        return { ok: true };
      case 'registryLogout':
        await controller.logout(String(args.registry));
        return { ok: true };
      case 'registryDelete':
        await controller.deleteRemote(
          args.provider,
          String(args.registry ?? ''),
          String(args.image ?? ''),
          args.username ? { username: String(args.username), password: String(args.password ?? '') } : undefined
        );
        return { ok: true };
      case 'listAzureApps':
        return controller.listAzureApps();
      case 'deployToAzure':
        await controller.deployToAzure(String(args.image), args.app);
        return { ok: true };
      case 'runAzureCli':
        await controller.runAzureCli();
        return { ok: true };
      case 'addDockerFiles':
        await vscode.commands.executeCommand('containers.addDockerFiles');
        return { ok: true };
      case 'openSettings':
        await vscode.commands.executeCommand('workbench.action.openSettings', 'containers');
        return { ok: true };
      default:
        throw new Error(`Unknown request method: ${method}`);
    }
  }
}
