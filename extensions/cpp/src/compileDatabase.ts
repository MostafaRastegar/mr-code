import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { dirname, extname, isAbsolute, join } from 'node:path';
import type * as vscode from 'vscode';
import { cppCompilerFlags } from './compiler/builder';
import type { CompilerManager } from './compiler/manager';
import { compilerKindForPath, expandVariables, getSettings, workspaceRoots } from './config';
import type { CompilerKind } from './config';

const SOURCE_EXTENSIONS = new Set([
  '.c',
  '.cc',
  '.cp',
  '.cpp',
  '.cxx',
  '.c++',
  '.h',
  '.hh',
  '.hpp',
  '.hxx',
]);

const SKIPPED_DIRECTORIES = new Set([
  'node_modules',
  '.git',
  '.hg',
  '.svn',
  'build',
  'out',
  'dist',
  'target',
  '.cache',
  '.mrcode',
]);

export interface CompileDatabaseInfo {
  directory: string;
  generated: boolean;
}

function collectSourceFiles(root: string, maxFiles = 5000): string[] {
  const files: string[] = [];
  const visit = (directory: string, depth: number): void => {
    if (depth > 10 || files.length >= maxFiles) return;
    let entries;
    try {
      entries = readdirSync(directory, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (files.length >= maxFiles) return;
      if (entry.isDirectory()) {
        if (SKIPPED_DIRECTORIES.has(entry.name)) continue;
        visit(join(directory, entry.name), depth + 1);
        continue;
      }
      if (!entry.isFile()) continue;
      if (SOURCE_EXTENSIONS.has(extname(entry.name).toLowerCase())) {
        files.push(join(directory, entry.name));
      }
    }
  };
  visit(root, 0);
  return files;
}

function generatedDirectory(context: vscode.ExtensionContext, roots: string[]): string {
  const storage = context.storageUri?.fsPath || context.globalStorageUri.fsPath;
  const hash = createHash('sha256')
    .update(roots.join('\n') || 'no-workspace')
    .digest('hex')
    .slice(0, 12);
  return join(storage, 'cpp-compile-db', hash);
}

function resolveConfiguredDirectory(value: string, root: string): string | undefined {
  const expanded = expandVariables(value, { workspaceFolder: root, env: process.env });
  if (!expanded) return undefined;
  const directory = isAbsolute(expanded) ? expanded : root ? join(root, expanded) : expanded;
  return existsSync(directory) ? directory : undefined;
}

export function resolveCompileDatabase(
  context: vscode.ExtensionContext,
  compilerManager: CompilerManager,
  roots: string[] = workspaceRoots()
): CompileDatabaseInfo | undefined {
  const settings = getSettings();
  const root = roots[0] ?? '';
  if (settings.compileCommandsDir) {
    const configured = resolveConfiguredDirectory(settings.compileCommandsDir, root);
    if (configured) return { directory: configured, generated: false };
  }
  for (const folder of roots) {
    if (existsSync(join(folder, 'compile_commands.json'))) {
      return { directory: folder, generated: false };
    }
    const buildFolder = join(folder, 'build');
    if (existsSync(join(buildFolder, 'compile_commands.json'))) {
      return { directory: buildFolder, generated: false };
    }
    const outFolder = join(folder, 'out');
    if (existsSync(join(outFolder, 'compile_commands.json'))) {
      return { directory: outFolder, generated: false };
    }
  }
  if (roots.length === 0) return undefined;
  const files = roots.flatMap((folder) => collectSourceFiles(folder));
  if (files.length === 0) return undefined;
  const directory = generatedDirectory(context, roots);
  mkdirSync(directory, { recursive: true });
  const entries = files.map((file) => {
    const kind: CompilerKind = compilerKindForPath(file);
    const compiler = compilerManager.getCompiler(kind);
    const compilerPath =
      compiler?.path ??
      compilerManager.getCompilerPath(kind) ??
      (kind === 'c' ? 'gcc' : 'g++');
    const flags = cppCompilerFlags(compiler, kind, file, root);
    return {
      directory: root || dirname(file),
      file,
      arguments: [compilerPath, ...flags, '-c', file],
    };
  });
  writeFileSync(
    join(directory, 'compile_commands.json'),
    `${JSON.stringify(entries, null, 2)}\n`,
    'utf8'
  );
  return { directory, generated: true };
}
