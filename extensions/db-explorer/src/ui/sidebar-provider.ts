import * as vscode from 'vscode';
import { RpcChannel, type RpcHandlers, type RpcHub } from '../rpc';
import { buildWebviewHtml } from './html';

interface PendingEvent {
  event: string;
  payload?: unknown;
}

export class SidebarProvider implements vscode.WebviewViewProvider {
  private view: vscode.WebviewView | null = null;
  private channel: RpcChannel | null = null;
  private ready = false;
  private pending: PendingEvent[] = [];

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly hub: RpcHub,
    private readonly handlers: RpcHandlers
  ) {}

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    this.ready = false;
    this.channel?.dispose();
    this.channel = null;
    view.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extensionUri, 'media'),
      ],
    };
    const handlers: RpcHandlers = {
      ...this.handlers,
      'sidebar.ready': () => {
        this.ready = true;
        this.flush();
        return true;
      },
    };
    this.channel = new RpcChannel(view.webview, handlers, this.hub);
    view.webview.html = buildWebviewHtml(view.webview, this.extensionUri, 'sidebar');
    view.onDidDispose(() => {
      this.channel?.dispose();
      this.channel = null;
      this.view = null;
      this.ready = false;
    });
  }

  post(event: string, payload?: unknown): void {
    if (this.channel && this.ready) {
      this.channel.send(event, payload);
    } else {
      this.pending.push({ event, payload });
    }
  }

  private flush(): void {
    const queued = this.pending.splice(0);
    for (const item of queued) this.channel?.send(item.event, item.payload);
  }
}
