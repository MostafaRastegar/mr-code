import { execFile } from 'node:child_process';
import { existsSync, readdirSync, realpathSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, resolve } from 'node:path';
import { promisify } from 'node:util';
import type { EnvironmentType, InterpreterCandidate, PythonInterpreter } from './types';
import { isExecutable, probeInterpreter } from './probe';

const execFileAsync = promisify(execFile);
const isWindows = process.platform === 'win32';

function uniquePath(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function expandPath(value: string, roots: string[]): string {
  let expanded = value.trim();
  if (!expanded) return '';
  if (expanded.startsWith('~')) {
    expanded = join(homedir(), expanded.slice(1));
  }
  expanded = expanded.replace(/\$\{workspaceFolder\}/g, roots[0] ?? '');
  expanded = expanded.replace(/\$\{env:([^}]+)\}/g, (_match, name: string) => process.env[name] ?? '');
  if (!isAbsolute(expanded) && roots[0]) {
    expanded = resolve(roots[0], expanded);
  }
  return expanded;
}

function venvBinary(prefix: string): string {
  return isWindows ? join(prefix, 'Scripts', 'python.exe') : join(prefix, 'bin', 'python');
}

function addCandidate(
  seen: Set<string>,
  list: InterpreterCandidate[],
  candidatePath: string,
  source: string,
  environmentType?: EnvironmentType
): void {
  if (!candidatePath) return;
  const resolved = resolve(candidatePath);
  if (seen.has(resolved)) return;
  seen.add(resolved);
  list.push({ path: resolved, source, environmentType });
}

async function commandOutput(command: string, args: string[], cwd?: string): Promise<string | undefined> {
  try {
    const { stdout } = await execFileAsync(command, args, {
      cwd,
      timeout: 4000,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    return stdout.trim();
  } catch {
    return undefined;
  }
}

async function collectCondaCandidates(
  seen: Set<string>,
  candidates: InterpreterCandidate[],
  roots: string[]
): Promise<void> {
  const names = isWindows ? ['conda.exe', 'conda.bat'] : ['conda'];
  const searchDirs = (process.env.PATH ?? '').split(delimiter).filter(Boolean);
  const home = homedir();
  searchDirs.push(
    join(home, 'miniconda3', 'bin'),
    join(home, 'anaconda3', 'bin'),
    join(home, 'miniforge3', 'bin'),
    join(home, 'mambaforge', 'bin'),
    isWindows ? join(home, 'miniconda3', 'Scripts') : join(home, 'miniconda3', 'condabin')
  );
  for (const dir of searchDirs) {
    for (const name of names) {
      const binary = join(dir, name);
      if (!existsSync(binary)) continue;
      const output = await commandOutput(binary, ['env', 'list', '--json'], roots[0]);
      if (!output) continue;
      try {
        const parsed = JSON.parse(output) as { envs?: string[] };
        for (const envPath of parsed.envs ?? []) {
          addCandidate(seen, candidates, venvBinary(envPath), 'conda', 'conda');
        }
      } catch {}
      const homeOutput = await commandOutput(binary, ['info', '--base'], roots[0]);
      if (homeOutput) addCandidate(seen, candidates, venvBinary(homeOutput), 'conda', 'conda');
      return;
    }
  }
}

function collectPyenvCandidates(seen: Set<string>, candidates: InterpreterCandidate[]): void {
  const versionsDir = join(homedir(), '.pyenv', 'versions');
  if (!existsSync(versionsDir)) return;
  try {
    for (const entry of readdirSync(versionsDir, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      addCandidate(
        seen,
        candidates,
        venvBinary(join(versionsDir, entry.name)),
        'pyenv',
        'pyenv'
      );
    }
  } catch {}
}

async function collectProjectManagerCandidates(
  seen: Set<string>,
  candidates: InterpreterCandidate[],
  roots: string[]
): Promise<void> {
  for (const root of roots) {
    if (existsSync(join(root, 'pyproject.toml'))) {
      const poetry = await commandOutput('poetry', ['env', 'info', '--path'], root);
      if (poetry) {
        addCandidate(seen, candidates, venvBinary(poetry), 'poetry', 'poetry');
      }
    }
    if (existsSync(join(root, 'Pipfile'))) {
      const pipenv = await commandOutput('pipenv', ['--venv'], root);
      if (pipenv) {
        addCandidate(seen, candidates, venvBinary(pipenv), 'pipenv', 'pipenv');
      }
    }
    if (existsSync(join(root, 'uv.lock'))) {
      const uvVenv = join(root, '.venv');
      addCandidate(seen, candidates, venvBinary(uvVenv), 'uv', 'uv');
    }
  }
}

function collectVenvCandidates(
  seen: Set<string>,
  candidates: InterpreterCandidate[],
  roots: string[]
): void {
  for (const root of roots) {
    const directories = new Set<string>();
    let current = root;
    for (let depth = 0; depth < 3; depth += 1) {
      for (const name of ['.venv', 'venv', 'env', '.env']) {
        directories.add(join(current, name));
      }
      const parent = dirname(current);
      if (parent === current) break;
      current = parent;
    }
    for (const directory of directories) {
      const binary = venvBinary(directory);
      if (!existsSync(binary)) continue;
      const lower = directory.toLowerCase();
      const type: EnvironmentType = lower.includes('poetry')
        ? 'poetry'
        : lower.includes('pipenv')
          ? 'pipenv'
          : 'venv';
      addCandidate(seen, candidates, binary, 'workspace', type);
    }
  }
}

function collectPathCandidates(seen: Set<string>, candidates: InterpreterCandidate[]): void {
  const names = isWindows ? ['python.exe', 'python3.exe'] : ['python3', 'python'];
  for (const dir of (process.env.PATH ?? '').split(delimiter)) {
    if (!dir) continue;
    for (const name of names) {
      const binary = join(dir, name);
      if (existsSync(binary)) addCandidate(seen, candidates, binary, 'PATH');
    }
  }
}

export async function discoverInterpreterCandidates(
  roots: string[],
  configuredPaths: string[] = []
): Promise<InterpreterCandidate[]> {
  const seen = new Set<string>();
  const candidates: InterpreterCandidate[] = [];

  for (const configured of configuredPaths) {
    addCandidate(seen, candidates, expandPath(configured, roots), 'configuration');
  }
  if (process.env.VIRTUAL_ENV) {
    addCandidate(seen, candidates, venvBinary(process.env.VIRTUAL_ENV), 'VIRTUAL_ENV', 'venv');
  }
  if (process.env.CONDA_PREFIX) {
    addCandidate(seen, candidates, venvBinary(process.env.CONDA_PREFIX), 'CONDA_PREFIX', 'conda');
  }

  collectVenvCandidates(seen, candidates, roots);
  collectPyenvCandidates(seen, candidates);
  collectPathCandidates(seen, candidates);
  await collectCondaCandidates(seen, candidates, roots);
  await collectProjectManagerCandidates(seen, candidates, roots);

  return candidates;
}

export async function discoverInterpreters(
  roots: string[],
  configuredPaths: string[] = []
): Promise<PythonInterpreter[]> {
  const candidates = await discoverInterpreterCandidates(roots, configuredPaths);
  const interpreters: PythonInterpreter[] = [];
  const seenExecutables = new Set<string>();

  for (const candidate of candidates) {
    if (interpreters.length >= 40) break;
    if (!(await isExecutable(candidate.path))) continue;
    const resolved = uniquePath(candidate.path);
    if (seenExecutables.has(resolved)) continue;
    const probed = await probeInterpreter(
      candidate.path,
      candidate.source,
      candidate.environmentType
    );
    if (!probed) continue;
    const executableKey = uniquePath(probed.path || candidate.path);
    if (seenExecutables.has(executableKey)) continue;
    seenExecutables.add(executableKey);
    interpreters.push({ ...probed, path: resolved });
  }

  return interpreters.sort((left, right) => {
    const rank = (value: PythonInterpreter) => {
      if (value.source === 'configuration') return 0;
      if (value.source === 'workspace') return 1;
      if (value.environmentType !== 'system') return 2;
      return 3;
    };
    const diff = rank(left) - rank(right);
    return diff !== 0 ? diff : left.path.localeCompare(right.path);
  });
}
