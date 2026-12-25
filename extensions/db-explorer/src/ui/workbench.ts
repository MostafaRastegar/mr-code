import * as vscode from 'vscode';
import type { OpenWorkbenchRequest } from '../../shared/types';
import type { ProfileStore } from '../connection/profiles';
import { RpcChannel, type RpcHandlers, type RpcHub } from '../rpc';
import type { WorkbenchOpener } from '../router';
import { buildWebviewHtml } from './html';

interface PanelEntry {
  panel: vscode.WebviewPanel;
  channel: RpcChannel;
  ready: boolean;
  pending: Array<{ event: string; payload?: unknown }>;
}

export class WorkbenchManager implements WorkbenchOpener {
  private panels = new Map<string, PanelEntry>();
  private handlers: RpcHandlers = {};

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly hub: RpcHub,
    private readonly profiles: ProfileStore
  ) {}

  setHandlers(handlers: RpcHandlers): void {
    this.handlers = handlers;
  }

  private panelHandlers(profileId: string): RpcHandlers {
    return {
      ...this.handlers,
      'workbench.ready': () => {
        const entry = this.panels.get(profileId);
        if (entry) {
          entry.ready = true;
          const queued = entry.pending.splice(0);
          for (const item of queued) entry.channel.send(item.event, item.payload);
        }
        return true;
      },
    };
  }

  private dispatch(request: OpenWorkbenchRequest): void {
    const entry = this.panels.get(request.profileId);
    if (!entry) return;
    const queue = (event: string, payload?: unknown) => {
      if (entry.ready) entry.channel.send(event, payload);
      else entry.pending.push({ event, payload });
    };
    if (request.table) {
      queue('open-table', {
        database: request.database,
        schema: request.schema,
        table: request.table,
        objectType: request.objectType,
      });
      return;
    }
    if (request.tab) {
      queue('open-tab', {
        tab: request.tab,
        sql: request.sql,
        database: request.database,
        schema: request.schema,
      });
    }
  }

  async open(request: OpenWorkbenchRequest): Promise<void> {
    let entry = this.panels.get(request.profileId);
    if (!entry) {
      const profile = this.profiles.getStored(request.profileId);
      if (!profile) throw new Error('Connection profile not found');
      const panel = vscode.window.createWebviewPanel(
        'dbExplorer.workbench',
        `Database: ${profile.name}`,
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
      const channel = new RpcChannel(panel.webview, this.panelHandlers(request.profileId), this.hub);
      entry = { panel, channel, ready: false, pending: [] };
      this.panels.set(request.profileId, entry);
      panel.onDidDispose(() => {
        channel.dispose();
        this.panels.delete(request.profileId);
      });
      panel.webview.html = buildWebviewHtml(panel.webview, this.extensionUri, 'workbench', {
        'data-profile-id': request.profileId,
      });
    } else {
      entry.panel.reveal(vscode.ViewColumn.Active);
    }
    this.dispatch(request);
  }
}
