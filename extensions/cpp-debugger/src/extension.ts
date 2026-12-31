import { execFileSync } from 'node:child_process';
import { existsSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, delimiter, dirname, join } from 'node:path';
import * as vscode from 'vscode';

interface CppExtensionApi {
  buildFile(
    sourcePath: string,
    options?: { debug?: boolean }
  ): Promise<{ executablePath: string; command: string }>;
}

interface DebugConfig {
  type?: string;
  name?: string;
  request?: string;
  program?: string;
  sourceFile?: string;
  buildBeforeLaunch?: boolean;
  args?: string[];
  cwd?: string;
  environment?: unknown;
  env?: unknown;
  stopAtEntry?: boolean;
  stopAtBeginningOfMainSubprogram?: boolean;
  MIMode?: string;
  miDebuggerPath?: string;
  [key: string]: unknown;
}

const CPP_SOURCE_PATTERN = /\.(c|cc|cp|cpp|cxx|c\+\+)$/i;
let resolvedFailure = false;

function configValue<T>(key: string, fallback: T): T {
  const value = vscode.workspace.getConfiguration('mrcode.cpp.debug').get<T>(key);
  return value !== undefined ? value : fallback;
}

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function isCppLanguage(languageId: string): boolean {
  return languageId === 'c' || languageId === 'cpp';
}

async function cppApi(): Promise<CppExtensionApi | undefined> {
  const extension = (vscode.extensions.getExtension<CppExtensionApi>('MostafaRastegar.mrcode-cpp') ?? vscode.extensions.getExtension<CppExtensionApi>('MostafaRastegar.cpp') ?? vscode.extensions.getExtension<CppExtensionApi>('mrcode.cpp'));
  if (!extension) return undefined;
  try {
    return extension.isActive ? extension.exports : await extension.activate();
  } catch {
    return undefined;
  }
}

function isExecutable(path: string): boolean {
  try {
    const stat = statSync(path);
    if (!stat.isFile()) return false;
    if (process.platform === 'win32') return true;
    return (stat.mode & 0o111) !== 0;
  } catch {
    return false;
  }
}

function expandHome(value: string): string {
  if (value.startsWith('~')) return join(homedir(), value.slice(1));
  return value;
}

function findOnPath(name: string): string | undefined {
  if (name.includes('/') || name.includes('\\')) {
    const expanded = expandHome(name);
    return existsSync(expanded) ? expanded : undefined;
  }
  const names =
    process.platform === 'win32'
      ? [name, `${name}.exe`, `${name}.cmd`, `${name}.bat`]
      : [name];
  for (const directory of (process.env.PATH ?? '').split(delimiter)) {
    if (!directory) continue;
    for (const candidate of names) {
      const fullPath = join(directory, candidate);
      if (isExecutable(fullPath)) return fullPath;
    }
  }
  return undefined;
}

function resolveDebuggerPath(config: DebugConfig): string | undefined {
  const configured =
    (typeof config.miDebuggerPath === 'string' && config.miDebuggerPath.trim()) ||
    configValue('debuggerPath', '') ||
    'gdb';
  return findOnPath(configured);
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
    .replace(/\$\{fileDirname\}/g, filePath ? dirname(filePath) : workspacePath)
    .replace(/\$\{fileExtname\}/g, filePath && filePath.lastIndexOf('.') >= 0 ? filePath.slice(filePath.lastIndexOf('.')) : '')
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

function environmentToObject(value: unknown): Record<string, string> | undefined {
  if (Array.isArray(value)) {
    const result: Record<string, string> = {};
    for (const entry of value) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as { name?: unknown; value?: unknown };
      if (typeof record.name === 'string' && record.name.trim()) {
        result[record.name] = record.value === undefined ? '' : String(record.value);
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  if (value && typeof value === 'object') {
    const result: Record<string, string> = {};
    for (const [key, entry] of Object.entries(value as Record<string, unknown>)) {
      if (typeof entry === 'string' || typeof entry === 'number' || typeof entry === 'boolean') {
        result[key] = String(entry);
      }
    }
    return Object.keys(result).length > 0 ? result : undefined;
  }
  return undefined;
}

function failConfiguration(text: string): undefined {
  resolvedFailure = true;
  void vscode.window.showErrorMessage(`C/C++ Debugger: ${text}`);
  return undefined;
}

function createProvider(): vscode.DebugConfigurationProvider {
  return {
    provideDebugConfigurations(folder) {
      const editor = vscode.window.activeTextEditor;
      const hasCpp = editor && isCppLanguage(editor.document.languageId);
      const configs: vscode.DebugConfiguration[] = [];
      if (hasCpp) {
        configs.push({
          type: 'cppdbg',
          request: 'launch',
          name: 'C/C++: Current File',
          program: '${fileDirname}/${fileBasenameNoExtension}',
          sourceFile: '${file}',
          buildBeforeLaunch: configValue('buildBeforeLaunch', true),
          args: [],
          cwd: '${workspaceFolder}',
          stopAtEntry: configValue('stopAtEntry', false),
          MIMode: 'gdb',
        });
      }
      configs.push({
        type: 'cppdbg',
        request: 'launch',
        name: 'C/C++: Launch',
        program: '${workspaceFolder}/a.out',
        args: [],
        cwd: '${workspaceFolder}',
        stopAtEntry: configValue('stopAtEntry', false),
        MIMode: 'gdb',
      });
      void folder;
      return Promise.resolve(configs);
    },
    async resolveDebugConfiguration(folder, rawConfig) {
      const config = rawConfig as DebugConfig;
      const active = vscode.window.activeTextEditor;
      if (!config.type) config.type = 'cppdbg';
      if (!config.request) config.request = 'launch';
      if (!config.name) config.name = 'C/C++: Current File';
      if (config.request === 'launch') {
        if (!config.program) {
          if (!active || !isCppLanguage(active.document.languageId)) {
            return failConfiguration(
              'open a C/C++ file or set program in the debug configuration.'
            );
          }
          config.program = active.document.uri.fsPath;
          config.sourceFile = active.document.uri.fsPath;
        }
        if (!config.sourceFile && typeof config.program === 'string' && CPP_SOURCE_PATTERN.test(config.program)) {
          config.sourceFile = config.program;
        }
        if (config.buildBeforeLaunch === undefined) {
          config.buildBeforeLaunch = configValue('buildBeforeLaunch', true);
        }
        if (config.stopAtEntry === undefined) {
          config.stopAtEntry = configValue('stopAtEntry', false);
        }
        if (!config.cwd) {
          config.cwd =
            folder?.uri.fsPath ??
            vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ??
            undefined;
        }
        if (!Array.isArray(config.args)) config.args = [];
      }
      return config as vscode.DebugConfiguration;
    },
    async resolveDebugConfigurationWithSubstitutedVariables(folder, rawConfig) {
      const config = substituteConfig(rawConfig as DebugConfig, folder);
      if (config.request === 'attach') {
        const program = typeof config.program === 'string' ? config.program : '';
        const pid = config.pid ?? config.processId;
        if (!program && !pid) {
          return failConfiguration('attach configurations require program or pid.');
        }
        const debuggerPath = resolveDebuggerPath(config);
        if (!debuggerPath) {
          return failConfiguration(
            'GDB 14+ with DAP support was not found. Install gdb or set mrcode.cpp.debug.debuggerPath.'
          );
        }
        config.miDebuggerPath = debuggerPath;
        return config as vscode.DebugConfiguration;
      }

      let program = typeof config.program === 'string' ? config.program.trim() : '';
      const sourceFile =
        typeof config.sourceFile === 'string' && config.sourceFile.trim()
          ? config.sourceFile.trim()
          : CPP_SOURCE_PATTERN.test(program)
            ? program
            : '';
      if (config.buildBeforeLaunch !== false && sourceFile) {
        const api = await cppApi();
        if (!api) {
          return failConfiguration('the C/C++ extension (MostafaRastegar.mrcode-cpp) is not active.');
        }
        try {
          const result = await api.buildFile(sourceFile, { debug: true });
          program = result.executablePath;
        } catch (error) {
          return failConfiguration(message(error));
        }
      }
      if (!program) {
        return failConfiguration(
          'program is not set. Provide an executable path or a sourceFile to build.'
        );
      }
      if (!existsSync(program)) {
        return failConfiguration(
          `program not found: ${program}. Build the file first or enable buildBeforeLaunch.`
        );
      }
      config.program = program;
      if (!config.cwd) {
        config.cwd =
          folder?.uri.fsPath ??
          vscode.workspace.workspaceFolders?.[0]?.uri.fsPath ??
          dirname(program);
      }
      const env = environmentToObject(config.env) ?? environmentToObject(config.environment);
      if (env) {
        config.env = env;
      }
      if (config.stopAtBeginningOfMainSubprogram === undefined) {
        config.stopAtBeginningOfMainSubprogram = Boolean(config.stopAtEntry);
      }
      const debuggerPath = resolveDebuggerPath(config);
      if (!debuggerPath) {
        return failConfiguration(
          'GDB 14+ with DAP support was not found. Install gdb or set mrcode.cpp.debug.debuggerPath.'
        );
      }
      config.miDebuggerPath = debuggerPath;
      return config as vscode.DebugConfiguration;
    },
  };
}

function createAdapterDescriptor(session: vscode.DebugSession): vscode.DebugAdapterDescriptor | undefined {
  const config = session.configuration as unknown as DebugConfig;
  const debuggerPath = resolveDebuggerPath(config);
  if (!debuggerPath) return undefined;
  const cwd =
    typeof config.cwd === 'string' && config.cwd
      ? config.cwd
      : typeof config.program === 'string' && config.program
        ? dirname(config.program)
        : vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
  return new vscode.DebugAdapterExecutable(debuggerPath, ['-q', '-i=dap'], { cwd });
}

function describeDebuggerVersion(path: string): string {
  try {
    const output = execFileSync(path, ['--version'], {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
    });
    return output.split(/\r?\n/)[0] ?? '';
  } catch {
    return '';
  }
}

async function debugActiveFile(): Promise<void> {
  resolvedFailure = false;
  const editor = vscode.window.activeTextEditor;
  if (
    !editor ||
    !isCppLanguage(editor.document.languageId) ||
    !CPP_SOURCE_PATTERN.test(editor.document.uri.fsPath)
  ) {
    void vscode.window.showErrorMessage('C/C++ Debugger: open a C or C++ source file to debug.');
    return;
  }
  if (editor.document.isDirty) await editor.document.save();
  const filePath = editor.document.uri.fsPath;
  const folder = vscode.workspace.workspaceFolders?.[0];
  const debuggerSetting = configValue('debuggerPath', '') || 'gdb';
  const debuggerPath = findOnPath(debuggerSetting);
  if (!debuggerPath) {
    void vscode.window.showErrorMessage(
      'C/C++ Debugger: GDB 14+ with DAP support was not found. Install gdb or set mrcode.cpp.debug.debuggerPath.'
    );
    return;
  }
  const version = describeDebuggerVersion(debuggerPath);
  if (version) void vscode.window.setStatusBarMessage(`C/C++ Debugger: ${version}`, 2000);
  const config: vscode.DebugConfiguration = {
    type: 'cppdbg',
    request: 'launch',
    name: 'C/C++: Current File',
    program: filePath,
    sourceFile: filePath,
    buildBeforeLaunch: true,
    args: [],
    cwd: folder?.uri.fsPath ?? dirname(filePath),
    stopAtEntry: configValue('stopAtEntry', false),
    MIMode: 'gdb',
  };
  const started = await vscode.debug.startDebugging(folder, config);
  if (!started && !resolvedFailure) {
    void vscode.window.showErrorMessage('C/C++ Debugger: failed to start the debugger.');
  }
}

export function activate(context: vscode.ExtensionContext): void {
  const register = (command: string, action: () => Promise<void>): void => {
    context.subscriptions.push(
      vscode.commands.registerCommand(command, async () => {
        try {
          await action();
        } catch (error) {
          void vscode.window.showErrorMessage(`C/C++ Debugger: ${message(error)}`);
        }
      })
    );
  };

  register('mrcode.cpp.debugFile', debugActiveFile);

  context.subscriptions.push(
    vscode.debug.registerDebugConfigurationProvider('cppdbg', createProvider()),
    vscode.debug.registerDebugAdapterDescriptorFactory('cppdbg', {
      createDebugAdapterDescriptor(session) {
        return Promise.resolve(createAdapterDescriptor(session));
      },
    })
  );
}

export function deactivate(): void {}
