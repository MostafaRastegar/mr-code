import { spawn, spawnSync } from 'node:child_process';
import { readdirSync, statSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, extname, join } from 'node:path';

export type VersionTuple = [number, number, number];

export const SUPPORTED_MAJOR_VERSION = 2;
export const MIN_OPENCODE_VERSION: VersionTuple = [2, 6, 0];
export const OPENCODE_BINARIES = ['opencode'] as const;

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
    return `The selected binary reported version '${raw}', which is not an OpenCode 2.x CLI (MRCode requires OpenCode >= ${MIN_OPENCODE_VERSION.join('.')}). Make sure it points to the OpenCode CLI, not the desktop app or Node.js.`;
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

function splitPathValue(value: string, platform: NodeJS.Platform): string[] {
  const separator = platform === 'win32' ? ';' : ':';
  return value.split(separator).map((entry) => entry.trim()).filter(Boolean);
}

function queryOsPaths(name: string, platform: NodeJS.Platform): string[] {
  const tool = platform === 'win32' ? 'where' : 'which';
  const args = platform === 'win32' ? [name] : ['-a', name];
  try {
    const result = spawnSync(tool, args, {
      encoding: 'utf8',
      timeout: 3000,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    if (result.status !== 0 || !result.stdout) return [];
    return result.stdout
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0 && isFile(line));
  } catch {
    return [];
  }
}

function resolveNpmShim(
  candidate: string,
  platform: NodeJS.Platform,
  fileCheck: (path: string) => boolean
): string | null {
  const ext = extname(candidate).toLowerCase();
  const isWindowsShim = platform === 'win32' && (ext === '.cmd' || ext === '.bat');
  if (!isWindowsShim) return null;
  const directory = dirname(candidate);
  const realBinaries = [
    join(directory, 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe'),
    join(directory, 'node_modules', '@opencode', 'cli', 'bin', 'opencode'),
  ];
  for (const real of realBinaries) {
    if (fileCheck(real)) return real;
  }
  return null;
}

function windowsDirectoryCandidates(
  env: NodeJS.ProcessEnv,
  home: string
): string[] {
  const directories: string[] = [];
  const localAppData = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
  const appData = env.APPDATA || join(home, 'AppData', 'Roaming');
  const programData = env.ProgramData || 'C:\\ProgramData';
  directories.push(
    join(home, '.opencode', 'bin'),
    join(home, '.local', 'bin'),
    join(home, '.bun', 'bin'),
    join(home, '.volta', 'bin'),
    join(home, '.asdf', 'shims'),
    join(home, 'scoop', 'shims'),
    join(appData, 'npm'),
    join(localAppData, 'Programs', 'ai.opencode.desktop'),
    join(localAppData, 'Programs', 'opencode'),
    join(localAppData, 'Microsoft', 'WinGet', 'Links'),
    join(programData, 'chocolatey', 'bin')
  );
  return directories;
}

function posixDirectoryCandidates(
  home: string,
  isDir: (path: string) => boolean,
  readDir: (path: string) => string[]
): string[] {
  const directories: string[] = [];
  collectNodeVersionBinDirs(home, directories, isDir, readDir);
  directories.push(
    join(home, '.opencode', 'bin'),
    join(home, '.local', 'bin'),
    join(home, 'bin'),
    join(home, '.volta', 'bin'),
    join(home, '.asdf', 'shims'),
    join(home, '.bun', 'bin'),
    join(home, '.local', 'share', 'pnpm'),
    join(home, '.local', 'share', 'fnm', 'aliases', 'default', 'bin'),
    join(home, '.linuxbrew', 'bin'),
    '/opt/homebrew/bin',
    '/home/linuxbrew/.linuxbrew/bin',
    '/usr/local/bin',
    '/usr/bin',
    '/snap/bin'
  );
  return directories;
}

export interface FindBinaryOptions {
  isFile?: (path: string) => boolean;
  isDir?: (path: string) => boolean;
  readDir?: (path: string) => string[];
  platform?: NodeJS.Platform;
  queryOsPaths?: (name: string, platform: NodeJS.Platform) => string[];
  env?: NodeJS.ProcessEnv;
}

export function findBinaryCandidates(
  env: NodeJS.ProcessEnv = process.env,
  options: FindBinaryOptions = {}
): string[] {
  const fileCheck = options.isFile ?? isFile;
  const dirCheck = options.isDir ?? isDirectory;
  const readDirCheck = options.readDir ?? readdirSync;
  const platform = options.platform ?? process.platform;
  const resolvePaths = options.queryOsPaths ?? queryOsPaths;

  const configured = env.OPENCODE_BINARY?.trim();
  if (configured) {
    const path = normalizeConfiguredPath(configured, env);
    if (fileCheck(path)) return [path];
  }

  const seen = new Set<string>();
  const candidates: string[] = [];
  const addCandidate = (rawPath: string) => {
    if (!rawPath || seen.has(rawPath) || !fileCheck(rawPath)) return;
    const resolved = resolveNpmShim(rawPath, platform, fileCheck);
    if (resolved) {
      if (!seen.has(resolved)) {
        seen.add(resolved);
        candidates.push(resolved);
      }
      seen.add(rawPath);
      return;
    }
    seen.add(rawPath);
    candidates.push(rawPath);
  };

  const names =
    platform === 'win32'
      ? ['opencode.exe', 'opencode.cmd', 'opencode.bat', 'opencode']
      : ['opencode'];

  for (const result of resolvePaths('opencode', platform)) {
    addCandidate(result);
  }

  const directories: string[] = [];
  const pathValue = env.PATH ?? env.Path ?? env.path ?? '';
  if (pathValue) {
    directories.push(...splitPathValue(pathValue, platform));
  }

  const home = env.HOME || env.USERPROFILE;
  if (home) {
    directories.push(
      ...(platform === 'win32'
        ? windowsDirectoryCandidates(env, home)
        : posixDirectoryCandidates(home, dirCheck, readDirCheck))
    );
  } else if (platform !== 'win32') {
    directories.push('/opt/homebrew/bin', '/usr/local/bin', '/usr/bin', '/snap/bin');
  }

  for (const directory of directories) {
    for (const name of names) {
      addCandidate(join(directory, name));
    }
  }

  if (platform === 'win32' && home) {
    const localAppData = env.LOCALAPPDATA || join(home, 'AppData', 'Local');
    const desktopDirs = [
      join(localAppData, 'Programs', 'ai.opencode.desktop'),
      join(localAppData, 'Programs', 'opencode'),
    ];
    for (const desktopDir of desktopDirs) {
      if (!dirCheck(desktopDir)) continue;
      let entries: string[] = [];
      try {
        entries = readDirCheck(desktopDir);
      } catch {
        entries = [];
      }
      for (const entry of entries) {
        if (!/^opencode.*\.exe$/i.test(entry)) continue;
        addCandidate(join(desktopDir, entry));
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
    const args = isWindowsScript ? ['/C', `"${binary}"`, '--version'] : ['--version'];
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
  versionRunner: (binary: string) => Promise<string> = runVersionCommand,
  options: FindBinaryOptions = {}
): Promise<string | null> {
  if (configured && configured.trim()) {
    const trimmed = configured.trim();
    const path = normalizeConfiguredPath(trimmed, env);
    if (isFile(path)) return path;
    throw new Error(`Configured OpenCode binary was not found at ${trimmed}`);
  }

  const candidates = findBinaryCandidates(env, options);
  if (candidates.length === 0) return null;

  let best: { path: string; version: VersionTuple } | null = null;
  const attempts: Array<{ path: string; version?: string; error?: string }> = [];
  for (const candidate of candidates) {
    let versionText: string;
    try {
      versionText = await versionRunner(candidate);
    } catch (error) {
      attempts.push({ path: candidate, error: error instanceof Error ? error.message : String(error) });
      continue;
    }
    attempts.push({ path: candidate, version: versionText });
    if (validateVersion(versionText) !== null) continue;
    const parsed = parseVersion(versionText);
    if (!parsed) continue;
    if (!best || compareVersions(parsed, best.version) > 0) {
      best = { path: candidate, version: parsed };
    }
  }

  if (best) return best.path;

  const details = attempts
    .map((attempt) =>
      attempt.version
        ? `${attempt.path} (reported ${attempt.version.trim()})`
        : attempt.error
          ? `${attempt.path} (${attempt.error})`
          : attempt.path
    )
    .join('; ');
  throw new Error(
    `No supported OpenCode CLI found. MRCode requires OpenCode >= ${MIN_OPENCODE_VERSION.join('.')} (2.x). ` +
      `Install the OpenCode CLI from https://opencode.ai/ and make sure 'opencode --version' reports 2.6.0 or newer.` +
      (details ? ` Checked: ${details}` : '')
  );
}
