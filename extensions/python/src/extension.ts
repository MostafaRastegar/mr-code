import * as vscode from 'vscode';
import { InterpreterManager } from './interpreter/manager';
import type { PythonInterpreter } from './interpreter/types';
import { RuffLinter } from './linting';
import { PythonLanguageServer } from './lsp/manager';
import { PythonRunner } from './runner/runner';
import { PythonTestingViewProvider } from './testingView';

export interface PythonExtensionApi {
  getInterpreter(): PythonInterpreter | undefined;
  getInterpreterPath(): string | undefined;
  onDidChangeInterpreter: vscode.Event<void>;
}

let activeLanguageServer: PythonLanguageServer | undefined;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function activate(
  context: vscode.ExtensionContext
): Promise<PythonExtensionApi> {
  const output = vscode.window.createOutputChannel('Python');
  const interpreterManager = new InterpreterManager(context, output);
  const languageServer = new PythonLanguageServer(context, interpreterManager, output);
  const runner = new PythonRunner(interpreterManager, output);
  const linter = new RuffLinter(output);
  const testingView = new PythonTestingViewProvider(interpreterManager, output);
  activeLanguageServer = languageServer;

  const register = (command: string, action: (...args: any[]) => Promise<void> | void): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async (...args: any[]) => {
        try {
          await action(...args);
        } catch (error) {
          const text = message(error);
          output.appendLine(`[${command}] ${text}`);
          void vscode.window.showErrorMessage(`Python: ${text}`);
        }
      })
    );
  };

  register('mrcode.python.selectInterpreter', () => interpreterManager.selectInterpreter());
  register('mrcode.python.refreshInterpreters', async () => {
    await interpreterManager.refresh();
    void vscode.window.showInformationMessage('Python: interpreter list refreshed.');
  });
  register('mrcode.python.createEnvironment', () => interpreterManager.createEnvironment());
  register('mrcode.python.installPackages', () => interpreterManager.installPackages());
  register('mrcode.python.runFile', (resource?: vscode.Uri) => runner.runFile(resource));
  register('mrcode.python.runSelection', () => runner.runSelection());
  register('mrcode.python.startRepl', () => runner.startRepl());
  register('mrcode.python.restartLanguageServer', async () => {
    await languageServer.restart();
    void vscode.window.showInformationMessage('Python: language server restarted.');
  });
  register('mrcode.python.showLanguageServerOutput', () => {
    output.show(true);
  });
  register('mrcode.python.organizeImports', () => linter.fixDocument(true));
  register('mrcode.python.fixAll', () => linter.fixDocument(false));
  register('mrcode.python.lintFile', () => linter.lintActive());
  register('mrcode.python.runTests', async () => {
    await vscode.commands.executeCommand('mrcode.python.testingView.focus');
    await testingView.discover();
    await testingView.runTests();
  });
  register('mrcode.python.runCurrentTestFile', async () => {
    const editor = vscode.window.activeTextEditor;
    if (!editor || editor.document.languageId !== 'python') {
      void vscode.window.showInformationMessage('Python: open a Python test file first.');
      return;
    }
    await vscode.commands.executeCommand('mrcode.python.testingView.focus');
    await testingView.discover();
    await testingView.runTests(editor.document.uri.fsPath);
  });

  context.subscriptions.push(
    output,
    interpreterManager,
    languageServer,
    linter,
    testingView,
    vscode.window.registerWebviewViewProvider(PythonTestingViewProvider.viewType, testingView, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    ...languageServer.registerProviders(),
    ...languageServer.registerEvents()
  );

  await interpreterManager.initialize();

  const hasOpenPython = (vscode.workspace.textDocuments ?? []).some(
    (document) => document.languageId === 'python'
  );
  if (hasOpenPython) {
    void languageServer.start();
  }

  return {
    getInterpreter: () => interpreterManager.getInterpreter(),
    getInterpreterPath: () => interpreterManager.getInterpreterPath(),
    onDidChangeInterpreter: interpreterManager.onDidChangeInterpreter,
  };
}

export async function deactivate(): Promise<void> {
  const server = activeLanguageServer;
  activeLanguageServer = undefined;
  if (server) {
    await server.stop();
  }
}
