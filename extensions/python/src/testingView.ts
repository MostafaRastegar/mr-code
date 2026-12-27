import { execFile, spawn } from 'node:child_process';
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import { getSettings, workspaceRoots } from './config';
import type { InterpreterManager } from './interpreter/manager';

const execFileAsync = promisify(execFile);

export interface PythonTestItem {
  id: string;
  name: string;
  file: string;
  line: number;
  status: 'idle' | 'running' | 'passed' | 'failed' | 'skipped';
  durationMs?: number;
  message?: string;
}

interface TestRunState {
  running: boolean;
  output: string;
  summary: string;
}

function walkPythonTestFiles(root: string, limit = 200): string[] {
  const results: string[] = [];
  const skip = new Set(['node_modules', '.git', '.venv', 'venv', 'env', '.tox', '__pycache__', 'dist', 'build']);
  const visit = (dir: string, depth: number): void => {
    if (results.length >= limit || depth > 6) return;
    let entries: Array<{ name: string; isDirectory(): boolean; isFile(): boolean }>;
    try {
      entries = readdirSync(dir, { withFileTypes: true }) as unknown as Array<{
        name: string;
        isDirectory(): boolean;
        isFile(): boolean;
      }>;
    } catch {
      return;
    }
    for (const entry of entries) {
      if (results.length >= limit) return;
      if (entry.isDirectory()) {
        if (skip.has(entry.name)) continue;
        visit(join(dir, entry.name), depth + 1);
      } else if (entry.isFile()) {
        const name = entry.name;
        if (name.endsWith('.py') && (name.startsWith('test_') || name.endsWith('_test.py') || name === 'conftest.py')) {
          if (name !== 'conftest.py') results.push(join(dir, name));
        }
      }
    }
  };
  visit(root, 0);
  return results;
}

function discoverTestsInFile(file: string): PythonTestItem[] {
  let content = '';
  try {
    content = readFileSync(file, 'utf8');
  } catch {
    return [];
  }
  const items: PythonTestItem[] = [];
  const lines = content.split(/\r?\n/);
  let currentClass = '';
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const classMatch = /^\s*class\s+([A-Za-z_]\w*)\s*[:(]/.exec(line);
    if (classMatch && /^\s*class\s+Test/.test(line)) {
      currentClass = classMatch[1];
      continue;
    }
    if (/^\S/.test(line) && !/^\s*class\s+/.test(line)) {
      currentClass = '';
    }
    const fnMatch = /^\s*(?:async\s+)?def\s+(test_\w+)\s*\(/.exec(line);
    if (fnMatch) {
      const name = fnMatch[1];
      const fullName = currentClass ? `${currentClass}::${name}` : name;
      items.push({
        id: `${file}:${index + 1}:${fullName}`,
        name: fullName,
        file,
        line: index + 1,
        status: 'idle',
      });
    }
  }
  return items;
}

export class PythonTestingViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  static readonly viewType = 'mrcode.python.testingView';
  private webviewView?: vscode.WebviewView;
  private items: PythonTestItem[] = [];
  private resultStatus = new Map<string, { status: PythonTestItem['status']; message?: string; durationMs?: number }>();
  private runState: TestRunState = { running: false, output: '', summary: '' };
  private child: ReturnType<typeof spawn> | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private discoveryPromise: Promise<void> | undefined;

  constructor(
    private readonly interpreterManager: InterpreterManager,
    private readonly output: vscode.OutputChannel
  ) {
    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument((document) => {
        if (document.languageId === 'python') void this.discover();
      })
    );
    this.disposables.push(
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        void this.discover();
      })
    );
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.webviewView = view;
    view.webview.options = { enableScripts: true };
    view.webview.html = this.html(view.webview);
    view.webview.onDidReceiveMessage((message: any) => {
      void this.onMessage(message);
    });
    view.onDidDispose?.(() => {
      this.webviewView = undefined;
    });
  }

  private async onMessage(message: any): Promise<void> {
    if (!message || typeof message.type !== 'string') return;
    if (message.type === 'ready') {
      await this.discover();
      this.postState();
    } else if (message.type === 'refresh') {
      await this.discover();
      this.postState();
    } else if (message.type === 'runAll') {
      await this.runTests();
    } else if (message.type === 'runFile') {
      await this.runTests(message.file);
    } else if (message.type === 'runItem') {
      await this.runTests(message.id);
    } else if (message.type === 'selectInterpreter') {
      await this.interpreterManager.selectInterpreter();
      this.postState();
    } else if (message.type === 'stop') {
      this.stop();
    } else if (message.type === 'open') {
      const file = String(message.file ?? '');
      const line = Number(message.line ?? 1);
      if (file) {
        const document = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
        const editor = await vscode.window.showTextDocument(document);
        const position = new vscode.Position(Math.max(0, line - 1), 0);
        editor.selection = new vscode.Selection(position, position);
        editor.revealRange(new vscode.Range(position, position));
      }
    }
  }

  async discover(): Promise<void> {
    if (this.discoveryPromise) return this.discoveryPromise;
    this.discoveryPromise = (async () => {
      const roots = workspaceRoots();
      const files = roots.flatMap((root) => walkPythonTestFiles(root));
      const items: PythonTestItem[] = [];
      for (const file of files) {
        const discovered = discoverTestsInFile(file);
        for (const item of discovered) {
          const previous = this.resultStatus.get(item.id);
          items.push({
            ...item,
            status: previous?.status ?? 'idle',
            message: previous?.message,
            durationMs: previous?.durationMs,
          });
        }
      }
      this.items = items;
      this.postState();
    })().finally(() => {
      this.discoveryPromise = undefined;
    });
    return this.discoveryPromise;
  }

  private async framework(interpreterPath: string, cwd: string): Promise<'pytest' | 'unittest'> {
    const settings = getSettings();
    if (settings.testFramework === 'pytest') return 'pytest';
    if (settings.testFramework === 'unittest') return 'unittest';
    try {
      await execFileAsync(interpreterPath, ['-c', 'import pytest'], {
        cwd,
        timeout: 4000,
        windowsHide: true,
      });
      return 'pytest';
    } catch {
      return 'unittest';
    }
  }

  stop(): void {
    if (this.child) {
      try {
        this.child.kill();
      } catch {}
      this.child = undefined;
    }
    this.runState.running = false;
    this.runState.summary = 'Stopped';
    this.postState();
  }

  async runTests(target?: string): Promise<void> {
    if (this.runState.running) {
      void vscode.window.showWarningMessage('Python: tests are already running.');
      return;
    }
    const interpreter = await this.interpreterManager.ensureInterpreter();
    if (!interpreter) {
      void vscode.window.showErrorMessage('Python: select an interpreter before running tests.');
      return;
    }
    if (this.items.length === 0) await this.discover();
    const roots = workspaceRoots();
    let cwd = roots[0] ?? process.cwd();
    let selectedItems: PythonTestItem[];
    let targetFile: string | undefined;
    if (!target) {
      selectedItems = this.items;
    } else if (this.items.some((item) => item.id === target)) {
      selectedItems = this.items.filter((item) => item.id === target);
      targetFile = selectedItems[0]?.file;
      if (targetFile) cwd = roots[0] ?? targetFile.replace(/[/\\][^/\\]+$/, '');
    } else {
      targetFile = target;
      selectedItems = this.items.filter((item) => item.file === target);
      cwd = roots[0] ?? target.replace(/[/\\][^/\\]+$/, '');
    }
    const framework = await this.framework(interpreter.path, cwd);
    let args: string[];
    if (framework === 'pytest') {
      args = ['-m', 'pytest', '-v', '--color=no'];
      if (target && !targetFile?.endsWith('.py')) {
        args.push(target);
      } else if (target && selectedItems.length === 1 && this.items.some((item) => item.id === target)) {
        const item = selectedItems[0];
        args.push(`${relative(cwd, item.file)}::${item.name}`);
      } else if (targetFile) {
        args.push(relative(cwd, targetFile));
      } else {
        args.push('-q');
      }
    } else {
      args = ['-m', 'unittest', '-v'];
      if (targetFile) {
        args.push(relative(cwd, targetFile));
      } else {
        args.push('discover', '-s', cwd);
      }
    }
    for (const item of selectedItems) {
      this.resultStatus.delete(item.id);
      item.status = 'running';
    }
    this.runState = {
      running: true,
      output: `> ${interpreter.path} ${args.join(' ')}\n`,
      summary: 'Running...',
    };
    this.postState();
    this.output.appendLine(`Running tests: ${interpreter.path} ${args.join(' ')}`);
    await new Promise<void>((resolve) => {
      const startedAt = Date.now();
      const child = spawn(interpreter.path, args, {
        cwd,
        env: { ...process.env, PYTHONUNBUFFERED: '1' },
        windowsHide: true,
      });
      this.child = child;
      const onData = (chunk: Buffer) => {
        const text = chunk.toString('utf8');
        this.runState.output += text;
        if (this.runState.output.length > 200000) {
          this.runState.output = this.runState.output.slice(-150000);
        }
        this.output.append(text);
        this.applyParsedOutput(text, selectedItems);
        this.postState();
      };
      child.stdout.on('data', onData);
      child.stderr.on('data', onData);
      child.on('error', (error) => {
        this.runState.output += `\nFailed to start tests: ${error.message}\n`;
        this.runState.running = false;
        this.runState.summary = 'Failed to start';
        this.child = undefined;
        this.postState();
        resolve();
      });
      child.on('close', (code) => {
        const duration = ((Date.now() - startedAt) / 1000).toFixed(2);
        this.runState.running = false;
        this.runState.summary =
          code === 0 ? `All tests passed (${duration}s)` : `Tests failed (exit ${code ?? 'unknown'}, ${duration}s)`;
        this.child = undefined;
        for (const item of selectedItems) {
          if (item.status === 'running') {
            item.status = code === 0 ? 'passed' : 'failed';
          }
        }
        this.postState();
        resolve();
      });
    });
  }

  private applyParsedOutput(text: string, items: PythonTestItem[]): void {
    for (const rawLine of text.split(/\r?\n/)) {
      const line = rawLine.replace(/\x1b\[[0-9;]*m/g, '').trim();
      if (!line) continue;
      const pytest = /^(.+?)::(.+?)\s+(PASSED|FAILED|SKIPPED|ERROR)(?:\s+\[.*\])?/.exec(line);
      const unittest = /^(test_\w+)\s+\(([^)]+)\)\s+\.\.\.\s+(ok|FAIL|ERROR|skipped.*)$/.exec(line);
      let name: string | undefined;
      let status: PythonTestItem['status'] | undefined;
      if (pytest) {
        const filePart = pytest[1];
        const testPart = pytest[2].replace(/::/g, '::');
        name = testPart;
        status = pytest[3] === 'PASSED' ? 'passed' : pytest[3] === 'SKIPPED' ? 'skipped' : 'failed';
        const match = items.find((item) => item.name === name || item.name.endsWith(name ?? ''));
        if (match) {
          match.status = status;
          match.durationMs = 0;
          this.resultStatus.set(match.id, { status, durationMs: 0 });
        }
        void filePart;
      } else if (unittest) {
        name = unittest[1];
        const statusText = unittest[3];
        status = statusText === 'ok' ? 'passed' : statusText.startsWith('skipped') ? 'skipped' : 'failed';
        const matches = items.filter((item) => item.name === name || item.name.endsWith(`::${name}`));
        for (const match of matches) {
          match.status = status;
          match.durationMs = 0;
          this.resultStatus.set(match.id, { status, durationMs: 0 });
        }
      }
    }
  }

  private postState(): void {
    const view = this.webviewView;
    if (!view) return;
    const interpreter = this.interpreterManager.getInterpreter();
    const roots = workspaceRoots();
    const mapped = this.items.map((item) => ({
      ...item,
      relative: roots[0] ? relative(roots[0], item.file) : item.file,
    }));
    void view.webview.postMessage({
      type: 'state',
      interpreter: interpreter
        ? { path: interpreter.path, displayName: interpreter.displayName }
        : null,
      items: mapped,
      run: this.runState,
    });
  }

  private html(webview: vscode.Webview): string {
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36);
    const csp = `default-src 'none'; style-src 'unsafe-inline'; script-src 'nonce-${nonce}';`;
    void webview;
    return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8" />
<meta http-equiv="Content-Security-Policy" content="${csp}" />
<style>
  body { font-family: var(--vscode-font-family, sans-serif); font-size: 12px; color: var(--vscode-foreground, #ccc); padding: 0; margin: 0; }
  header { padding: 8px; border-bottom: 1px solid var(--vscode-panel-border, #333); display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
  button { background: var(--vscode-button-background, #0e639c); color: var(--vscode-button-foreground, #fff); border: none; padding: 4px 8px; cursor: pointer; border-radius: 2px; }
  button.secondary { background: var(--vscode-button-secondaryBackground, #3a3d41); color: var(--vscode-button-secondaryForeground, #fff); }
  button:disabled { opacity: 0.5; cursor: default; }
  .interp { padding: 6px 8px; color: var(--vscode-descriptionForeground, #999); border-bottom: 1px solid var(--vscode-panel-border, #333); }
  .items { padding: 4px 0; }
  .item { display: flex; align-items: center; gap: 6px; padding: 3px 8px; cursor: pointer; }
  .item:hover { background: var(--vscode-list-hoverBackground, rgba(255,255,255,0.06)); }
  .status { width: 14px; text-align: center; }
  .passed { color: var(--vscode-testing-iconPassed, #73c991); }
  .failed { color: var(--vscode-testing-iconFailed, #f14c4c); }
  .skipped { color: var(--vscode-testing-iconSkipped, #e2c08d); }
  .running { color: var(--vscode-charts-blue, #3794ff); }
  .name { flex: 1; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .file { color: var(--vscode-descriptionForeground, #999); font-size: 11px; }
  .summary { padding: 6px 8px; border-top: 1px solid var(--vscode-panel-border, #333); color: var(--vscode-descriptionForeground, #999); }
  pre { margin: 0; padding: 8px; max-height: 220px; overflow: auto; white-space: pre-wrap; background: var(--vscode-textCodeBlock-background, #1e1e1e); }
  .empty { padding: 12px 8px; color: var(--vscode-descriptionForeground, #999); }
</style>
</head>
<body>
<header>
  <button id="runAll">Run All</button>
  <button id="refresh" class="secondary">Refresh</button>
  <button id="select" class="secondary">Select Interpreter</button>
  <button id="stop" class="secondary">Stop</button>
</header>
<div id="interp" class="interp">No interpreter selected</div>
<div id="items" class="items"></div>
<div id="summary" class="summary">Ready</div>
<pre id="output"></pre>
<script nonce="${nonce}">
  const vscode = acquireVsCodeApi();
  const itemsEl = document.getElementById('items');
  const outputEl = document.getElementById('output');
  const summaryEl = document.getElementById('summary');
  const interpEl = document.getElementById('interp');
  let currentFile = null;
  const icon = (s) => s === 'passed' ? '✓' : s === 'failed' ? '✗' : s === 'skipped' ? '○' : s === 'running' ? '…' : '•';
  function render(state) {
    if (!state) return;
    const interp = state.interpreter;
    interpEl.textContent = interp ? interp.displayName : 'No interpreter selected';
    const items = state.items || [];
    itemsEl.innerHTML = '';
    if (items.length === 0) {
      const empty = document.createElement('div');
      empty.className = 'empty';
      empty.textContent = 'No Python tests discovered.';
      itemsEl.appendChild(empty);
    }
    let lastFile = null;
    for (const item of items) {
      if (item.file !== lastFile) {
        lastFile = item.file;
        const header = document.createElement('div');
        header.className = 'item file';
        header.textContent = item.relative || item.file;
        header.style.cursor = 'default';
        itemsEl.appendChild(header);
      }
      const row = document.createElement('div');
      row.className = 'item';
      const st = document.createElement('span');
      st.className = 'status ' + item.status;
      st.textContent = icon(item.status);
      const name = document.createElement('span');
      name.className = 'name';
      name.textContent = item.name;
      row.appendChild(st);
      row.appendChild(name);
      row.addEventListener('click', () => vscode.postMessage({ type: 'runItem', id: item.id }));
      itemsEl.appendChild(row);
    }
    const run = state.run || { running: false, output: '', summary: 'Ready' };
    summaryEl.textContent = run.summary || 'Ready';
    outputEl.textContent = run.output || '';
    outputEl.scrollTop = outputEl.scrollHeight;
    document.getElementById('runAll').disabled = run.running;
  }
  document.getElementById('runAll').addEventListener('click', () => vscode.postMessage({ type: 'runAll' }));
  document.getElementById('refresh').addEventListener('click', () => vscode.postMessage({ type: 'refresh' }));
  document.getElementById('select').addEventListener('click', () => vscode.postMessage({ type: 'selectInterpreter' }));
  document.getElementById('stop').addEventListener('click', () => vscode.postMessage({ type: 'stop' }));
  window.addEventListener('message', (event) => {
    if (event.data && event.data.type === 'state') render(event.data);
  });
  vscode.postMessage({ type: 'ready' });
</script>
</body>
</html>`;
  }

  dispose(): void {
    this.stop();
    for (const disposable of this.disposables) {
      try {
        disposable.dispose();
      } catch {}
    }
  }
}
