import { basename, dirname, delimiter, join } from 'node:path';
import * as vscode from 'vscode';

interface PythonExtensionApi {
  getInterpreter?: () => { path: string; version?: string } | undefined;
  getInterpreterPath?: () => string | undefined;
}

let extensionPath = '';
let vendorPath = '';

function configValue<T>(key: string, fallback: T): T {
  const value = vscode.workspace.getConfiguration('mrcode.python.debug').get<T>(key);
  return value !== undefined ? value : fallback;
}

async function resolveInterpreter(): Promise<string> {
  try {
    const extension = (vscode.extensions.getExtension<PythonExtensionApi>('MostafaRastegar.mrcode-python') ?? vscode.extensions.getExtension<PythonExtensionApi>('MostafaRastegar.python') ?? vscode.extensions.getExtension<PythonExtensionApi>('mrcode.python'));
    if (extension) {
      const api = extension.isActive ? extension.exports : await extension.activate();
      const fromApi = api?.getInterpreterPath?.() ?? api?.getInterpreter?.()?.path;
      if (fromApi) return fromApi;
    }
  } catch {
    // fall back to settings below
  }
  const configured =
    vscode.workspace.getConfiguration('mrcode.python').get<string>('defaultInterpreterPath');
  if (configured && configured.trim()) return configured.trim();
  return process.platform === 'win32' ? 'python' : 'python3';
}

function substitute(value: string, folder?: vscode.WorkspaceFolder): string {
  const active = vscode.window.activeTextEditor;
  const document = active?.document;
  const filePath = document?.uri.scheme === 'file' ? document.uri.fsPath : '';
  const workspacePath = folder?.uri.fsPath ?? vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ?? '';
  return value
    .replace(/\$\{workspaceFolder\}/g, workspacePath)
    .replace(/\$\{workspaceRoot\}/g, workspacePath)
    .replace(/\$\{file\}/g, filePath)
    .replace(/\$\{fileBasename\}/g, filePath ? basename(filePath) : '')
    .replace(/\$\{fileBasenameNoExtension\}/g, filePath ? basename(filePath).replace(/\.[^.]+$/, '') : '')
    .replace(/\$\{fileDirname\}/g, filePath ? dirname(filePath) : '')
    .replace(/\$\{fileExtname\}/g, filePath ? filePath.slice(filePath.lastIndexOf('.')) : '')
    .replace(/\$\{relativeFile\}/g, filePath && workspacePath ? filePath.slice(workspacePath.length + 1) : filePath)
    .replace(/\$\{cwd\}/g, workspacePath)
    .replace(/\$\{env:([^}]+)\}/g, (_match, name: string) => process.env[name] ?? '');
}

function substituteConfig<T>(value: T, folder?: vscode.WorkspaceFolder): T {
  if (typeof value === 'string') return substitute(value, folder) as T;
  if (Array.isArray(value)) return value.map((item) => substituteConfig(item, folder)) as T;
  if (value && typeof value === 'object') {
    const result: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      result[key] = substituteConfig(entry, folder);
    }
    return result as T;
  }
  return value;
}

function createProvider(): vscode.DebugConfigurationProvider {
  return {
    provideDebugConfigurations(folder) {
      const editor = vscode.window.activeTextEditor;
      const hasPython = editor?.document.languageId === 'python';
      const configs: vscode.DebugConfiguration[] = [];
      if (hasPython) {
        configs.push({
          type: 'python',
          request: 'launch',
          name: 'Python: Current File',
          program: '${file}',
          console: configValue('console', 'internalConsole'),
          justMyCode: configValue('justMyCode', true),
          stopOnEntry: configValue('stopOnEntry', false),
        });
      }
      configs.push({
        type: 'python',
        request: 'launch',
        name: 'Python: Module',
        module: 'module_name',
        console: configValue('console', 'internalConsole'),
        justMyCode: configValue('justMyCode', true),
      });
      configs.push({
        type: 'python',
        request: 'attach',
        name: 'Python: Attach',
        host: '127.0.0.1',
        port: 5678,
        justMyCode: configValue('justMyCode', true),
      });
      void folder;
      return Promise.resolve(configs);
    },
    async resolveDebugConfiguration(folder, config) {
      const active = vscode.window.activeTextEditor;
      if (!config.type) config.type = 'python';
      if (!config.request) config.request = 'launch';
      if (!config.name) config.name = 'Python: Current File';
      if (config.request === 'launch') {
        const hasCode =
          Array.isArray(config.code) ? config.code.length > 0 : typeof config.code === 'string' && config.code.trim().length > 0;
        const program = typeof config.program === 'string' ? config.program.trim() : '';
        const moduleName = typeof config.module === 'string' ? config.module.trim() : '';
        if (hasCode) {
          delete config.program;
          delete config.module;
        } else if (moduleName) {
          delete config.program;
          delete config.code;
        } else if (program) {
          delete config.module;
          delete config.code;
        } else {
          if (!active || active.document.languageId !== 'python') {
            void vscode.window.showErrorMessage(
              'Python: open a Python file or specify program/module in the debug configuration.'
            );
            return undefined;
          }
          config.program = active.document.uri.fsPath;
          delete config.module;
          delete config.code;
        }
        const interpreter = await resolveInterpreter();
        config.python = interpreter;
        if (!config.cwd) {
          config.cwd =
            folder?.uri.fsPath ??
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ??
            (typeof config.program === 'string' && config.program
              ? dirname(config.program)
              : undefined);
        }
        if (config.console === undefined) config.console = configValue('console', 'internalConsole');
        if (config.justMyCode === undefined) config.justMyCode = configValue('justMyCode', true);
        if (config.stopOnEntry === undefined) config.stopOnEntry = configValue('stopOnEntry', false);
      }
      return config;
    },
    resolveDebugConfigurationWithSubstitutedVariables(folder, config) {
      return Promise.resolve(substituteConfig(config, folder));
    },
  };
}

function createAdapterDescriptor(session: vscode.DebugSession): vscode.DebugAdapterDescriptor {
  const configured = session.configuration?.python;
  const interpreter =
    (typeof configured === 'string' && configured) ||
    vscode.workspace.getConfiguration('mrcode.python').get<string>('defaultInterpreterPath') ||
    (process.platform === 'win32' ? 'python' : 'python3');
  const basePythonPath = process.env.PYTHONPATH ?? '';
  const pythonPath = basePythonPath ? `${vendorPath}${delimiter}${basePythonPath}` : vendorPath;
  const cwd =
    typeof session.configuration?.cwd === 'string' && session.configuration.cwd
      ? session.configuration.cwd
      : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  return new vscode.DebugAdapterExecutable(interpreter, ['-m', 'debugpy.adapter'], {
    cwd,
    env: {
      PYTHONPATH: pythonPath,
      PYTHONUNBUFFERED: '1',
    },
  });
}

async function debugActiveFile(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'python') {
    void vscode.window.showErrorMessage('Python: open a Python file to debug.');
    return;
  }
  if (editor.document.isDirty) await editor.document.save();
  const folder = vscode.workspace.workspaceFolders?.[0];
  const config: vscode.DebugConfiguration = {
    type: 'python',
    request: 'launch',
    name: 'Python: Current File',
    program: editor.document.uri.fsPath,
    console: configValue('console', 'internalConsole'),
    justMyCode: configValue('justMyCode', true),
    stopOnEntry: configValue('stopOnEntry', false),
  };
  const started = await vscode.debug.startDebugging(folder, config);
  if (!started) {
    void vscode.window.showErrorMessage('Python: failed to start the debugger.');
  }
}

async function debugSelection(): Promise<void> {
  const editor = vscode.window.activeTextEditor;
  if (!editor || editor.document.languageId !== 'python') {
    void vscode.window.showErrorMessage('Python: open a Python file to debug a selection.');
    return;
  }
  const selection = editor.selection;
  const text = selection.isEmpty
    ? editor.document.lineAt(selection.active.line).text
    : editor.document.getText(selection);
  if (!text.trim()) return;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const config: vscode.DebugConfiguration = {
    type: 'python',
    request: 'launch',
    name: 'Python: Selection',
    code: text.split(/\r?\n/),
    console: configValue('console', 'internalConsole'),
    justMyCode: configValue('justMyCode', true),
  };
  const started = await vscode.debug.startDebugging(folder, config);
  if (!started) {
    void vscode.window.showErrorMessage('Python: failed to start the debugger.');
  }
}

export function activate(context: vscode.ExtensionContext): void {
  extensionPath = context.extensionPath;
  vendorPath = join(extensionPath, 'dist', 'vendor');

  const register = (command: string, action: () => Promise<void>): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        try {
          await action();
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          void vscode.window.showErrorMessage(`Python Debugger: ${message}`);
        }
      })
    );
  };

  register('mrcode.python.debugFile', debugActiveFile);
  register('mrcode.python.debugSelection', debugSelection);

  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('python', createProvider()),
    vscode.debug.registerDebugAdapterDescriptorFactory('python', {
      createDebugAdapterDescriptor(session) {
        return Promise.resolve(createAdapterDescriptor(session));
      },
    })
  );
}

export function deactivate(): void {}
