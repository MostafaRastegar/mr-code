import { join } from 'node:path';
import * as vscode from 'vscode';
import { getSettings, workspaceRoots } from './config';

interface RuffEdit {
  content: string | null;
  location: { row: number; column: number };
  end_location: { row: number; column: number };
}

interface RuffDiagnostic {
  code: string | null;
  message: string;
  tags?: string[];
  start_location: { row: number; column: number };
  end_location: { row: number; column: number };
  fix: { message: string | null; edits: RuffEdit[] } | null;
  annotations?: Array<{
    primary: boolean;
    message: string | null;
    location: { path?: string; start_location: { row: number; column: number }; end_location: { row: number; column: number } } | null;
  }>;
}

interface RuffWorkspace {
  check(contents: string): RuffDiagnostic[];
  format?(contents: string): string;
  free?: () => void;
  [Symbol.dispose]?: () => void;
}

let ruffModule: { Workspace: any; PositionEncoding: any } | undefined;

function loadRuff(): { Workspace: any; PositionEncoding: any } {
  if (!ruffModule) {
    const modulePath = join(__dirname, 'vendor', 'ruff-wasm-nodejs', 'ruff_wasm.js');
    ruffModule = require(modulePath);
  }
  return ruffModule!;
}

function offsetAt(text: string, position: { row: number; column: number }): number {
  const row = Math.max(1, position.row);
  const column = Math.max(1, position.column);
  let currentRow = 1;
  let index = 0;
  while (currentRow < row && index < text.length) {
    const next = text.indexOf('\n', index);
    if (next === -1) return text.length;
    index = next + 1;
    currentRow += 1;
  }
  return Math.min(text.length, index + column - 1);
}

function toRange(text: string, start: { row: number; column: number }, end: { row: number; column: number }): vscode.Range {
  const startOffset = offsetAt(text, start);
  const endOffset = offsetAt(text, end);
  return new vscode.Range(
    positionAt(text, startOffset),
    positionAt(text, Math.max(startOffset, endOffset))
  );
}

function positionAt(text: string, offset: number): vscode.Position {
  const clamped = Math.max(0, Math.min(text.length, offset));
  const before = text.slice(0, clamped);
  const lines = before.split('\n');
  return new vscode.Position(lines.length - 1, lines[lines.length - 1].length);
}

function buildWorkspace(select?: string[]): RuffWorkspace {
  const { Workspace, PositionEncoding } = loadRuff();
  const settings = getSettings();
  const options: Record<string, unknown> = {
    'line-length': 88,
    'indent-width': 4,
    lint: {
      select: select ?? settings.lintingSelect,
    },
  };
  const roots = workspaceRoots();
  for (const root of roots) {
    for (const name of ['ruff.toml', '.ruff.toml']) {
      const candidate = `${root}/${name}`;
      try {
        const fs = require('node:fs') as typeof import('node:fs');
        if (fs.existsSync(candidate)) {
          const content = fs.readFileSync(candidate, 'utf8');
          const workspace = Workspace.fromToml(content, PositionEncoding.Utf16);
          if (select) {
            workspace.free?.();
            return new Workspace({ ...options, lint: { select } }, PositionEncoding.Utf16);
          }
          return workspace;
        }
      } catch {}
    }
  }
  return new Workspace(options, PositionEncoding.Utf16);
}

function applyEdits(text: string, edits: RuffEdit[]): string {
  const normalized = edits.map((edit) => ({
    start: offsetAt(text, edit.location),
    end: offsetAt(text, edit.end_location),
    content: edit.content ?? '',
  }));
  normalized.sort((left, right) => right.start - left.start || right.end - left.end);
  let result = text;
  for (const edit of normalized) {
    result = result.slice(0, edit.start) + edit.content + result.slice(edit.end);
  }
  return result;
}

export class RuffLinter implements vscode.Disposable {
  private readonly diagnostics = vscode.languages.createDiagnosticCollection('mrcode-python-ruff');
  private readonly timers = new Map<string, NodeJS.Timeout>();
  private readonly disposables: vscode.Disposable[] = [];
  private workspace: RuffWorkspace | undefined;
  private workspaceSelectKey = '';

  constructor(private readonly output: vscode.OutputChannel) {
    this.disposables.push(this.diagnostics);
    this.disposables.push(
      vscode.workspace.onDidOpenTextDocument((document) => this.scheduleLint(document, 0)),
      vscode.workspace.onDidChangeTextDocument((event) => this.scheduleLint(event.document, 500)),
      vscode.workspace.onDidSaveTextDocument((document) => this.scheduleLint(document, 0)),
      vscode.workspace.onDidCloseTextDocument((document) => {
        this.clearTimer(document.uri.toString());
        this.diagnostics.delete(document.uri);
      }),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (event.affectsConfiguration('mrcode.python.linting') || event.affectsConfiguration('python.linting')) {
          this.resetWorkspace();
          for (const document of vscode.workspace.textDocuments ?? []) {
            if (document.languageId === 'python') this.scheduleLint(document, 100);
          }
        }
      })
    );
  }

  private resetWorkspace(): void {
    try {
      this.workspace?.free?.();
    } catch {}
    this.workspace = undefined;
    this.workspaceSelectKey = '';
  }

  private getWorkspace(select?: string[]): RuffWorkspace {
    const key = select ? `select:${select.join(',')}` : 'default';
    if (this.workspace && this.workspaceSelectKey !== key) {
      this.resetWorkspace();
    }
    if (!this.workspace) {
      try {
        this.workspace = buildWorkspace(select);
        this.workspaceSelectKey = key;
      } catch (error) {
        this.output.appendLine(
          `Failed to initialize Ruff: ${error instanceof Error ? error.message : String(error)}`
        );
        throw error;
      }
    }
    return this.workspace;
  }

  private scheduleLint(document: vscode.TextDocument, delay: number): void {
    if (document.languageId !== 'python') return;
    const settings = getSettings();
    if (!settings.lintingEnabled) {
      this.diagnostics.delete(document.uri);
      return;
    }
    const key = document.uri.toString();
    this.clearTimer(key);
    const timer = setTimeout(() => {
      this.timers.delete(key);
      this.lintDocument(document);
    }, delay);
    timer.unref?.();
    this.timers.set(key, timer);
  }

  private clearTimer(key: string): void {
    const timer = this.timers.get(key);
    if (timer) clearTimeout(timer);
    this.timers.delete(key);
  }

  private lintDocument(document: vscode.TextDocument): void {
    if (document.languageId !== 'python' || !getSettings().lintingEnabled) return;
    try {
      const workspace = this.getWorkspace();
      const text = document.getText();
      const raw = workspace.check(text);
      const mapped = (raw ?? []).map((diagnostic) => {
        const result = new vscode.Diagnostic(
          toRange(text, diagnostic.start_location, diagnostic.end_location),
          diagnostic.message,
          vscode.DiagnosticSeverity.Warning
        );
        result.source = 'ruff';
        result.code = diagnostic.code ?? undefined;
        if (Array.isArray(diagnostic.tags) && diagnostic.tags.includes('unnecessary')) {
          (result as vscode.Diagnostic & { tags?: number[] }).tags = [1];
        }
        return result;
      });
      if (mapped.length === 0) {
        this.diagnostics.delete(document.uri);
      } else {
        this.diagnostics.set(document.uri, mapped);
      }
    } catch (error) {
      this.output.appendLine(
        `Ruff lint failed: ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }

  lintActive(): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'python') {
      void vscode.window.showInformationMessage('Python: open a Python file to lint.');
      return;
    }
    this.lintDocument(editor.document);
  }

  fixDocument(organizeImportsOnly: boolean): void {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'python') {
      void vscode.window.showInformationMessage('Python: open a Python file first.');
      return;
    }
    const document = editor.document;
    try {
      const workspace = this.getWorkspace(organizeImportsOnly ? ['I'] : undefined);
      const text = document.getText();
      const diagnostics = workspace.check(text) ?? [];
      let fixed = text;
      const edits = diagnostics
        .filter((diagnostic) => diagnostic.fix && Array.isArray(diagnostic.fix.edits))
        .flatMap((diagnostic) => diagnostic.fix!.edits);
      if (edits.length > 0) {
        fixed = applyEdits(text, edits);
      }
      if (fixed !== text) {
        const fullRange = new vscode.Range(
          document.positionAt(0),
          document.positionAt(text.length)
        );
        const edit = new vscode.WorkspaceEdit();
        edit.replace(document.uri, fullRange, fixed);
        void vscode.workspace.applyEdit(edit);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Ruff fix failed: ${message}`);
      void vscode.window.showErrorMessage(`Python: Ruff fix failed: ${message}`);
    }
  }

  dispose(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
    this.resetWorkspace();
    this.diagnostics.dispose();
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch {}
    }
  }
}
