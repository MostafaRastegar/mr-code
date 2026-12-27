import * as vscode from 'vscode';

const CURRENT_SECTION = 'mrcode.python';

function read<T>(key: string, fallback: T): T {
  const current = vscode.workspace.getConfiguration(CURRENT_SECTION).get<T>(key);
  return current !== undefined ? current : fallback;
}

export interface PythonSettings {
  languageServer: 'basedpyright' | 'none';
  interpreterPath: string;
  activateEnvironment: boolean;
  typeCheckingMode: string;
  diagnosticMode: 'openFilesOnly' | 'workspace';
  extraPaths: string[];
  exclude: string[];
  lintingEnabled: boolean;
  lintingSelect: string[];
  ruffPath: string;
  testFramework: 'auto' | 'pytest' | 'unittest';
  pytestPath: string;
}

export function getSettings(): PythonSettings {
  const languageServer = read<string>('languageServer', 'basedpyright');
  const diagnosticMode = read<string>('analysis.diagnosticMode', 'openFilesOnly');
  const framework = read<string>('testing.framework', 'auto');
  return {
    languageServer: languageServer === 'none' ? 'none' : 'basedpyright',
    interpreterPath: read<string>('defaultInterpreterPath', ''),
    activateEnvironment: read<boolean>('terminal.activateEnvironment', true),
    typeCheckingMode: read<string>('analysis.typeCheckingMode', 'basic'),
    diagnosticMode: diagnosticMode === 'workspace' ? 'workspace' : 'openFilesOnly',
    extraPaths: read<string[]>('analysis.extraPaths', []).filter(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0
    ),
    exclude: read<string[]>('analysis.exclude', []).filter(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0
    ),
    lintingEnabled: read<boolean>('linting.enabled', true),
    lintingSelect: read<string[]>('linting.select', ['E4', 'E7', 'E9', 'F']).filter(
      (entry): entry is string => typeof entry === 'string' && entry.length > 0
    ),
    ruffPath: read<string>('linting.executable', 'ruff'),
    testFramework:
      framework === 'pytest' || framework === 'unittest' ? framework : 'auto',
    pytestPath: read<string>('testing.pytestPath', 'pytest'),
  };
}

export function workspaceRoots(): string[] {
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return folders.map((folder) => folder.uri.fsPath).filter(Boolean);
  }
  return vscode.workspace.rootPath ? [vscode.workspace.rootPath] : [];
}
