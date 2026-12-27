import { dirname } from 'node:path';
import * as vscode from 'vscode';
import { workspaceRoots } from '../config';
import { quoteShell, type InterpreterManager } from '../interpreter/manager';
import type { PythonInterpreter } from '../interpreter/types';

function environmentFor(interpreter: PythonInterpreter): Record<string, string> {
  const binDir = dirname(interpreter.path);
  const env: Record<string, string> = {
    PATH: `${binDir}${process.platform === 'win32' ? ';' : ':'}${process.env.PATH ?? ''}`,
  };
  if (interpreter.environmentType === 'conda') {
    env.CONDA_PREFIX = interpreter.prefix;
  } else if (interpreter.environmentType !== 'system') {
    env.VIRTUAL_ENV = interpreter.prefix;
  }
  return env;
}

export class PythonRunner {
  constructor(
    private readonly interpreterManager: InterpreterManager,
    private readonly output: vscode.OutputChannel
  ) {}

  private async interpreterOrError(): Promise<PythonInterpreter | undefined> {
    const interpreter = await this.interpreterManager.ensureInterpreter();
    if (!interpreter) {
      void vscode.window.showErrorMessage(
        'Python: no interpreter selected. Run "Python: Select Interpreter" first.'
      );
      return undefined;
    }
    return interpreter;
  }

  async runFile(resource?: vscode.Uri): Promise<void> {
    const interpreter = await this.interpreterOrError();
    if (!interpreter) return;
    let filePath = resource?.fsPath;
    if (!filePath) {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'python') {
        void vscode.window.showErrorMessage('Python: open a Python file to run.');
        return;
      }
      if (editor.document.isDirty) await editor.document.save();
      filePath = editor.document.uri.fsPath;
    }
    if (!filePath) return;
    const cwd = workspaceRoots()[0] ?? dirname(filePath);
    const terminal = vscode.window.createTerminal({
      name: 'Python',
      cwd,
      env: environmentFor(interpreter),
    });
    terminal.show();
    const command = `${quoteShell(interpreter.path)} ${quoteShell(filePath)}`;
    terminal.sendText(command, true);
    this.output.appendLine(`Run: ${command}`);
  }

  async runSelection(): Promise<void> {
    const interpreter = await this.interpreterOrError();
    if (!interpreter) return;
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'python') {
      void vscode.window.showErrorMessage('Python: open a Python file to run a selection.');
      return;
    }
    const document = editor.document;
    if (document.isDirty) await document.save();
    const selection = editor.selection;
    const text = selection.isEmpty
      ? document.lineAt(selection.active.line).text
      : document.getText(selection);
    if (!text.trim()) return;
    const encoded = Buffer.from(text, 'utf8').toString('base64');
    const code = `import base64;exec(base64.b64decode("${encoded}").decode("utf-8"))`;
    const cwd = workspaceRoots()[0] ?? dirname(document.uri.fsPath || '');
    const terminal = vscode.window.createTerminal({
      name: 'Python',
      cwd,
      env: environmentFor(interpreter),
    });
    terminal.show();
    const command = `${quoteShell(interpreter.path)} -c ${quoteShell(code)}`;
    terminal.sendText(command, true);
    this.output.appendLine(`Run selection (${text.split(/\r?\n/).length} line(s))`);
  }

  async startRepl(): Promise<void> {
    const interpreter = await this.interpreterOrError();
    if (!interpreter) return;
    const cwd = workspaceRoots()[0] ?? dirname(interpreter.path);
    const terminal = vscode.window.createTerminal({
      name: 'Python REPL',
      shellPath: interpreter.path,
      cwd,
      env: environmentFor(interpreter),
    });
    terminal.show();
    this.output.appendLine(`Started REPL: ${interpreter.path}`);
  }
}
