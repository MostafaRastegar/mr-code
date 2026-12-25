import * as vscode from 'vscode';
import { ProfileStore } from './connection/profiles';
import { RpcHub } from './rpc';
import { createHandlers } from './router';
import { QueryStore } from './session/queries-store';
import { SessionManager } from './session/session-manager';
import { SidebarProvider } from './ui/sidebar-provider';
import { WorkbenchManager } from './ui/workbench';

export function activate(context: vscode.ExtensionContext): void {
  const hub = new RpcHub();
  const profiles = new ProfileStore(context);
  const queries = new QueryStore(context);
  const sessions = new SessionManager(profiles, (event, payload) => hub.broadcast(event, payload));
  const workbench = new WorkbenchManager(context.extensionUri, hub, profiles);
  const handlers = createHandlers({ profiles, sessions, queries, hub, workbench });
  workbench.setHandlers(handlers);
  const sidebar = new SidebarProvider(context.extensionUri, hub, handlers);

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('dbExplorer.explorer', sidebar, {
      webviewOptions: { retainContextWhenHidden: true },
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('dbExplorer.addConnection', () => {
      try {
        void vscode.commands.executeCommand('dbExplorer.explorer.focus');
      } catch {
        // view focus is optional and not available in every host
      }
      sidebar.post('add-profile');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('dbExplorer.refresh', () => {
      sidebar.post('refresh');
    })
  );

  context.subscriptions.push(
    vscode.commands.registerCommand('dbExplorer.openWorkbench', async () => {
      const list = await profiles.list();
      if (list.length === 0) {
        sidebar.post('add-profile');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        list.map((profile) => ({
          label: profile.name,
          description: `${profile.engine}${profile.readOnly ? ' · read-only' : ''}`,
          detail: profile.engine === 'sqlite' ? profile.filePath : `${profile.host || 'localhost'}${profile.port ? `:${profile.port}` : ''}${profile.database ? `/${profile.database}` : ''}`,
          profileId: profile.id,
        })),
        { placeHolder: 'Select a database connection' }
      );
      if (!picked) return;
      try {
        const alreadyConnected = sessions.isConnected(picked.profileId);
        if (!alreadyConnected) await sessions.connect(picked.profileId);
        await workbench.open({ profileId: picked.profileId });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        void vscode.window.showErrorMessage(`Database connection failed: ${message}`);
      }
    })
  );

  context.subscriptions.push({
    dispose: () => {
      void sessions.closeAll();
    },
  });
}

export function deactivate(): void {
}
