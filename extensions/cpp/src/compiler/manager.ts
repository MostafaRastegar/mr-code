import * as vscode from 'vscode';
import {
  compilerKindForPath,
  getSettings,
  workspaceRoots,
  type CompilerKind,
} from '../config';
import { discoverCompilers, probeCompiler } from './discovery';
import type { CppCompiler } from './types';

const SELECTED_KEYS: Record<CompilerKind, string> = {
  c: 'mrcode.cpp.selectedCCompiler',
  cpp: 'mrcode.cpp.selectedCppCompiler',
};

function activeKind(): CompilerKind | undefined {
  const editor = vscode.window.activeTextEditor;
  if (!editor) return undefined;
  if (editor.document.languageId === 'c') return 'c';
  if (editor.document.languageId === 'cpp') return 'cpp';
  return undefined;
}

export class CompilerManager implements vscode.Disposable {
  private compilers: CppCompiler[] = [];
  private selected: Partial<Record<CompilerKind, CppCompiler>> = {};
  private initialized = false;
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly statusBar: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];

  readonly onDidChangeCompiler = this.changeEmitter.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel
  ) {
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 49);
    this.statusBar.command = 'mrcode.cpp.selectCompiler';
    this.statusBar.tooltip = 'Select C/C++ Compiler';
    this.disposables.push(this.statusBar);
    this.disposables.push(
      vscode.window.onDidChangeActiveTextEditor(() => this.updateStatusBar()),
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('mrcode.cpp.compilerPath') ||
          event.affectsConfiguration('mrcode.cpp.cCompilerPath') ||
          event.affectsConfiguration('mrcode.cpp.cppCompilerPath')
        ) {
          void this.refresh();
        }
      })
    );
  }

  async initialize(): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;
    await this.restoreSelection();
  }

  private async restoreSelection(): Promise<void> {
    const roots = workspaceRoots();
    const settings = getSettings();
    const saved = {
      c: this.context.workspaceState.get<string>(SELECTED_KEYS.c),
      cpp: this.context.workspaceState.get<string>(SELECTED_KEYS.cpp),
    };
    const configured: Record<CompilerKind, string> = {
      c: settings.cCompilerPath || settings.compilerPath,
      cpp: settings.cppCompilerPath || settings.compilerPath,
    };
    for (const kind of ['c', 'cpp'] as CompilerKind[]) {
      const preferred = saved[kind] || configured[kind];
      if (preferred) {
        const probed = await probeCompiler(preferred, kind, 'configuration');
        if (probed) {
          this.setSelected(probed, false);
          continue;
        }
      }
    }
    const compilers = await this.discover();
    for (const kind of ['c', 'cpp'] as CompilerKind[]) {
      if (this.selected[kind]) continue;
      const match = compilers.find((compiler) => compiler.kind === kind);
      if (match) this.setSelected(match, false);
    }
    void roots;
    this.updateStatusBar();
  }

  private async discover(): Promise<CppCompiler[]> {
    const settings = getSettings();
    const compilers = await discoverCompilers(settings, workspaceRoots());
    this.output.appendLine(`Discovered ${compilers.length} C/C++ compiler(s).`);
    for (const compiler of compilers) {
      this.output.appendLine(`  - ${compiler.kind}: ${compiler.path} [${compiler.source}]`);
    }
    return compilers;
  }

  async refresh(): Promise<void> {
    this.compilers = await this.discover();
    for (const kind of ['c', 'cpp'] as CompilerKind[]) {
      const current = this.selected[kind];
      if (!current) {
        const match = this.compilers.find((compiler) => compiler.kind === kind);
        if (match) this.setSelected(match, false);
        continue;
      }
      const settings = getSettings();
      const configured =
        kind === 'c'
          ? settings.cCompilerPath || settings.compilerPath
          : settings.cppCompilerPath || settings.compilerPath;
      if (configured && configured !== current.path) {
        const probed = await probeCompiler(configured, kind, 'configuration');
        if (probed) {
          this.setSelected(probed, false);
          continue;
        }
      }
      const match = this.compilers.find((compiler) => compiler.path === current.path);
      if (match) this.setSelected(match, false);
    }
    this.updateStatusBar();
  }

  getCompiler(kind: CompilerKind): CppCompiler | undefined {
    return this.selected[kind];
  }

  getCompilerPath(kind: CompilerKind): string | undefined {
    return this.selected[kind]?.path;
  }

  getCompilers(): CppCompiler[] {
    return this.compilers;
  }

  async ensureCompiler(kind: CompilerKind): Promise<CppCompiler | undefined> {
    if (!this.initialized) await this.initialize();
    if (!this.selected[kind]) {
      await this.refresh();
    }
    return this.selected[kind];
  }

  private setSelected(compiler: CppCompiler, persist = true): void {
    this.selected[compiler.kind] = compiler;
    if (persist) {
      void this.context.workspaceState.update(SELECTED_KEYS[compiler.kind], compiler.path);
    }
    this.updateStatusBar();
    this.changeEmitter.fire();
  }

  async selectCompiler(): Promise<void> {
    const compilers = await this.discover();
    this.compilers = compilers;
    if (compilers.length === 0) {
      void vscode.window.showWarningMessage(
        'C/C++: no compiler was found. Install gcc, g++, clang or clang++, or set mrcode.cpp.compilerPath.'
      );
      return;
    }
    const preferredKind = activeKind();
    const ordered = preferredKind
      ? [...compilers.filter((item) => item.kind === preferredKind), ...compilers.filter((item) => item.kind !== preferredKind)]
      : compilers;
    const items = ordered.map((compiler) => ({
      label: compiler.displayName,
      description: `${compiler.kind === 'c' ? 'C' : 'C++'} • ${compiler.source}${
        this.selected[compiler.kind]?.path === compiler.path ? ' • current' : ''
      }`,
      detail: compiler.path,
      compiler,
    }));
    const picked = (await vscode.window.showQuickPick(items, {
      placeHolder: 'Select a C/C++ compiler',
    })) as (typeof items)[number] | number | string | undefined;
    let selected: CppCompiler | undefined;
    if (picked && typeof picked === 'object' && 'compiler' in picked) {
      selected = picked.compiler;
    } else if (typeof picked === 'number') {
      selected = ordered[picked];
    } else if (typeof picked === 'string') {
      selected = ordered.find((item) => item.displayName === picked);
    }
    if (selected) {
      this.setSelected(selected);
      this.output.appendLine(`Selected C/C++ compiler: ${selected.path}`);
      void vscode.window.showInformationMessage(`C/C++ compiler: ${selected.displayName}`);
    }
  }

  private updateStatusBar(): void {
    const kind = activeKind();
    const compiler = kind ? this.selected[kind] : this.selected.cpp ?? this.selected.c;
    if (!compiler) {
      this.statusBar.text = '$(code) Select C/C++ Compiler';
      this.statusBar.show();
      return;
    }
    const label = compiler.kind === 'c' ? 'C' : 'C++';
    this.statusBar.text = `$(code) ${label} ${compiler.version}`;
    this.statusBar.tooltip = `${compiler.displayName}\n${compiler.path}`;
    this.statusBar.show();
  }

  dispose(): void {
    this.changeEmitter.dispose();
    this.statusBar.dispose();
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch {}
    }
  }
}

export function compilerKindForEditor(editor?: vscode.TextEditor): CompilerKind {
  if (!editor) return 'cpp';
  return compilerKindForPath(editor.document.uri.fsPath, editor.document.languageId);
}
