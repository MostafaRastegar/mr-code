import { randomBytes } from 'node:crypto';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  CommitInfo,
  SidebarHostMessage,
  SidebarMessage,
  SidebarSnapshot,
} from '../shared/types';
import {
  checkoutBranch,
  commitChanges,
  discardAll,
  discardFile,
  fetchRepo,
  getBranches,
  getCurrentBranch,
  getLog,
  getRemotes,
  getRepoRoot,
  getStatus,
  getTags,
  getWorkspaceRoot,
  GitError,
  pullRepo,
  pushRepo,
  stageAll,
  stageFile,
  unstageAll,
  unstageFile,
} from './git';
import type { InlineBlameController } from './inlineBlame';
import type { GitHistoryController } from './panel';

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nonceValue(): string {
  return randomBytes(16).toString('base64');
}

export class SidebarProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | null = null;
  private timer: ReturnType<typeof setInterval> | null = null;
  private refreshing = false;
  private refreshQueued = false;
  private webviewReady = false;
  private viewSubscriptions: vscode.Disposable[] = [];
  private readonly disposables: vscode.Disposable[] = [];
  private disposed = false;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly controller: GitHistoryController,
    private readonly inlineBlame: InlineBlameController,
    private readonly output: vscode.OutputChannel
  ) {
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('git-history.autoRefresh') ||
          event.affectsConfiguration('git-history.autoRefreshInterval')
        ) {
          if (this.view) {
            this.startAutoRefresh();
          }
        }
      })
    );
  }

  resolveWebviewView(webviewView: vscode.WebviewView): void {
    this.disposeView();
    this.view = webviewView;
    this.webviewReady = false;
    webviewView.webview.options = {
      enableScripts: true,
      localResourceRoots: [
        vscode.Uri.joinPath(this.extensionUri, 'dist'),
        vscode.Uri.joinPath(this.extensionUri, 'media'),
      ],
    };
    this.viewSubscriptions.push(
      webviewView.webview.onDidReceiveMessage((message: unknown) => {
        void this.handleMessage(message).catch((error) => {
          this.output.appendLine(`[sidebar:message] ${errorMessage(error)}`);
        });
      }),
      webviewView.onDidChangeVisibility(() => {
        if (webviewView.visible) {
          this.startAutoRefresh();
          this.scheduleSnapshot();
        } else {
          this.stopAutoRefresh();
        }
      }),
      webviewView.onDidDispose(() => {
        if (this.view === webviewView) {
          this.disposeView();
        }
      })
    );
    webviewView.webview.html = this.buildHtml(webviewView.webview);
    this.startAutoRefresh();
    setTimeout(() => {
      if (this.view === webviewView) {
        this.scheduleSnapshot();
      }
    }, 400);
  }

  private disposeView(): void {
    this.stopAutoRefresh();
    for (const subscription of this.viewSubscriptions.splice(0)) {
      try {
        subscription.dispose();
      } catch {
        // ignore
      }
    }
    this.view = null;
    this.webviewReady = false;
  }

  private buildHtml(webview: vscode.Webview): string {
    const nonce = nonceValue();
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'sidebar.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'sidebar.css')
    );
    const csp = [
      "default-src 'none'",
      `style-src ${webview.cspSource} 'unsafe-inline'`,
      `script-src 'nonce-${nonce}'`,
      `img-src ${webview.cspSource} data: https:`,
      `font-src ${webview.cspSource} data:`,
    ].join('; ');
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<meta http-equiv="Content-Security-Policy" content="${csp}">
<link rel="stylesheet" href="${styleUri}">
<title>Git History</title>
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
    let interval = 10000;
    try {
      const config = vscode.workspace.getConfiguration('git-history');
      enabled = config.get<boolean>('autoRefresh', true);
      interval = Math.max(3000, config.get<number>('autoRefreshInterval', 10000) || 10000);
    } catch {
      // defaults
    }
    if (!enabled) {
      return;
    }
    this.timer = setInterval(() => {
      if (this.view?.visible !== false) {
        this.scheduleSnapshot();
      }
    }, interval);
  }

  private stopAutoRefresh(): void {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }

  scheduleSnapshot(): void {
    if (!this.view || this.disposed) {
      return;
    }
    if (this.refreshing) {
      this.refreshQueued = true;
      return;
    }
    this.refreshing = true;
    void this.buildSnapshot()
      .then((snapshot) => {
        if (this.webviewReady) {
          this.post({ type: 'snapshot', snapshot });
        }
      })
      .catch((error) => {
        this.output.appendLine(`[sidebar:snapshot] ${errorMessage(error)}`);
        if (this.webviewReady) {
          this.post({
            type: 'snapshot',
            snapshot: {
              available: false,
              commits: [],
              branches: [],
              tags: [],
              remotes: [],
              inlineBlame: this.inlineBlame.isEnabled(),
              currentLine: this.inlineBlame.getState(),
              error: errorMessage(error),
              generatedAt: Date.now(),
            },
          });
        }
      })
      .finally(() => {
        this.refreshing = false;
        if (this.refreshQueued) {
          this.refreshQueued = false;
          this.scheduleSnapshot();
        }
      });
  }

  private async buildSnapshot(): Promise<SidebarSnapshot> {
    const currentLine = this.inlineBlame.getState();
    const inlineBlame = this.inlineBlame.isEnabled();
    const empty = (error: string): SidebarSnapshot => ({
      available: false,
      commits: [],
      branches: [],
      tags: [],
      remotes: [],
      inlineBlame,
      currentLine,
      error,
      generatedAt: Date.now(),
    });
    const workspaceRoot = getWorkspaceRoot();
    if (!workspaceRoot) {
      return empty('Open a folder to view Git History');
    }
    let root: string;
    try {
      root = await getRepoRoot(workspaceRoot);
    } catch (error) {
      return empty(errorMessage(error));
    }
    const [status, log, branches, tags, remotes] = await Promise.all([
      getStatus(root),
      getLog(root, { limit: 12, all: false }),
      getBranches(root),
      getTags(root).catch(() => []),
      getRemotes(root).catch(() => []),
    ]);
    return {
      available: true,
      repoRoot: root,
      repoName: path.basename(root),
      status,
      commits: log.commits,
      branches,
      tags: tags.slice(0, 12),
      remotes,
      inlineBlame,
      currentLine,
      generatedAt: Date.now(),
    };
  }

  private post(message: SidebarHostMessage): void {
    const view = this.view;
    if (!view) {
      return;
    }
    void Promise.resolve(view.webview.postMessage(message)).catch(() => {
      // ignore
    });
  }

  notify(kind: 'info' | 'error', message: string): void {
    if (this.webviewReady) {
      this.post({ type: 'toast', kind, message });
    }
  }

  private async requireRoot(): Promise<string> {
    const workspaceRoot = getWorkspaceRoot();
    if (!workspaceRoot) {
      throw new GitError('Open a folder to use Git');
    }
    return getRepoRoot(workspaceRoot);
  }

  private async refreshAll(): Promise<void> {
    this.inlineBlame.invalidate();
    await this.controller.onRepositoryChanged();
    this.scheduleSnapshot();
  }

  private async confirm(message: string, actionLabel: string): Promise<boolean> {
    const result = await vscode.window.showWarningMessage(message, actionLabel, 'Cancel');
    return result === actionLabel;
  }

  private async reportAction(action: () => Promise<void>, success?: string): Promise<void> {
    try {
      await action();
      if (success) {
        this.notify('info', success);
      }
      await this.refreshAll();
    } catch (error) {
      const text = errorMessage(error);
      this.output.appendLine(`[sidebar:action] ${text}`);
      this.notify('error', text);
    }
  }

  private async handleMessage(raw: unknown): Promise<void> {
    if (!raw || typeof raw !== 'object') {
      return;
    }
    const message = raw as SidebarMessage;
    switch (message.type) {
      case 'ready':
        this.webviewReady = true;
        this.scheduleSnapshot();
        return;
      case 'refresh':
        await this.refreshAll();
        return;
      case 'view':
        await this.handleView(message.view);
        this.scheduleSnapshot();
        return;
      case 'commit':
        await this.controller.viewHistoryAt(message.hash);
        this.scheduleSnapshot();
        return;
      case 'stage':
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await stageFile(root, message.file);
        });
        return;
      case 'unstage':
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await unstageFile(root, message.file);
        });
        return;
      case 'discard': {
        const label = message.untracked ? 'Delete file' : 'Discard changes';
        if (!(await this.confirm(`Discard changes in ${message.file}?`, label))) {
          return;
        }
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await discardFile(root, message.file, message.untracked === true);
        });
        return;
      }
      case 'discardAll': {
        if (
          !(await this.confirm(
            'Discard all changes? This reverts tracked files and removes untracked files.',
            'Discard All'
          ))
        ) {
          return;
        }
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await discardAll(root);
        });
        return;
      }
      case 'stageAll':
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await stageAll(root);
        });
        return;
      case 'unstageAll':
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await unstageAll(root);
        });
        return;
      case 'commitChanges': {
        const text = typeof message.message === 'string' ? message.message.trim() : '';
        if (!text) {
          this.notify('error', 'Commit message is required');
          return;
        }
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          await commitChanges(root, text, message.stageAll === true);
        });
        if (this.webviewReady && this.view) {
          this.post({ type: 'committed' });
        }
        return;
      }
      case 'checkout': {
        const branch = typeof message.branch === 'string' ? message.branch.trim() : '';
        if (!branch) {
          return;
        }
        if (!(await this.confirm(`Checkout branch ${branch}?`, 'Checkout'))) {
          return;
        }
        await this.reportAction(
          async () => {
            const root = await this.requireRoot();
            await checkoutBranch(root, branch);
            this.output.appendLine(`[sidebar] checkout ${branch}`);
          },
          `Checked out ${branch}`
        );
        return;
      }
      case 'sync': {
        if (message.action === 'pull' && !(await this.confirm('Pull changes from the remote?', 'Pull'))) {
          return;
        }
        if (message.action === 'push' && !(await this.confirm('Push commits to the remote?', 'Push'))) {
          return;
        }
        await this.reportAction(async () => {
          const root = await this.requireRoot();
          if (message.action === 'fetch') {
            await fetchRepo(root);
          } else if (message.action === 'pull') {
            await pullRepo(root);
          } else {
            await pushRepo(root);
          }
          this.output.appendLine(`[sidebar] ${message.action}`);
        });
        return;
      }
      case 'toggleInlineBlame': {
        const enabled = await this.inlineBlame.toggle();
        this.notify('info', `Inline blame ${enabled ? 'enabled' : 'disabled'}`);
        this.scheduleSnapshot();
        return;
      }
      case 'command':
        await this.handleCommand(message.command);
        this.scheduleSnapshot();
        return;
      case 'openFile':
        await this.openFile(message.file);
        return;
    }
  }

  private async handleView(view: SidebarMessage & { type: 'view' } extends infer T ? T extends { type: 'view'; view: infer V } ? V : never : never): Promise<void> {
    switch (view) {
      case 'history':
        await this.controller.viewHistory();
        return;
      case 'fileHistory':
        await this.controller.viewFileHistory();
        return;
      case 'lineHistory':
        await this.controller.viewLineHistory();
        return;
      case 'authorHistory':
        await this.controller.viewAuthorHistory();
        return;
      case 'compareBranches':
        await this.controller.compareBranches();
        return;
      case 'compareCommits':
        await this.controller.compareCommits();
        return;
      case 'compareFiles':
        await this.controller.compareFiles();
        return;
    }
  }

  private async handleCommand(command: string): Promise<void> {
    try {
      switch (command) {
        case 'git.createBranch':
          await this.controller.createBranchCommand();
          return;
        case 'git.createTag':
          await this.controller.createTagCommand();
          return;
        case 'git.mergeBranch':
          await this.controller.mergeCommand();
          return;
        case 'git.rebaseBranch':
          await this.controller.rebaseCommand();
          return;
        case 'git.cherryPickCommit':
          await this.controller.cherryPickCommand();
          return;
        case 'git.revertCommit':
          await this.controller.revertCommand();
          return;
        case 'git.resetCommit':
          await this.controller.resetCommand();
          return;
        default:
          return;
      }
    } catch (error) {
      this.notify('error', errorMessage(error));
    }
    await this.refreshAll();
  }

  private async openFile(file: string): Promise<void> {
    try {
      const root = await this.requireRoot();
      const normalized = file.replace(/\\/g, '/');
      if (!normalized || normalized.startsWith('/') || normalized.split('/').includes('..')) {
        throw new GitError(`Invalid file path: ${file}`);
      }
      const target = path.join(root, ...normalized.split('/'));
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
      await vscode.window.showTextDocument(document, { preview: true });
    } catch (error) {
      this.notify('error', errorMessage(error));
    }
  }

  dispose(): void {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.disposeView();
    for (const disposable of this.disposables.splice(0)) {
      try {
        disposable.dispose();
      } catch {
        // ignore
      }
    }
  }
}
