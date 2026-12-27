import { execFile } from 'node:child_process';
import { mkdirSync, statSync } from 'node:fs';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import * as vscode from 'vscode';
import {
  compilerKindForPath,
  expandVariables,
  getSettings,
  isCppSourceFile,
  quoteShell,
  splitFlags,
  workspaceRoots,
  type CompilerKind,
} from '../config';
import type { CompilerManager } from './manager';
import type { BuildResult, CppCompiler } from './types';

const execFileAsync = promisify(execFile);

function resolveFromRoot(value: string, root: string, fallbackDir: string): string {
  const expanded = value.startsWith('~')
    ? join(process.env.HOME ?? process.env.USERPROFILE ?? '', value.slice(1))
    : value;
  if (isAbsolute(expanded)) return expanded;
  const base = root || fallbackDir;
  return base ? resolve(base, expanded) : expanded;
}

export function cppCompilerFlags(
  compiler: CppCompiler | undefined,
  kind: CompilerKind,
  sourcePath: string,
  root: string
): string[] {
  const settings = getSettings();
  const fileContext = { workspaceFolder: root, file: sourcePath, env: process.env };
  const flags: string[] = [];
  const standard = kind === 'c' ? settings.cStandard : settings.cppStandard;
  if (standard) flags.push(`-std=${standard}`);
  for (const include of settings.includePath) {
    const expanded = expandVariables(include, fileContext);
    flags.push(`-I${resolveFromRoot(expanded, root, dirname(sourcePath))}`);
  }
  for (const define of settings.defines) {
    const expanded = expandVariables(define, fileContext);
    flags.push(expanded.startsWith('-D') ? expanded : `-D${expanded}`);
  }
  for (const entry of settings.compileFlags) {
    flags.push(...splitFlags(expandVariables(entry, fileContext)));
  }
  void compiler;
  return flags;
}

export class CppBuilder {
  constructor(
    private readonly compilerManager: CompilerManager,
    private readonly output: vscode.OutputChannel
  ) {}

  private async compilerFor(sourcePath: string): Promise<CppCompiler> {
    const kind: CompilerKind = compilerKindForPath(sourcePath);
    const compiler = await this.compilerManager.ensureCompiler(kind);
    if (!compiler) {
      throw new Error(
        `No ${kind === 'c' ? 'C' : 'C++'} compiler found. Install gcc/g++ or clang/clang++, or set mrcode.cpp.compilerPath.`
      );
    }
    return compiler;
  }

  async buildFile(sourcePath: string, options: { debug?: boolean } = {}): Promise<BuildResult> {
    if (!isCppSourceFile(sourcePath)) {
      throw new Error('Open a C or C++ source file (.c, .cc, .cpp, .cxx) to build.');
    }
    const roots = workspaceRoots();
    const root = roots[0] ?? dirname(sourcePath);
    const compiler = await this.compilerFor(sourcePath);
    const settings = getSettings();
    const context = { workspaceFolder: root, file: sourcePath, env: process.env };
    const expandedBuildDir = expandVariables(settings.buildDirectory, context);
    const buildDir = resolveFromRoot(expandedBuildDir, root, dirname(sourcePath));
    mkdirSync(buildDir, { recursive: true });
    try {
      if (!statSync(buildDir).isDirectory()) {
        throw new Error(`Build path is not a directory: ${buildDir}`);
      }
    } catch (error) {
      if (error instanceof Error && error.message.startsWith('Build path')) throw error;
    }
    const baseName = basename(sourcePath).replace(/\.[^.]+$/, '');
    const executablePath = join(buildDir, process.platform === 'win32' ? `${baseName}.exe` : baseName);
    const args = [
      ...cppCompilerFlags(compiler, compiler.kind, sourcePath, root),
      '-g',
      ...(options.debug ? ['-O0'] : []),
      sourcePath,
      '-o',
      executablePath,
    ];
    const command = `${quoteShell(compiler.path)} ${args.map(quoteShell).join(' ')}`;
    this.output.appendLine(`Build: ${command}`);
    try {
      const { stdout, stderr } = await execFileAsync(compiler.path, args, {
        cwd: root,
        timeout: 120000,
        windowsHide: true,
        maxBuffer: 8 * 1024 * 1024,
      });
      if (stdout.trim()) this.output.appendLine(stdout.trim());
      if (stderr.trim()) this.output.appendLine(stderr.trim());
    } catch (error) {
      const record = error as {
        stdout?: string;
        stderr?: string;
        message?: string;
      };
      const details = `${record.stderr ?? ''}\n${record.stdout ?? ''}`.trim() || record.message || String(error);
      this.output.appendLine(details);
      throw new Error(`Build failed:\n${details.slice(0, 2000)}`);
    }
    this.output.appendLine(`Built ${executablePath}`);
    return { executablePath, command, compiler };
  }

  private async resolveSourcePath(resource?: vscode.Uri): Promise<{ sourcePath: string; document?: vscode.TextDocument }> {
    if (resource?.fsPath) {
      const document = (vscode.workspace.textDocuments ?? []).find(
        (entry) => entry.uri.fsPath === resource.fsPath
      );
      if (document?.isDirty) await document.save();
      return { sourcePath: resource.fsPath, document };
    }
    const editor = vscode.window.activeTextEditor;
    if (!editor || (editor.document.languageId !== 'c' && editor.document.languageId !== 'cpp')) {
      throw new Error('Open a C/C++ file first.');
    }
    if (editor.document.isDirty) await editor.document.save();
    return { sourcePath: editor.document.uri.fsPath, document: editor.document };
  }

  async buildActive(resource?: vscode.Uri): Promise<BuildResult> {
    const { sourcePath } = await this.resolveSourcePath(resource);
    return this.buildFile(sourcePath, { debug: true });
  }

  async runFile(resource?: vscode.Uri): Promise<void> {
    const { sourcePath } = await this.resolveSourcePath(resource);
    const result = await this.buildFile(sourcePath, { debug: true });
    const roots = workspaceRoots();
    const cwd = roots[0] ?? dirname(sourcePath);
    const settings = getSettings();
    const args = settings.runArgs.map((entry) =>
      expandVariables(entry, { workspaceFolder: cwd, file: sourcePath, env: process.env })
    );
    const terminal = vscode.window.createTerminal({ name: 'C/C++', cwd });
    terminal.show();
    const command = `${quoteShell(result.executablePath)}${
      args.length > 0 ? ` ${args.map(quoteShell).join(' ')}` : ''
    }`;
    terminal.sendText(command, true);
    this.output.appendLine(`Run: ${command}`);
  }
}
