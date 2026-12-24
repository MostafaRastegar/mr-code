import { spawn } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { delimiter, extname, join } from 'node:path';

export type VersionTuple = [number, number, number];

export const SUPPORTED_MAJOR_VERSION = 2;
export const MIN_OPENCODE_VERSION: VersionTuple = [2, 6, 0];

export function parseVersion(raw: string): VersionTuple | null {
  const token = raw
    .split(/\s+/)
    .filter(Boolean)
    .find((part) => {
      const trimmed = part.replace(/^v/, '');
      return trimmed.length > 0 && /^[0-9]/.test(trimmed);
    });
  if (!token) return null;
  const cleaned = token.replace(/^v/, '');
  const parts = cleaned.split(/[^0-9]+/).filter(Boolean);
  if (parts.length === 0) return null;
  const major = Number.parseInt(parts[0], 10);
  const minor = parts.length > 1 ? Number.parseInt(parts[1], 10) : 0;
  const patch = parts.length > 2 ? Number.parseInt(parts[2], 10) : 0;
  if (![major, minor, patch].every((value) => Number.isFinite(value))) return null;
  return [major, minor, patch];
}

export function validateVersion(raw: string): string | null {
  const parsed = parseVersion(raw);
  if (!parsed) {
    return `Could not determine OpenCode version from '${raw}'`;
  }
  const [major, minor, patch] = parsed;
  if (major !== SUPPORTED_MAJOR_VERSION) {
    return `OpenCode ${raw} uses an unsupported protocol (requires major version ${SUPPORTED_MAJOR_VERSION})`;
  }
  const [minMajor, minMinor, minPatch] = MIN_OPENCODE_VERSION;
  if (
    major < minMajor ||
    (major === minMajor &&
      (minor < minMinor || (minor === minMinor && patch < minPatch)))
  ) {
    return `OpenCode ${raw} is not supported; MRCode requires OpenCode >= ${minMajor}.${minMinor}.${minPatch}`;
  }
  return null;
}

function isFile(path: string): boolean {
  try {
    return statSync(path).isFile();
  } catch {
    return false;
  }
}

function isDirectory(path: string): boolean {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
}

export function normalizeConfiguredPath(
  value: string,
  env: NodeJS.ProcessEnv = process.env
): string {
  const trimmed = value.trim();
  if (trimmed.startsWith('~/')) {
    const home = env.HOME || env.USERPROFILE || homedir();
    return join(home, trimmed.slice(2));
  }
  return trimmed;
}

export function collectNodeVersionBinDirs(
  home: string,
  directories: string[],
  isDir: (path: string) => boolean = isDirectory,
  readDir: (path: string) => string[] = readdirSync
): void {
  const versionsDir = join(home, '.nvm', 'versions', 'node');
  let entries: string[];
  try {
    entries = readDir(versionsDir);
  } catch {
    return;
  }
  const versionDirs = entries
    .map((entry) => join(versionsDir, entry, 'bin'))
    .filter((path) => isDir(path))
    .sort()
    .reverse();
  directories.push(...versionDirs);
}

export function findBinaryCandidates(
  env: NodeJS.ProcessEnv = process.env,
  options: {
    isFile?: (path: string) => boolean;
    isDir?: (path: string) => boolean;
    readDir?: (path: string) => string[];
  } = {}
): string[] {
  const fileCheck = options.isFile ?? isFile;
  const dirCheck = options.isDir ?? isDirectory;
  const readDirCheck = options.readDir ?? readdirSync;

  const configured = env.OPENCODE_BINARY?.trim();
  if (configured) {
    const path = normalizeConfiguredPath(configured, env);
    if (fileCheck(path)) return [path];
  }

  const directories: string[] = [];
  const pathValue = env.PATH ?? env.Path ?? '';
  if (pathValue) {
    directories.push(...pathValue.split(delimiter).filter(Boolean));
  }

  const home = env.HOME || env.USERPROFILE;
  if (home) {
    collectNodeVersionBinDirs(home, directories, dirCheck, readDirCheck);
    directories.push(
      join(home, '.opencode', 'bin'),
      join(home, '.local', 'bin'),
      join(home, 'bin'),
      join(home, '.volta', 'bin'),
      join(home, '.asdf', 'shims'),
      join(home, '.bun', 'bin'),
      join(home, '.local', 'share', 'pnpm'),
      join(home, '.local', 'share', 'fnm', 'aliases', 'default', 'bin')
    );
  }
  if (process.platform !== 'win32') {
    directories.push('/usr/local/bin', '/usr/bin');
  }

  const names =
    process.platform === 'win32'
      ? ['opencode.exe', 'opencode.cmd', 'opencode.bat', 'opencode']
      : ['opencode'];

  const seen = new Set<string>();
  const candidates: string[] = [];
  for (const directory of directories) {
    for (const name of names) {
      const candidate = join(directory, name);
      if (fileCheck(candidate) && !seen.has(candidate)) {
        seen.add(candidate);
        candidates.push(candidate);
      }
    }
  }
  return candidates;
}

export function runVersionCommand(binary: string, timeoutMs = 5000): Promise<string> {
  return new Promise((resolve, reject) => {
    const isWindowsScript =
      process.platform === 'win32' && ['.cmd', '.bat'].includes(extname(binary).toLowerCase());
    const command = isWindowsScript ? 'cmd' : binary;
    const args = isWindowsScript ? ['/C', binary, '--version'] : ['--version'];
    let settled = false;
    let stdout = '';
    let stderr = '';
    const child = spawn(command, args, {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      child.kill('SIGKILL');
      reject(new Error('Timed out running opencode --version'));
    }, timeoutMs);
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (error) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      reject(new Error(`Failed to run opencode: ${error.message}`));
    });
    child.on('close', (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (code !== 0) {
        const message = stderr.trim();
        reject(
          new Error(message || `opencode --version exited with code ${code ?? 'unknown'}`)
        );
        return;
      }
      resolve(stdout.trim());
    });
  });
}

function compareVersions(left: VersionTuple, right: VersionTuple): number {
  for (let index = 0; index < 3; index += 1) {
    if (left[index] !== right[index]) return left[index] - right[index];
  }
  return 0;
}

export async function resolveBinary(
  configured: string | null | undefined,
  env: NodeJS.ProcessEnv = process.env,
  versionRunner: (binary: string) => Promise<string> = runVersionCommand
): Promise<string | null> {
  if (configured && configured.trim()) {
    const trimmed = configured.trim();
    const path = normalizeConfiguredPath(trimmed, env);
    if (isFile(path)) return path;
    throw new Error(`Configured OpenCode binary was not found at ${trimmed}`);
  }

  const candidates = findBinaryCandidates(env);
  if (candidates.length === 0) return null;

  let best: { path: string; version: VersionTuple } | null = null;
  for (const candidate of candidates) {
    let versionText: string;
    try {
      versionText = await versionRunner(candidate);
    } catch {
      continue;
    }
    if (validateVersion(versionText) !== null) continue;
    const parsed = parseVersion(versionText);
    if (!parsed) continue;
    if (!best || compareVersions(parsed, best.version) > 0) {
      best = { path: candidate, version: parsed };
    }
  }

  if (best) return best.path;
  return candidates[0];
}
