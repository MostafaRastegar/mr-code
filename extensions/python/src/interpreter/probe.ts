import { execFile } from 'node:child_process';
import { existsSync } from 'node:fs';
import { promisify } from 'node:util';
import type { EnvironmentType, PythonInterpreter } from './types';

const execFileAsync = promisify(execFile);

const PROBE_SCRIPT = [
  'import json, os, sys',
  'info = {',
  '  "executable": sys.executable,',
  '  "version": sys.version.split()[0],',
  '  "prefix": sys.prefix,',
  '  "basePrefix": getattr(sys, "base_prefix", sys.prefix),',
  '  "virtualEnv": os.environ.get("VIRTUAL_ENV", ""),',
  '  "condaPrefix": os.environ.get("CONDA_PREFIX", ""),',
  '  "condaName": os.environ.get("CONDA_DEFAULT_ENV", ""),',
  '}',
  'print(json.dumps(info))',
].join('\n');

interface ProbeOutput {
  executable?: string;
  version?: string;
  prefix?: string;
  basePrefix?: string;
  virtualEnv?: string;
  condaPrefix?: string;
  condaName?: string;
}

let probeCounter = 0;

export async function isExecutable(path: string): Promise<boolean> {
  try {
    const { access } = await import('node:fs/promises');
    const { constants } = await import('node:fs');
    await access(path, constants.X_OK);
    return true;
  } catch {
    return existsSync(path);
  }
}

export function classifyEnvironment(
  path: string,
  output: ProbeOutput,
  hint?: EnvironmentType
): EnvironmentType {
  if (hint) return hint;
  const lower = path.toLowerCase();
  if (lower.includes('/conda/') || lower.includes('\\conda\\') || output.condaName) {
    return 'conda';
  }
  const prefix = output.prefix ?? '';
  const basePrefix = output.basePrefix ?? prefix;
  if (prefix && basePrefix && prefix !== basePrefix) {
    if (lower.includes('poetry')) return 'poetry';
    if (lower.includes('pipenv')) return 'pipenv';
    if (lower.includes('pyenv')) return 'pyenv';
    if (lower.includes('conda')) return 'conda';
    return 'venv';
  }
  if (lower.includes('/.pyenv/') || lower.includes('\\.pyenv\\')) return 'pyenv';
  return 'system';
}

export async function probeInterpreter(
  candidatePath: string,
  source: string,
  hint?: EnvironmentType,
  timeoutMs = 5000
): Promise<PythonInterpreter | undefined> {
  if (!candidatePath || !(await isExecutable(candidatePath))) return undefined;
  try {
    const { stdout } = await execFileAsync(candidatePath, ['-c', PROBE_SCRIPT], {
      timeout: timeoutMs,
      windowsHide: true,
      maxBuffer: 1024 * 1024,
    });
    const line = stdout.trim().split(/\r?\n/).filter(Boolean).pop();
    if (!line) return undefined;
    const output = JSON.parse(line) as ProbeOutput;
    const prefix = output.prefix ?? '';
    const version = output.version ?? '';
    const environmentType = classifyEnvironment(candidatePath, output, hint);
    const displayName =
      environmentType === 'system'
        ? `Python ${version} (${candidatePath})`
        : `Python ${version} (${environmentType}: ${candidatePath})`;
    probeCounter += 1;
    return {
      id: `${candidatePath}#${probeCounter}`,
      path: candidatePath,
      version,
      prefix,
      basePrefix: output.basePrefix ?? prefix,
      environmentType,
      source,
      displayName,
    };
  } catch {
    return undefined;
  }
}
