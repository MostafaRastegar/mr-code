import * as path from 'node:path';
import * as vscode from 'vscode';
import type { BlameInfo, BlameLineInfo } from '../shared/types';
import { getInlineBlame, getRepoRoot } from './git';

const CACHE_TTL_MS = 20000;
const DEBOUNCE_MS = 110;
const ATTACHMENT_COLOR = 'rgba(150, 150, 150, 0.62)';

function relativeDate(iso: string): string {
  if (!iso) {
    return '';
  }
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) {
    return '';
  }
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 45) {
    return 'just now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }
  const weeks = Math.round(days / 7);
  if (weeks < 5) {
    return `${weeks}w ago`;
  }
  const months = Math.round(days / 30);
  if (months < 12) {
    return `${months}mo ago`;
  }
  return `${Math.round(days / 365)}y ago`;
}

function formatDate(iso: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

function truncate(text: string, max: number): string {
  const value = text.replace(/\s+/g, ' ').trim();
  if (value.length <= max) {
    return value;
  }
  return `${value.slice(0, Math.max(1, max - 1))}…`;
}

export function formatBlameText(blame: BlameInfo): string {
  const author = blame.author || 'Unknown';
  if (!blame.hash) {
    return `${author} · ${blame.summary || 'Uncommitted changes'}`;
  }
  const parts = [author];
  const when = relativeDate(blame.date);
  if (when) {
    parts.push(when);
  }
  if (blame.shortHash) {
    parts.push(blame.shortHash);
  }
  if (blame.summary) {
    parts.push(truncate(blame.summary, 72));
  }
  return parts.join(' · ');
}

function escapeMarkdown(value: string): string {
  return value.replace(/[\\`*_{}[\]()#+\-.!>|]/g, (ch) => `\\${ch}`);
}

function buildHover(blame: BlameInfo): vscode.MarkdownString {
  const hover = new vscode.MarkdownString();
  const author = escapeMarkdown(blame.author || 'Unknown');
  const hash = blame.hash ? ` · \`${blame.shortHash}\`` : '';
  const date = formatDate(blame.date);
  const datePart = date ? ` · ${date}` : '';
  hover.appendMarkdown(`**${author}**${hash}${datePart}\n\n${escapeMarkdown(blame.summary || '')}`);
  if (blame.hash) {
    hover.appendMarkdown(`\n\nCommit: \`${blame.hash}\``);
  }
  return hover;
}

interface CacheEntry {
  at: number;
  value: BlameInfo | null;
}

export class InlineBlameController implements vscode.Disposable {
  private readonly decorationType: vscode.TextEditorDecorationType;
  private readonly disposables: vscode.Disposable[] = [];
  private readonly cache = new Map<string, CacheEntry>();
  private readonly rootCache = new Map<string, string | null>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private generation = 0;
  private enabled = true;
  private lastEditor: vscode.TextEditor | undefined;
  private state: BlameLineInfo | null = null;

  constructor(private readonly onDidChange?: (state: BlameLineInfo | null) => void) {
    this.enabled = this.readEnabled();
    this.decorationType = vscode.window.createTextEditorDecorationType({
      after: {
        color: ATTACHMENT_COLOR,
        fontStyle: 'italic',
        margin: '0 0 0 2em',
      },
    });

    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor((editor) => {
        this.schedule(editor ?? undefined);
      }),
      vscode.window.onDidChangeTextEditorSelection((event) => {
        if (event && event.textEditor) {
          this.schedule(event.textEditor);
        }
      }),
      vscode.workspace.onDidChangeTextDocument((event) => {
        const current = this.lastEditor;
        if (
          current &&
          event &&
          event.document &&
          event.document.uri.fsPath === current.document.uri.fsPath
        ) {
          this.invalidate();
        }
      }),
      vscode.workspace.onDidSaveTextDocument(() => {
        this.invalidate();
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('git-history.inlineBlame') ||
          event.affectsConfiguration('git-history.gitPath')
        ) {
          this.onConfigurationChanged();
        }
      })
    );
  }

  private readEnabled(): boolean {
    return (
      vscode.workspace
        .getConfiguration('git-history')
        .get<boolean>('inlineBlame', true) !== false
    );
  }

  isEnabled(): boolean {
    return this.enabled;
  }

  getState(): BlameLineInfo | null {
    return this.state;
  }

  private onConfigurationChanged(): void {
    const next = this.readEnabled();
    if (next === this.enabled) {
      return;
    }
    this.enabled = next;
    this.cache.clear();
    if (!this.enabled) {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    this.schedule(vscode.window.activeTextEditor ?? this.lastEditor);
  }

  async toggle(): Promise<boolean> {
    const next = !this.readEnabled();
    try {
      await vscode.workspace
        .getConfiguration('git-history')
        .update('inlineBlame', next, vscode.ConfigurationTarget.Global);
    } catch {
      this.onConfigurationChanged();
    }
    this.enabled = next;
    this.cache.clear();
    if (!this.enabled) {
      this.clearTimer();
      this.generation += 1;
      this.clearDecorations();
      this.setState(null);
    } else {
      this.schedule(vscode.window.activeTextEditor ?? this.lastEditor);
    }
    return next;
  }

  invalidate(): void {
    this.cache.clear();
    if (this.enabled) {
      this.schedule(vscode.window.activeTextEditor ?? this.lastEditor);
    }
  }

  refresh(): void {
    this.invalidate();
  }

  private schedule(editor?: vscode.TextEditor): void {
    if (!this.enabled) {
      return;
    }
    const target = editor ?? vscode.window.activeTextEditor;
    if (!target) {
      this.clearTimer();
      this.generation += 1;
      this.clearDecorations();
      this.setState(null);
      return;
    }
    this.clearTimer();
    const generation = ++this.generation;
    this.timer = setTimeout(() => {
      this.timer = undefined;
      void this.update(target, generation);
    }, DEBOUNCE_MS);
  }

  private clearTimer(): void {
    if (this.timer !== undefined) {
      clearTimeout(this.timer);
      this.timer = undefined;
    }
  }

  private async resolveRoot(fsPath: string): Promise<string | null> {
    const dir = path.dirname(fsPath);
    const cached = this.rootCache.get(dir);
    if (cached !== undefined) {
      return cached;
    }
    let root: string | null = null;
    try {
      root = await getRepoRoot(dir);
    } catch {
      root = null;
    }
    this.rootCache.set(dir, root);
    return root;
  }

  private async lookupBlame(root: string, file: string, line: number): Promise<BlameInfo | null> {
    const key = `${root}\0${file}\0${line}`;
    const cached = this.cache.get(key);
    if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
      return cached.value;
    }
    try {
      const value = await getInlineBlame(root, file, line);
      this.cache.set(key, { at: Date.now(), value });
      return value;
    } catch {
      return null;
    }
  }

  private async update(editor: vscode.TextEditor, generation: number): Promise<void> {
    if (!this.enabled || generation !== this.generation) {
      return;
    }
    let document: vscode.TextDocument;
    try {
      document = editor.document;
    } catch {
      return;
    }
    if (!document || document.uri.scheme !== 'file') {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    const fsPath = document.uri.fsPath;
    if (!fsPath) {
      return;
    }
    const active = vscode.window.activeTextEditor;
    if (active && active !== editor) {
      return;
    }
    const lineCount = Math.max(0, document.lineCount);
    const line = Math.max(0, Math.min(editor.selection.active.line, Math.max(0, lineCount - 1)));
    const root = await this.resolveRoot(fsPath);
    if (generation !== this.generation) {
      return;
    }
    if (!root) {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    const relative = path.relative(root, fsPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    const file = relative.split(path.sep).join('/');
    const blame = await this.lookupBlame(root, file, line + 1);
    if (generation !== this.generation) {
      return;
    }
    const activeAfter = vscode.window.activeTextEditor;
    if (activeAfter && activeAfter !== editor) {
      return;
    }
    if (!blame) {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    let lineText = '';
    let lineLength = 0;
    try {
      lineText = document.lineAt(line).text;
      lineLength = lineText.length;
    } catch {
      this.clearDecorations();
      this.setState(null);
      return;
    }
    const range = new vscode.Range(line, 0, line, Math.max(1, lineLength));
    const contentText = formatBlameText(blame);
    try {
      if (this.lastEditor && this.lastEditor !== editor) {
        this.lastEditor.setDecorations(this.decorationType, []);
      }
      editor.setDecorations(this.decorationType, [
        {
          range,
          hoverMessage: buildHover(blame),
          renderOptions: {
            after: {
              contentText,
              color: ATTACHMENT_COLOR,
              fontStyle: 'italic',
              margin: '0 0 0 2em',
            },
          },
        },
      ]);
      this.lastEditor = editor;
    } catch {
      return;
    }
    this.setState({
      file,
      absoluteFile: fsPath,
      line: line + 1,
      blame,
      uncommitted: !blame.hash,
      text: contentText,
    });
  }

  private clearDecorations(): void {
    if (!this.lastEditor) {
      return;
    }
    try {
      this.lastEditor.setDecorations(this.decorationType, []);
    } catch {
      // ignore disposed editors
    }
    this.lastEditor = undefined;
  }

  private setState(next: BlameLineInfo | null): void {
    const previous = this.state;
    if (previous === null && next === null) {
      return;
    }
    if (
      previous &&
      next &&
      previous.absoluteFile === next.absoluteFile &&
      previous.line === next.line &&
      previous.file === next.file &&
      previous.text === next.text &&
      previous.uncommitted === next.uncommitted &&
      previous.blame?.hash === next.blame?.hash &&
      previous.blame?.author === next.blame?.author &&
      previous.blame?.summary === next.blame?.summary
    ) {
      return;
    }
    this.state = next;
    this.onDidChange?.(next);
  }

  dispose(): void {
    this.clearTimer();
    this.generation += 1;
    this.clearDecorations();
    for (const disposable of this.disposables.splice(0)) {
      try {
        disposable.dispose();
      } catch {
        // ignore
      }
    }
    try {
      this.decorationType.dispose();
    } catch {
      // ignore
    }
    this.state = null;
  }
}
