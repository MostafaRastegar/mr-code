import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { getSettings, workspaceRoots } from '../config';
import { discoverInterpreters } from './discovery';
import { probeInterpreter } from './probe';
import type { PythonInterpreter } from './types';

const execFileAsync = promisify(execFile);
const SELECTED_KEY = 'mrcode.python.selectedInterpreter';

function venvBinary(prefix: string): string {
  return process.platform === 'win32'
    ? join(prefix, 'Scripts', 'python.exe')
    : join(prefix, 'bin', 'python');
}

function environmentLabel(interpreter: PythonInterpreter): string {
  const short = interpreter.version.split('.').slice(0, 2).join('.');
  const name =
    interpreter.environmentType === 'venv'
      ? interpreter.path.includes('.venv')
        ? '.venv'
        : 'venv'
      : interpreter.environmentType;
  return `${short} (${name})`;
}

export class InterpreterManager implements vscode.Disposable {
  private interpreters: PythonInterpreter[] = [];
  private selected: PythonInterpreter | undefined;
  private initialized = false;
  private readonly changeEmitter = new vscode.EventEmitter<void>();
  private readonly statusBar: vscode.StatusBarItem;
  private readonly disposables: vscode.Disposable[] = [];

  readonly onDidChangeInterpreter = this.changeEmitter.event;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private readonly output: vscode.OutputChannel
  ) {
    this.statusBar = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, 50);
    this.statusBar.command = 'mrcode.python.selectInterpreter';
    this.statusBar.tooltip = 'Select Python Interpreter';
    this.disposables.push(this.statusBar);
    this.disposables.push(
      vscode.workspace.onDidChangeConfiguration((event) => {
        if (
          event.affectsConfiguration('mrcode.python.defaultInterpreterPath') ||
          event.affectsConfiguration('mrcode.python.terminal.activateEnvironment') ||
          event.affectsConfiguration('python.defaultInterpreterPath')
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
    const saved = this.context.workspaceState.get<string>(SELECTED_KEY);
    const settings = getSettings();
    const configured = settings.interpreterPath;
    const roots = workspaceRoots();
    const preferredPaths = [saved, configured].filter(
      (value): value is string => typeof value === 'string' && value.length > 0
    );
    for (const preferred of preferredPaths) {
      const probed = await probeInterpreter(preferred, 'configuration');
      if (probed) {
        this.setSelected({ ...probed, path: preferred }, false);
        return;
      }
    }
    const interpreters = await this.discover();
    const workspaceInterpreter = interpreters.find((item) => item.source === 'workspace');
    const selected = workspaceInterpreter ?? interpreters[0];
    if (selected) {
      this.setSelected(selected, false);
    } else {
      this.updateStatusBar();
      this.updateEnvironmentCollection();
    }
    void roots;
  }

  async getInterpreters(force = false): Promise<PythonInterpreter[]> {
    if (this.interpreters.length === 0 || force) {
      this.interpreters = await this.discover();
    }
    return this.interpreters;
  }

  private async discover(): Promise<PythonInterpreter[]> {
    const settings = getSettings();
    const configured = [settings.interpreterPath].filter(Boolean);
    const found = await discoverInterpreters(workspaceRoots(), configured);
    this.output.appendLine(`Discovered ${found.length} Python interpreter(s).`);
    for (const interpreter of found) {
      this.output.appendLine(`  - ${interpreter.version} ${interpreter.path} [${interpreter.source}]`);
    }
    return found;
  }

  async refresh(): Promise<void> {
    this.interpreters = await this.discover();
    if (this.selected) {
      const match = this.interpreters.find((item) => item.path === this.selected?.path);
      if (match) this.setSelected(match, false);
    } else if (this.interpreters.length > 0) {
      this.setSelected(this.interpreters[0], false);
    } else {
      this.updateStatusBar();
      this.updateEnvironmentCollection();
    }
  }

  getInterpreter(): PythonInterpreter | undefined {
    return this.selected;
  }

  getInterpreterPath(): string | undefined {
    return this.selected?.path;
  }

  async ensureInterpreter(): Promise<PythonInterpreter | undefined> {
    if (!this.initialized) await this.initialize();
    if (!this.selected) {
      await this.refresh();
    }
    return this.selected;
  }

  private setSelected(interpreter: PythonInterpreter, persist = true): void {
    this.selected = interpreter;
    if (persist) {
      void this.context.workspaceState.update(SELECTED_KEY, interpreter.path);
    }
    this.updateStatusBar();
    this.updateEnvironmentCollection();
    this.changeEmitter.fire();
  }

  async selectInterpreter(): Promise<void> {
    const interpreters = await this.getInterpreters(true);
    if (interpreters.length === 0) {
      void vscode.window.showWarningMessage(
        'Python: no Python interpreter was found. Set mrcode.python.defaultInterpreterPath or install Python.'
      );
      return;
    }
    const items = interpreters.map((interpreter) => ({
      label: interpreter.displayName,
      description:
        interpreter.path === this.selected?.path
          ? `${interpreter.source} • current`
          : interpreter.source,
      detail: interpreter.path,
      interpreter,
    }));
    const picked = (await vscode.window.showQuickPick(items, {
      placeHolder: 'Select a Python interpreter',
      matchOnDescription: true,
      matchOnDetail: true,
    })) as (typeof items)[number] | number | string | undefined;
    let selected: PythonInterpreter | undefined;
    if (picked && typeof picked === 'object' && 'interpreter' in picked) {
      selected = picked.interpreter;
    } else if (typeof picked === 'number') {
      selected = interpreters[picked];
    } else if (typeof picked === 'string') {
      selected = interpreters.find((item) => item.displayName === picked);
    }
    if (selected) {
      this.setSelected(selected);
      this.output.appendLine(`Selected Python interpreter: ${selected.path}`);
      void vscode.window.showInformationMessage(
        `Python interpreter: ${selected.displayName}`
      );
    }
  }

  async createEnvironment(): Promise<void> {
    const roots = workspaceRoots();
    const root = roots[0];
    if (!root) {
      void vscode.window.showErrorMessage('Python: open a folder to create a virtual environment.');
      return;
    }
    const base = (await this.ensureInterpreter()) ?? {
      path: process.platform === 'win32' ? 'python' : 'python3',
      displayName: 'Python',
    } as PythonInterpreter;
    const nameInput = await vscode.window.showInputBox({
      prompt: 'Virtual environment folder name',
      value: '.venv',
    });
    if (!nameInput) return;
    const envDir = join(root, nameInput);
    const binary = venvBinary(envDir);
    if (existsSync(binary)) {
      void vscode.window.showInformationMessage(
        `Python: environment already exists at ${envDir}. Selecting it.`
      );
      const probed = await probeInterpreter(binary, 'workspace', 'venv');
      if (probed) this.setSelected(probed);
      return;
    }
    try {
      await vscode.window.withProgress(
        { location: vscode.ProgressLocation.Notification, title: 'Creating Python environment' },
        async () => {
          await execFileAsync(base.path, ['-m', 'venv', envDir], {
            cwd: root,
            timeout: 120000,
            windowsHide: true,
          });
        }
      );
      const probed = await probeInterpreter(binary, 'workspace', 'venv');
      if (probed) {
        this.setSelected(probed);
        void vscode.window.showInformationMessage(
          `Python: created environment ${nameInput} and selected it.`
        );
      } else {
        void vscode.window.showWarningMessage(
          `Python: environment created at ${envDir}, but interpreter could not be probed.`
        );
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      this.output.appendLine(`Create environment failed: ${message}`);
      void vscode.window.showErrorMessage(`Python: failed to create environment: ${message}`);
    }
  }

  async installPackages(): Promise<void> {
    const interpreter = await this.ensureInterpreter();
    if (!interpreter) {
      void vscode.window.showErrorMessage('Python: select an interpreter first.');
      return;
    }
    const input = await vscode.window.showInputBox({
      prompt: 'Packages to install (space separated)',
      placeHolder: 'requests numpy',
    });
    if (!input || !input.trim()) return;
    const packages = input
      .trim()
      .split(/\s+/)
      .filter(Boolean);
    const terminal = vscode.window.createTerminal({
      name: 'Python Install',
      env: this.terminalEnvironment(interpreter),
    });
    terminal.show();
    terminal.sendText(
      `${quoteShell(interpreter.path)} -m pip install ${packages.map(quoteShell).join(' ')}`,
      true
    );
  }

  private terminalEnvironment(interpreter: PythonInterpreter): Record<string, string> {
    const binDir = dirname(interpreter.path);
    const env: Record<string, string> = {
      PATH: `${binDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`,
    };
    if (interpreter.environmentType === 'conda') {
      env.CONDA_PREFIX = interpreter.prefix;
    } else {
      env.VIRTUAL_ENV = interpreter.prefix;
    }
    return env;
  }

  private updateEnvironmentCollection(): void {
    const collection = this.context.environmentVariableCollection;
    collection.clear();
    const settings = getSettings();
    if (!settings.activateEnvironment || !this.selected) return;
    const interpreter = this.selected;
    const binDir = dirname(interpreter.path);
    collection.prepend('PATH', `${binDir}${process.platform === 'win32' ? ';' : ':'}`);
    if (interpreter.environmentType === 'conda') {
      collection.replace('CONDA_PREFIX', interpreter.prefix);
    } else if (interpreter.environmentType !== 'system') {
      collection.replace('VIRTUAL_ENV', interpreter.prefix);
    }
  }

  private updateStatusBar(): void {
    if (!this.selected) {
      this.statusBar.text = '$(code) Select Python';
      this.statusBar.show();
      return;
    }
    this.statusBar.text = `$(code) ${environmentLabel(this.selected)}`;
    this.statusBar.tooltip = `${this.selected.displayName}\n${this.selected.path}`;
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

export function quoteShell(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  if (process.platform === 'win32') {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
