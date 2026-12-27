import { execFile } from 'node:child_process';
import { access, constants } from 'node:fs/promises';
import { existsSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import { expandVariables, workspaceRoots, type CppSettings } from '../config';
import type { CompilerCandidate, CompilerKind, CppCompiler } from './types';

const execFileAsync = promisify(execFile);
const isWindows = process.platform === 'win32';

const COMPILER_NAMES: Record<CompilerKind, string[]> = {
  c: ['gcc', 'clang', 'cc'],
  cpp: ['g++', 'clang++', 'c++'],
};

function executableName(name: string): string {
  if (!isWindows) return name;
  return /\.(exe|cmd|bat)$/i.test(name) ? name : `${name}.exe`;
}

export async function isExecutable(path: string): Promise<boolean> {
  if (!path) return false;
  try {
    await access(path, constants.X_OK);
    return true;
  } catch {
    return existsSync(path);
  }
}

function expandPath(value: string, roots: string[], kind: CompilerKind): string {
  let expanded = expandVariables(value.trim(), {
    workspaceFolder: roots[0] ?? '',
    env: process.env,
  });
  if (!expanded) return '';
  if (expanded.startsWith('~')) {
    expanded = join(homedir(), expanded.slice(1));
  }
  if (!isAbsolute(expanded)) {
    if (expanded.includes('/') || expanded.includes('\\')) {
      if (roots[0]) expanded = resolve(roots[0], expanded);
    }
  }
  if (!expanded) return '';
  void kind;
  return expanded;
}

function uniquePath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function addCandidate(
  seen: Set<string>,
  list: CompilerCandidate[],
  candidatePath: string,
  kind: CompilerKind,
  source: string
): void {
  if (!candidatePath) return;
  const key = `${kind}:${uniquePath(candidatePath)}`;
  if (seen.has(key)) return;
  seen.add(key);
  list.push({ path: candidatePath, kind, source });
}

function commonSearchDirectories(): string[] {
  const dirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  if (isWindows) {
    const home = homedir();
    dirs.push(
      join(home, 'msys64', 'ucrt64', 'bin'),
      join(home, 'msys64', 'mingw64', 'bin'),
      'C:\\msys64\\ucrt64\\bin',
      'C:\\mingw64\\bin',
      'C:\\Program Files\\LLVM\\bin'
    );
  } else {
    dirs.push('/usr/bin', '/usr/local/bin', '/opt/homebrew/bin', '/opt/local/bin');
  }
  return Array.from(new Set(dirs));
}

export async function probeCompiler(
  candidatePath: string,
  kind: CompilerKind,
  source: string,
  timeoutMs = 5000
): Promise<CppCompiler | undefined> {
  if (!candidatePath || !(await isExecutable(candidatePath))) return undefined;
  try {
    const { stdout, stderr } = await execFileAsync(candidatePath, ['--version'], {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    const output = `${stdout}\n${stderr}`.trim();
    if (!output) return undefined;
    const firstLine = output.split(/\r?\n/).find((line) => line.trim().length > 0)?.trim() ?? '';
    const match = /(\d+(?:\.\d+)+)/.exec(firstLine);
    const version = match ? match[1] : firstLine;
    const lower = `${candidatePath} ${firstLine}`.toLowerCase();
    const family = lower.includes('clang')
      ? 'Clang'
      : lower.includes('gcc') || lower.includes('g++') || lower.includes('free software foundation')
        ? 'GCC'
        : '';
    const base = candidatePath.split(/[\\/]/).pop() ?? candidatePath;
    const name = family ? `${family} ${base}` : base;
    const label = kind === 'c' ? 'C' : 'C++';
    return {
      id: `${kind}:${candidatePath}`,
      kind,
      path: candidatePath,
      name,
      version,
      source,
      displayName: `${name} ${version} (${label})`,
    };
  } catch {
    return undefined;
  }
}

export function collectCompilerCandidates(
  settings: CppSettings,
  roots: string[] = workspaceRoots()
): CompilerCandidate[] {
  const seen = new Set<string>();
  const candidates: CompilerCandidate[] = [];

  const configuredByKind: Record<CompilerKind, string> = {
    c: settings.cCompilerPath || settings.compilerPath,
    cpp: settings.cppCompilerPath || settings.compilerPath,
  };
  for (const kind of ['c', 'cpp'] as CompilerKind[]) {
    const configured = configuredByKind[kind];
    if (configured) {
      addCandidate(seen, candidates, expandPath(configured, roots, kind), kind, 'configuration');
    }
  }

  const directories = commonSearchDirectories();
  for (const kind of ['c', 'cpp'] as CompilerKind[]) {
    for (const directory of directories) {
      for (const name of COMPILER_NAMES[kind]) {
        const candidatePath = join(directory, executableName(name));
        if (existsSync(candidatePath)) {
          addCandidate(seen, candidates, candidatePath, kind, 'PATH');
        }
      }
    }
  }

  return candidates;
}

export async function discoverCompilers(
  settings: CppSettings,
  roots: string[] = workspaceRoots()
): Promise<CppCompiler[]> {
  const candidates = collectCompilerCandidates(settings, roots);
  const compilers: CppCompiler[] = [];
  const seen = new Set<string>();
  for (const candidate of candidates) {
    if (compilers.length >= 30) break;
    const probed = await probeCompiler(candidate.path, candidate.kind, candidate.source);
    if (!probed) continue;
    const key = `${probed.kind}:${probed.path}`;
    if (seen.has(key)) continue;
    seen.add(key);
    compilers.push(probed);
  }
  return compilers;
}
