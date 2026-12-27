import { basename, dirname } from 'node:path';
import * as vscode from 'vscode';

const CURRENT_SECTION = 'mrcode.cpp';

export type CompilerKind = 'c' | 'cpp';

export interface CppSettings {
  languageServer: 'clangd' | 'none';
  clangdPath: string;
  compilerPath: string;
  cCompilerPath: string;
  cppCompilerPath: string;
  cStandard: string;
  cppStandard: string;
  includePath: string[];
  defines: string[];
  compileFlags: string[];
  buildDirectory: string;
  runArgs: string[];
  compileCommandsDir: string;
  backgroundIndex: boolean;
  clangTidy: boolean;
  completionStyle: 'detailed' | 'bundled';
  headerInsertion: 'iwyu' | 'never';
  fallbackStyle: string;
  clangdArguments: string[];
}

function read<T>(key: string, fallback: T): T {
  const current = vscode.workspace.getConfiguration(CURRENT_SECTION).get<T>(key);
  return current !== undefined ? current : fallback;
}

function readStringArray(key: string, fallback: string[] = []): string[] {
  return read<string[]>(key, fallback)
    .filter((entry): entry is string => typeof entry === 'string' && entry.trim().length > 0)
    .map((entry) => entry.trim());
}

export function getSettings(): CppSettings {
  const languageServer = read<string>('languageServer', 'clangd');
  const completionStyle = read<string>('completionStyle', 'detailed');
  const headerInsertion = read<string>('headerInsertion', 'iwyu');
  return {
    languageServer: languageServer === 'none' ? 'none' : 'clangd',
    clangdPath: read<string>('clangdPath', '').trim(),
    compilerPath: read<string>('compilerPath', '').trim(),
    cCompilerPath: read<string>('cCompilerPath', '').trim(),
    cppCompilerPath: read<string>('cppCompilerPath', '').trim(),
    cStandard: read<string>('cStandard', 'c17'),
    cppStandard: read<string>('cppStandard', 'c++17'),
    includePath: readStringArray('includePath'),
    defines: readStringArray('defines'),
    compileFlags: readStringArray('compileFlags'),
    buildDirectory: read<string>('buildDirectory', '${workspaceFolder}/.mrcode/build').trim() || '${workspaceFolder}/.mrcode/build',
    runArgs: readStringArray('runArgs'),
    compileCommandsDir: read<string>('compileCommandsDir', '').trim(),
    backgroundIndex: read<boolean>('backgroundIndex', true),
    clangTidy: read<boolean>('clangTidy', false),
    completionStyle: completionStyle === 'bundled' ? 'bundled' : 'detailed',
    headerInsertion: headerInsertion === 'never' ? 'never' : 'iwyu',
    fallbackStyle: read<string>('fallbackStyle', 'LLVM'),
    clangdArguments: readStringArray('clangdArguments'),
  };
}

export function workspaceRoots(): string[] {
  const folders = vscode.workspace.workspaceFolders;
  if (folders && folders.length > 0) {
    return folders.map((folder) => folder.uri.fsPath).filter(Boolean);
  }
  return vscode.workspace.rootPath ? [vscode.workspace.rootPath] : [];
}

export function compilerKindForPath(filePath?: string, languageId?: string): CompilerKind {
  if (languageId === 'c') return 'c';
  if (languageId === 'cpp') return 'cpp';
  if (filePath && /\.c$/i.test(filePath)) return 'c';
  return 'cpp';
}

export function isCppSourceFile(filePath: string): boolean {
  return /\.(c|cc|cp|cpp|cxx|c\+\+)$/i.test(filePath);
}

export function isCppDocument(document: vscode.TextDocument): boolean {
  return document.languageId === 'c' || document.languageId === 'cpp';
}

export interface VariableContext {
  workspaceFolder?: string;
  file?: string;
  env?: NodeJS.ProcessEnv;
}

export function expandVariables(value: string, context: VariableContext): string {
  const file = context.file ?? '';
  const workspace = context.workspaceFolder ?? '';
  const env = context.env ?? process.env;
  return value.replace(/\$\{([^}]+)\}/g, (match, rawName: string) => {
    const name = rawName.trim();
    if (name === 'workspaceFolder' || name === 'workspaceRoot') return workspace;
    if (name === 'file') return file;
    if (name === 'fileDirname') return file ? dirname(file) : workspace;
    if (name === 'fileBasename') return file ? basename(file) : '';
    if (name === 'fileBasenameNoExtension') {
      if (!file) return '';
      return basename(file).replace(/\.[^.]+$/, '');
    }
    if (name === 'fileExtname') {
      if (!file) return '';
      const base = basename(file);
      const index = base.lastIndexOf('.');
      return index >= 0 ? base.slice(index) : '';
    }
    if (name === 'relativeFile') {
      if (!file || !workspace) return file;
      const normalized = workspace.replace(/[\\/]+$/, '');
      return file.startsWith(normalized) ? file.slice(normalized.length + 1) : file;
    }
    if (name.startsWith('env:')) return env[name.slice(4)] ?? '';
    return match;
  });
}

export function splitFlags(input: string): string[] {
  const result: string[] = [];
  let current = '';
  let quote: string | null = null;
  let escaped = false;
  for (const character of input) {
    if (escaped) {
      current += character;
      escaped = false;
      continue;
    }
    if (character === '\\' && quote !== "'") {
      escaped = true;
      continue;
    }
    if (quote) {
      if (character === quote) quote = null;
      else current += character;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (/\s/.test(character)) {
      if (current) {
        result.push(current);
        current = '';
      }
      continue;
    }
    current += character;
  }
  if (current) result.push(current);
  return result;
}

export function quoteShell(value: string): string {
  if (/^[A-Za-z0-9_./:@%+=,-]+$/.test(value)) return value;
  if (process.platform === 'win32') {
    return `"${value.replace(/"/g, '\\"')}"`;
  }
  return `'${value.replace(/'/g, `'\\''`)}'`;
}
