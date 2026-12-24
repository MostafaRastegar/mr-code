import { randomBytes } from 'node:crypto';
import { promises as fs } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import * as vscode from 'vscode';
import type {
  BlameInfo,
  CommitDetails,
  CommitInfo,
  FileChange,
  GitAction,
  HistoryPayload,
  HostMessage,
  WebviewMessage,
} from '../shared/types';
import { EMPTY_TREE, WORKTREE } from '../shared/types';
import {
  cherryPick,
  checkoutBranch,
  createBranch,
  createTag,
  getBlameForLine,
  getBranches,
  getCommitDetails,
  getCommitInfo,
  getComparePayload,
  getCurrentBranch,
  getDiff,
  getDiffFiles,
  getFileAtRevision,
  getLineHistory,
  getLog,
  getRepoRoot,
  getWorkspaceRoot,
  GitError,
  mergeBranch,
  rebaseBranch,
  resetCommit,
  revertCommit,
  toRepoRelative,
  type BranchInfo,
} from './git';

type ViewState =
  | { mode: 'log'; all: boolean; focusHash?: string }
  | { mode: 'file'; file: string; absoluteFile: string }
  | { mode: 'line'; file: string; absoluteFile: string; line: number }
  | { mode: 'author'; author: string; all: boolean }
  | { mode: 'compare'; left: string; right: string };

interface PendingDiff {
  left: string;
  right: string;
  file: string;
}

const TEMP_DIR = path.join(os.tmpdir(), 'mrcode-git-history');

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function shortRef(ref: string): string {
  if (ref === WORKTREE) {
    return 'Working Tree';
  }
  if (ref === EMPTY_TREE) {
    return '∅';
  }
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    return ref.slice(0, 7);
  }
  return ref;
}

function shortDate(iso: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso.slice(0, 10);
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function statusLabel(status: string | undefined): string {
  if (!status) {
    return 'M';
  }
  return status.charAt(0).toUpperCase();
}

interface PanelSession {
  panel: vscode.WebviewPanel;
  state: ViewState;
  webviewReady: boolean;
  requestToken: number;
  detailsCache: Map<string, CommitDetails>;
  pendingDiff: PendingDiff | null;
  disposables: vscode.Disposable[];
}

export class GitHistoryController implements vscode.Disposable {
  private sessions = new Set<PanelSession>();
  private root: string | null = null;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly output: vscode.OutputChannel
  ) {}

  dispose(): void {
    for (const session of Array.from(this.sessions)) {
      try {
        session.panel.dispose();
      } catch {
        // ignore
      }
    }
    this.sessions.clear();
  }

  private disposeSession(session: PanelSession): void {
    for (const disposable of session.disposables.splice(0)) {
      try {
        disposable.dispose();
      } catch {
        // ignore
      }
    }
    session.webviewReady = false;
    session.detailsCache.clear();
    session.pendingDiff = null;
    this.sessions.delete(session);
  }

  private defaultAllBranches(): boolean {
    return vscode.workspace
      .getConfiguration('git-history')
      .get<boolean>('allBranches', false);
  }

  private maxEntries(): number {
    const configured = vscode.workspace
      .getConfiguration('git-history')
      .get<number>('maxEntries', 200);
    if (!Number.isFinite(configured) || configured < 1) {
      return 200;
    }
    return Math.min(Math.floor(configured), 5000);
  }

  private async resolveRoot(): Promise<string> {
    const workspaceRoot = getWorkspaceRoot();
    if (!workspaceRoot) {
      throw new GitError('Open a folder to view git history');
    }
    return getRepoRoot(workspaceRoot);
  }

  private async requireRoot(showError = true): Promise<string | null> {
    try {
      const root = await this.resolveRoot();
      this.root = root;
      return root;
    } catch (error) {
      if (showError) {
        void vscode.window.showErrorMessage(`Git History: ${errorMessage(error)}`);
      }
      return null;
    }
  }

  private createPanel(state: ViewState): PanelSession {
    const panel = vscode.window.createWebviewPanel(
      'git-history.panel',
      this.titleFor(state),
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
    const session: PanelSession = {
      panel,
      state,
      webviewReady: false,
      requestToken: 0,
      detailsCache: new Map<string, CommitDetails>(),
      pendingDiff: null,
      disposables: [],
    };
    this.sessions.add(session);
    panel.webview.html = this.getHtml(panel.webview);
    session.disposables.push(
      panel.webview.onDidReceiveMessage((message: WebviewMessage) => {
        void this.handleMessage(session, message).catch((error) => {
          this.output.appendLine(`[message] ${errorMessage(error)}`);
        });
      }),
      panel.onDidDispose(() => {
        this.disposeSession(session);
      })
    );
    return session;
  }

  private getHtml(webview: vscode.Webview): string {
    const nonce = randomBytes(16).toString('base64');
    const scriptUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'dist', 'webview.js')
    );
    const styleUri = webview.asWebviewUri(
      vscode.Uri.joinPath(this.extensionUri, 'media', 'webview.css')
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

  private async showState(
    state: ViewState,
    pendingDiff?: PendingDiff
  ): Promise<PanelSession | undefined> {
    const root = await this.requireRoot();
    if (!root) {
      return undefined;
    }
    const session = this.createPanel(state);
    if (pendingDiff) {
      session.pendingDiff = pendingDiff;
    }
    return session;
  }

  private setSessionState(session: PanelSession, state: ViewState): void {
    session.state = state;
    session.detailsCache.clear();
    session.panel.title = this.titleFor(state);
    void this.sendData(session);
  }

  private titleFor(state: ViewState): string {
    switch (state.mode) {
      case 'log':
        return 'Git History';
      case 'file':
        return `File History: ${path.basename(state.file)}`;
      case 'line':
        return `Line History: ${path.basename(state.file)}:${state.line}`;
      case 'author':
        return `Author History: ${state.author}`;
      case 'compare':
        return `Compare ${shortRef(state.left)} ↔ ${shortRef(state.right)}`;
    }
  }

  private async buildPayload(state: ViewState, root: string): Promise<HistoryPayload> {
    const limit = this.maxEntries();
    const currentBranch = await getCurrentBranch(root);
    const showAvatars = vscode.workspace
      .getConfiguration('git-history')
      .get<boolean>('showAvatars', true);
    const base = {
      repoRoot: root,
      repoName: path.basename(root),
      currentBranch,
      showAvatars,
      maxEntries: limit,
      allBranches: false,
    };

    if (state.mode === 'log') {
      const result = await getLog(root, { limit, all: state.all });
      return {
        ...base,
        mode: 'log',
        title: 'Git History',
        commits: result.commits,
        truncated: result.truncated,
        allBranches: state.all,
        focusHash: state.focusHash,
      };
    }

    if (state.mode === 'author') {
      const result = await getLog(root, { limit, author: state.author, all: state.all });
      return {
        ...base,
        mode: 'author',
        title: `Author History: ${state.author}`,
        commits: result.commits,
        truncated: result.truncated,
        allBranches: state.all,
        author: state.author,
      };
    }

    if (state.mode === 'file') {
      const result = await getLog(root, { limit, file: state.file });
      return {
        ...base,
        mode: 'file',
        title: `File History: ${state.file}`,
        commits: result.commits,
        truncated: result.truncated,
        file: state.file,
        absoluteFile: state.absoluteFile,
      };
    }

    if (state.mode === 'line') {
      const blame: BlameInfo = await getBlameForLine(root, state.file, state.line);
      const result = await getLineHistory(root, state.file, state.line, limit);
      return {
        ...base,
        mode: 'line',
        title: `Line History: ${state.file}:${state.line}`,
        commits: result.commits,
        truncated: result.truncated,
        file: state.file,
        absoluteFile: state.absoluteFile,
        line: state.line,
        blame,
      };
    }

    const comparison = await getComparePayload(root, state.left, state.right, limit);
    return {
      ...base,
      mode: 'compare',
      title: `Compare ${shortRef(state.left)} ↔ ${shortRef(state.right)}`,
      commits: comparison.commits,
      truncated: comparison.commits.length >= limit,
      comparison,
    };
  }

  private async sendData(session: PanelSession): Promise<void> {
    if (!this.sessions.has(session)) {
      return;
    }
    const token = ++session.requestToken;
    const root = this.root ?? (await this.requireRoot(false));
    if (!root || !this.sessions.has(session)) {
      return;
    }
    const state = session.state;
    try {
      const payload = await this.buildPayload(state, root);
      if (token !== session.requestToken || !this.sessions.has(session)) {
        return;
      }
      this.post(session, { type: 'data', payload });
      if (session.state.mode === 'log' && session.state.focusHash) {
        session.state = { ...session.state, focusHash: undefined };
      }
      if (session.pendingDiff) {
        const pending = session.pendingDiff;
        session.pendingDiff = null;
        const requestId = Math.floor(Math.random() * 1e9);
        await this.sendDiff(session, pending.left, pending.right, pending.file, requestId);
      }
    } catch (error) {
      if (token !== session.requestToken || !this.sessions.has(session)) {
        return;
      }
      this.output.appendLine(`[build] ${errorMessage(error)}`);
      this.post(session, { type: 'toast', kind: 'error', message: errorMessage(error) });
    }
  }

  private async sendDataAll(): Promise<void> {
    await Promise.all(Array.from(this.sessions).map((session) => this.sendData(session)));
  }

  private post(session: PanelSession, message: HostMessage): void {
    if (!this.sessions.has(session)) {
      return;
    }
    void Promise.resolve(session.panel.webview.postMessage(message)).catch(() => {
      // ignore
    });
  }

  private postToast(
    kind: 'info' | 'error',
    message: string,
    session?: PanelSession
  ): void {
    if (session && this.sessions.has(session)) {
      this.post(session, { type: 'toast', kind, message });
      return;
    }
    if (kind === 'error') {
      void vscode.window.showErrorMessage(`Git History: ${message}`);
    } else {
      void vscode.window.showInformationMessage(`Git History: ${message}`);
    }
  }

  private async handleMessage(
    session: PanelSession,
    message: WebviewMessage
  ): Promise<void> {
    if (!message || typeof message !== 'object' || !this.sessions.has(session)) {
      return;
    }
    switch (message.type) {
      case 'ready':
        session.webviewReady = true;
        await this.sendData(session);
        return;
      case 'refresh':
        session.detailsCache.clear();
        this.root = await this.requireRoot(false);
        await this.sendData(session);
        return;
      case 'selectCommit':
        await this.sendCommitDetails(session, message.hash);
        return;
      case 'showFileDiff':
        await this.handleShowFileDiff(session, message.hash, message.file, message.requestId);
        return;
      case 'showDiff':
        await this.sendDiff(session, message.left, message.right, message.file, message.requestId);
        return;
      case 'openFileAtCommit':
        await this.openFileAtCommit(session, message.hash, message.file);
        return;
      case 'action':
        await this.performAction(message.action, message.hash, message.arg, session);
        return;
      case 'compare':
        if (message.kind === 'branches') {
          await this.compareBranches();
        } else if (message.kind === 'commits') {
          await this.compareCommits();
        } else {
          await this.compareFiles();
        }
        return;
      case 'swapCompare':
        if (session.state.mode === 'compare') {
          const { left, right } = session.state;
          session.state = { mode: 'compare', left: right, right: left };
          session.detailsCache.clear();
          session.panel.title = this.titleFor(session.state);
          await this.sendData(session);
        }
        return;
      case 'view':
        if (message.view === 'log') {
          const all =
            session.state.mode === 'log' || session.state.mode === 'author'
              ? session.state.all
              : this.defaultAllBranches();
          this.setSessionState(session, { mode: 'log', all });
        } else if (message.view === 'file' && message.file) {
          const root = this.root ?? (await this.requireRoot());
          if (root) {
            this.setSessionState(session, {
              mode: 'file',
              file: message.file,
              absoluteFile: path.join(root, message.file),
            });
          }
        } else if (message.view === 'author' && message.author) {
          const all =
            session.state.mode === 'log' || session.state.mode === 'author'
              ? session.state.all
              : this.defaultAllBranches();
          this.setSessionState(session, { mode: 'author', author: message.author, all });
        }
        return;
      case 'setAllBranches':
        if (session.state.mode === 'log' || session.state.mode === 'author') {
          session.state = { ...session.state, all: message.value };
          await this.sendData(session);
        }
        return;
    }
  }

  private async sendCommitDetails(session: PanelSession, hash: string): Promise<void> {
    const root = this.root;
    if (!root) {
      return;
    }
    try {
      let details = session.detailsCache.get(hash);
      if (!details) {
        details = await getCommitDetails(root, hash);
        session.detailsCache.set(hash, details);
      }
      this.post(session, { type: 'details', hash, details });
    } catch (error) {
      this.post(session, { type: 'details', hash, error: errorMessage(error) });
    }
  }

  private async handleShowFileDiff(
    session: PanelSession,
    hash: string,
    file: string,
    requestId: number
  ): Promise<void> {
    const root = this.root;
    if (!root) {
      return;
    }
    try {
      const commit = await getCommitInfo(root, hash);
      const left = commit.parents[0] ?? EMPTY_TREE;
      await this.sendDiff(session, left, commit.hash, file, requestId);
    } catch (error) {
      this.post(session, {
        type: 'diff',
        requestId,
        file,
        leftLabel: 'parent',
        rightLabel: shortRef(hash),
        error: errorMessage(error),
      });
    }
  }

  private async sendDiff(
    session: PanelSession,
    left: string,
    right: string,
    file: string,
    requestId: number
  ): Promise<void> {
    const root = this.root;
    if (!root) {
      return;
    }
    const leftLabel = shortRef(left);
    const rightLabel = shortRef(right);
    try {
      const diff = await getDiff(root, left, right, file);
      this.post(session, { type: 'diff', requestId, file, leftLabel, rightLabel, diff });
    } catch (error) {
      this.post(session, {
        type: 'diff',
        requestId,
        file,
        leftLabel,
        rightLabel,
        error: errorMessage(error),
      });
    }
  }

  private async openFileAtCommit(
    session: PanelSession,
    hash: string,
    file: string
  ): Promise<void> {
    const root = this.root;
    if (!root) {
      return;
    }
    try {
      const content = await getFileAtRevision(root, hash, file);
      if (content.includes('\u0000')) {
        this.postToast('error', `Cannot display binary file: ${file}`, session);
        return;
      }
      await fs.mkdir(TEMP_DIR, { recursive: true });
      const extension = path.extname(file);
      const base = path.basename(file, extension).replace(/[^\w.-]+/g, '_') || 'file';
      const fileName = `${hash.slice(0, 7)}-${base}${extension}`;
      const target = path.join(TEMP_DIR, fileName);
      await fs.writeFile(target, content, 'utf8');
      const document = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
      await vscode.window.showTextDocument(document, { preview: true });
    } catch (error) {
      this.postToast('error', errorMessage(error), session);
    }
  }

  private async confirm(message: string, actionLabel: string): Promise<boolean> {
    const result = await vscode.window.showWarningMessage(message, actionLabel, 'Cancel');
    return result === actionLabel;
  }

  private formatFilesSummary(files: FileChange[]): string {
    const added = files.reduce((sum, file) => sum + (file.additions ?? 0), 0);
    const removed = files.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
    return `${files.length} file${files.length === 1 ? '' : 's'} changed, +${added} -${removed}`;
  }

  private async performAction(
    action: GitAction,
    hash?: string,
    arg?: string,
    session?: PanelSession
  ): Promise<boolean> {
    const root = this.root ?? (await this.requireRoot(false));
    if (!root) {
      return false;
    }
    const short = hash ? hash.slice(0, 7) : '';
    try {
      switch (action) {
        case 'cherryPick': {
          if (!hash) {
            return false;
          }
          if (!(await this.confirm(`Cherry-pick commit ${short}?`, 'Cherry-pick'))) {
            return false;
          }
          await cherryPick(root, hash);
          this.output.appendLine(`[action] cherry-pick ${hash}`);
          this.postToast('info', `Cherry-picked ${short}`, session);
          break;
        }
        case 'revert': {
          if (!hash) {
            return false;
          }
          if (!(await this.confirm(`Revert commit ${short}?`, 'Revert'))) {
            return false;
          }
          await revertCommit(root, hash);
          this.output.appendLine(`[action] revert ${hash}`);
          this.postToast('info', `Reverted ${short}`, session);
          break;
        }
        case 'resetSoft':
        case 'resetHard': {
          if (!hash) {
            return false;
          }
          const mode = action === 'resetHard' ? 'hard' : 'soft';
          const warning =
            mode === 'hard'
              ? `Reset --hard to ${short}? Uncommitted changes will be lost.`
              : `Reset --soft to ${short}?`;
          if (!(await this.confirm(warning, `Reset --${mode}`))) {
            return false;
          }
          await resetCommit(root, hash, mode);
          this.output.appendLine(`[action] reset --${mode} ${hash}`);
          this.postToast('info', `Reset (${mode}) to ${short}`, session);
          break;
        }
        case 'createBranch': {
          if (!hash) {
            return false;
          }
          const name = await vscode.window.showInputBox({
            prompt: `New branch name at ${short}`,
            placeHolder: 'feature/my-branch',
          });
          if (!name) {
            return false;
          }
          await createBranch(root, name, hash);
          this.output.appendLine(`[action] branch ${name} at ${hash}`);
          this.postToast('info', `Created branch ${name} at ${short}`, session);
          break;
        }
        case 'createTag': {
          if (!hash) {
            return false;
          }
          const name = await vscode.window.showInputBox({
            prompt: `New tag name at ${short}`,
            placeHolder: 'v1.0.0',
          });
          if (!name) {
            return false;
          }
          await createTag(root, name, hash);
          this.output.appendLine(`[action] tag ${name} at ${hash}`);
          this.postToast('info', `Created tag ${name} at ${short}`, session);
          break;
        }
        case 'merge':
        case 'rebase': {
          const branches = await getBranches(root);
          const current = await getCurrentBranch(root);
          const candidates = branches.filter(
            (branch) => branch.kind === 'local' && branch.shortName !== current
          );
          if (candidates.length === 0) {
            this.postToast('error', 'No other local branches available', session);
            return false;
          }
          const picked = await vscode.window.showQuickPick(
            candidates.map((branch) => ({
              label: branch.shortName,
              description: branch.hash.slice(0, 7),
              detail: `${branch.subject} · ${shortDate(branch.date)}`,
            })),
            {
              placeHolder:
                action === 'merge'
                  ? `Merge which branch into ${current}?`
                  : `Rebase ${current} onto which branch?`,
              title: action === 'merge' ? 'Merge Branch' : 'Rebase Branch',
              matchOnDescription: true,
              matchOnDetail: true,
            }
          );
          if (!picked) {
            return false;
          }
          const branchName = picked.label;
          const prompt =
            action === 'merge'
              ? `Merge ${branchName} into ${current}?`
              : `Rebase ${current} onto ${branchName}?`;
          if (!(await this.confirm(prompt, action === 'merge' ? 'Merge' : 'Rebase'))) {
            return false;
          }
          if (action === 'merge') {
            await mergeBranch(root, branchName);
          } else {
            await rebaseBranch(root, branchName);
          }
          this.output.appendLine(`[action] ${action} ${branchName}`);
          this.postToast('info', `${action === 'merge' ? 'Merged' : 'Rebased onto'} ${branchName}`, session);
          break;
        }
        case 'checkout': {
          if (!arg) {
            return false;
          }
          if (!(await this.confirm(`Checkout ${arg}?`, 'Checkout'))) {
            return false;
          }
          await checkoutBranch(root, arg);
          this.output.appendLine(`[action] checkout ${arg}`);
          this.postToast('info', `Checked out ${arg}`, session);
          break;
        }
        default:
          return false;
      }
      for (const item of this.sessions) {
        item.detailsCache.clear();
      }
      this.root = await this.requireRoot(false);
      await this.sendDataAll();
      return true;
    } catch (error) {
      this.output.appendLine(`[action:${action}] ${errorMessage(error)}`);
      this.postToast('error', errorMessage(error), session);
      return false;
    }
  }

  // ---- commands ----

  async viewHistory(): Promise<void> {
    await this.showState({ mode: 'log', all: this.defaultAllBranches() });
  }

  async viewHistoryAt(hash: string): Promise<void> {
    await this.showState({ mode: 'log', all: this.defaultAllBranches(), focusHash: hash });
  }

  async onRepositoryChanged(): Promise<void> {
    for (const session of this.sessions) {
      session.detailsCache.clear();
    }
    this.root = await this.requireRoot(false);
    await this.sendDataAll();
  }

  async viewFileHistory(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      void vscode.window.showErrorMessage('Git History: Open a saved file to view its history');
      return;
    }
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const fsPath = editor.document.uri.fsPath;
    const file = toRepoRelative(root, fsPath);
    await this.showState({ mode: 'file', file, absoluteFile: fsPath });
  }

  async viewLineHistory(): Promise<void> {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.uri.scheme !== 'file') {
      void vscode.window.showErrorMessage('Git History: Open a saved file to view line history');
      return;
    }
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const fsPath = editor.document.uri.fsPath;
    const file = toRepoRelative(root, fsPath);
    const line = editor.selection.active.line + 1;
    await this.showState({ mode: 'line', file, absoluteFile: fsPath, line });
  }

  async viewAuthorHistory(author?: string): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    let target = author?.trim();
    if (!target) {
      const authors = await this.pickAuthor(root);
      if (!authors) {
        return;
      }
      target = authors;
    }
    await this.showState({ mode: 'author', author: target, all: this.defaultAllBranches() });
  }

  private async pickAuthor(root: string): Promise<string | undefined> {
    const { commits } = await getLog(root, { limit: 100 });
    const seen = new Map<string, string>();
    for (const commit of commits) {
      if (!seen.has(commit.author)) {
        seen.set(commit.author, commit.authorEmail);
      }
    }
    if (seen.size === 0) {
      void vscode.window.showInformationMessage('Git History: No commits found');
      return undefined;
    }
    const picked = await vscode.window.showQuickPick(
      Array.from(seen.entries()).map(([name, email]) => ({
        label: name,
        description: email,
      })),
      { placeHolder: 'Select an author', title: 'View Author History' }
    );
    return picked?.label;
  }

  private async pickCommit(
    root: string,
    placeHolder: string,
    title: string,
    exclude?: string
  ): Promise<string | undefined> {
    const { commits } = await getLog(root, { limit: 120 });
    const items = commits
      .filter((commit) => commit.hash !== exclude)
      .map((commit) => ({
        label: `${commit.shortHash} ${commit.subject}`,
        description: `${commit.author} · ${shortDate(commit.authorDate)}`,
        hash: commit.hash,
      }));
    if (items.length === 0) {
      void vscode.window.showInformationMessage('Git History: No commits found');
      return undefined;
    }
    const byLabel = new Map(items.map((item) => [item.label, item.hash]));
    const picked = await vscode.window.showQuickPick(
      items.map((item) => ({
        label: item.label,
        description: item.description,
      })),
      { placeHolder, title, matchOnDescription: true }
    );
    return picked ? byLabel.get(picked.label) : undefined;
  }

  private async pickBranch(
    root: string,
    placeHolder: string,
    title: string,
    exclude?: BranchInfo
  ): Promise<BranchInfo | undefined> {
    const branches = (await getBranches(root)).filter(
      (branch) =>
        branch.shortName !== 'HEAD' &&
        !(exclude && exclude.name === branch.name && exclude.kind === branch.kind)
    );
    if (branches.length === 0) {
      void vscode.window.showInformationMessage('Git History: No branches found');
      return undefined;
    }
    const items = branches.map((branch) => ({
      label: branch.kind === 'remote' ? branch.shortName : branch.shortName,
      description: `${branch.kind === 'local' ? 'local' : 'remote'} · ${branch.hash.slice(0, 7)}${
        branch.current ? ' · current' : ''
      }`,
      detail: `${branch.subject} · ${shortDate(branch.date)}`,
      branch,
    }));
    const byLabel = new Map(items.map((item) => [item.label, item.branch]));
    const picked = await vscode.window.showQuickPick(
      items.map((item) => ({
        label: item.label,
        description: item.description,
        detail: item.detail,
      })),
      {
        placeHolder,
        title,
        matchOnDescription: true,
        matchOnDetail: true,
      }
    );
    return picked ? byLabel.get(picked.label) : undefined;
  }

  async compareBranches(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const left = await this.pickBranch(root, 'Select the base branch', 'Compare Branches (1/2)');
    if (!left) {
      return;
    }
    const right = await this.pickBranch(
      root,
      'Select the branch to compare against the base',
      'Compare Branches (2/2)',
      left
    );
    if (!right) {
      return;
    }
    await this.showState({
      mode: 'compare',
      left: left.shortName,
      right: right.shortName,
    });
  }

  async compareCommits(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const left = await this.pickCommit(root, 'Select the base commit', 'Compare Commits (1/2)');
    if (!left) {
      return;
    }
    const right = await this.pickCommit(
      root,
      'Select the commit to compare',
      'Compare Commits (2/2)',
      left
    );
    if (!right) {
      return;
    }
    await this.showState({ mode: 'compare', left, right });
  }

  async compareFiles(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const left = await this.pickCommit(
      root,
      'Select the base commit',
      'Compare File Across Commits (1/3)'
    );
    if (!left) {
      return;
    }
    const right = await this.pickCommit(
      root,
      'Select the target commit',
      'Compare File Across Commits (2/3)',
      left
    );
    if (!right) {
      return;
    }
    const files = await getDiffFiles(root, left, right);
    if (files.length === 0) {
      void vscode.window.showInformationMessage('Git History: No changed files between commits');
      return;
    }
    const byLabel = new Map(
      files.map((file) => [
        file.path,
        file,
      ])
    );
    const picked = await vscode.window.showQuickPick(
      files.map((file) => ({
        label: file.path,
        description: `${statusLabel(file.status)}  +${file.additions ?? '?'} -${file.deletions ?? '?'}`,
        detail: file.oldPath ? `renamed from ${file.oldPath}` : undefined,
      })),
      {
        placeHolder: 'Select a file to compare',
        title: 'Compare File Across Commits (3/3)',
        matchOnDescription: true,
        matchOnDetail: true,
      }
    );
    if (!picked) {
      return;
    }
    const file = byLabel.get(picked.label);
    if (!file) {
      return;
    }
    await this.showState({ mode: 'compare', left, right }, { left, right, file: file.path });
  }

  async refresh(): Promise<void> {
    for (const session of this.sessions) {
      session.detailsCache.clear();
    }
    if (this.sessions.size > 0) {
      this.root = await this.requireRoot(false);
      await this.sendDataAll();
      return;
    }
    await this.viewHistory();
  }

  async cherryPickCommand(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const hash = await this.pickCommit(root, 'Select a commit to cherry-pick', 'Cherry-pick');
    if (hash) {
      await this.commandAction('cherryPick', hash);
    }
  }

  async revertCommand(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const hash = await this.pickCommit(root, 'Select a commit to revert', 'Revert Commit');
    if (hash) {
      await this.commandAction('revert', hash);
    }
  }

  async resetCommand(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const hash = await this.pickCommit(root, 'Select a commit to reset to', 'Reset to Commit');
    if (!hash) {
      return;
    }
    const picked = await vscode.window.showQuickPick<
      vscode.QuickPickItem & { mode: 'soft' | 'hard' }
    >(
      [
        { label: 'Soft reset', description: 'Move HEAD only; keep index and working tree', mode: 'soft' as const },
        { label: 'Hard reset', description: 'Discard all changes after this commit', mode: 'hard' as const },
      ],
      { placeHolder: 'Reset mode', title: 'Reset to Commit' }
    );
    if (!picked) {
      return;
    }
    await this.commandAction(
      picked.mode === 'hard' ? 'resetHard' : 'resetSoft',
      hash
    );
  }

  async createBranchCommand(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const hash = await this.pickCommit(root, 'Select the commit', 'Create Branch at Commit');
    if (hash) {
      await this.commandAction('createBranch', hash);
    }
  }

  async createTagCommand(): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    const hash = await this.pickCommit(root, 'Select the commit', 'Create Tag at Commit');
    if (hash) {
      await this.commandAction('createTag', hash);
    }
  }

  async mergeCommand(): Promise<void> {
    await this.commandAction('merge');
  }

  async rebaseCommand(): Promise<void> {
    await this.commandAction('rebase');
  }

  private async commandAction(action: GitAction, hash?: string): Promise<void> {
    const root = await this.requireRoot();
    if (!root) {
      return;
    }
    try {
      await this.performAction(action, hash);
    } catch (error) {
      void vscode.window.showErrorMessage(`Git History: ${errorMessage(error)}`);
    }
  }
}

export async function cleanupTempFiles(): Promise<void> {
  try {
    await fs.rm(TEMP_DIR, { recursive: true, force: true });
  } catch {
    // ignore
  }
}
