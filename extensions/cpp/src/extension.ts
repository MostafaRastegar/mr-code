import { basename } from 'node:path';
import * as vscode from 'vscode';
import { CppBuilder } from './compiler/builder';
import { CompilerManager } from './compiler/manager';
import type { BuildResult, CompilerKind, CppCompiler } from './compiler/types';
import { isCppDocument } from './config';
import { CppLanguageServer } from './lsp/manager';

export interface CppExtensionApi {
  getCompiler(kind: CompilerKind): CppCompiler | undefined;
  getCompilerPath(kind: CompilerKind): string | undefined;
  getCompilers(): CppCompiler[];
  buildFile(sourcePath: string, options?: { debug?: boolean }): Promise<BuildResult>;
  onDidChangeCompiler: vscode.Event<void>;
}

let activeLanguageServer: CppLanguageServer | undefined;

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export async function activate(context: vscode.ExtensionContext): Promise<CppExtensionApi> {
  const output = vscode.window.createOutputChannel('C/C++');
  const compilerManager = new CompilerManager(context, output);
  const builder = new CppBuilder(compilerManager, output);
  const languageServer = new CppLanguageServer(context, compilerManager, output);
  activeLanguageServer = languageServer;

  const register = (command: string, action: (...args: any[]) => Promise<void> | void): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async (...args: any[]) => {
        try {
          await action(...args);
        } catch (error) {
          const text = message(error);
          output.appendLine(`[${command}] ${text}`);
          void vscode.window.showErrorMessage(`C/C++: ${text}`);
        }
      })
    );
  };

  register('mrcode.cpp.selectCompiler', () => compilerManager.selectCompiler());
  register('mrcode.cpp.buildFile', async (resource?: vscode.Uri) => {
    const result = await builder.buildActive(resource);
    void vscode.window.showInformationMessage(
      `C/C++: built ${basename(result.executablePath)}`
    );
  });
  register('mrcode.cpp.runFile', (resource?: vscode.Uri) => builder.runFile(resource));
  register('mrcode.cpp.restartLanguageServer', async () => {
    await languageServer.restart();
    void vscode.window.showInformationMessage('C/C++: language server restarted.');
  });
  register('mrcode.cpp.showLanguageServerOutput', () => {
    output.show(true);
  });

  context.subscriptions.push(
    output,
    compilerManager,
    languageServer,
    ...languageServer.registerProviders(),
    ...languageServer.registerEvents()
  );

  await compilerManager.initialize();

  const hasOpenCpp = (vscode.workspace.textDocuments ?? []).some(
    (document) => isCppDocument(document)
  );
  if (hasOpenCpp) {
    void languageServer.start();
  }

  return {
    getCompiler: (kind) => compilerManager.getCompiler(kind),
    getCompilerPath: (kind) => compilerManager.getCompilerPath(kind),
    getCompilers: () => compilerManager.getCompilers(),
    buildFile: (sourcePath, options) => builder.buildFile(sourcePath, options),
    onDidChangeCompiler: compilerManager.onDidChangeCompiler,
  };
}

export async function deactivate(): Promise<void> {
  const server = activeLanguageServer;
  activeLanguageServer = undefined;
  if (server) await server.stop();
}
