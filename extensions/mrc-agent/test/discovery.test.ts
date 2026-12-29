import test from 'node:test';
import assert from 'node:assert/strict';
import { join } from 'node:path';
import {
  collectNodeVersionBinDirs,
  findBinaryCandidates,
  normalizeConfiguredPath,
  parseVersion,
  resolveBinary,
  validateVersion,
} from '../src/opencode/discovery';

test('version parsing and validation', () => {
  assert.deepEqual(parseVersion('2.6.7'), [2, 6, 7]);
  assert.deepEqual(parseVersion('opencode 2.10.1-beta'), [2, 10, 1]);
  assert.equal(validateVersion('2.6.7'), null);
  assert.notEqual(validateVersion('2.5.0'), null);
  assert.notEqual(validateVersion('1.9.0'), null);
  assert.notEqual(validateVersion('unknown'), null);
});

test('normalizeConfiguredPath expands home directory', () => {
  assert.equal(
    normalizeConfiguredPath('~/.opencode/bin/opencode', { HOME: '/home/test' } as NodeJS.ProcessEnv),
    join('/home/test', '.opencode/bin/opencode')
  );
});

test('posix candidates include homebrew, nvm and OS query results', () => {
  const files = new Set<string>([
    '/opt/homebrew/bin/opencode',
    '/home/user/.nvm/versions/node/v24.22.1/bin/opencode',
    '/custom/from-which/opencode',
  ]);
  const candidates = findBinaryCandidates(
    { HOME: '/home/user', PATH: '' } as NodeJS.ProcessEnv,
    {
      platform: 'linux',
      isFile: (path) => files.has(path),
      isDir: (path) => path.startsWith('/home/user/.nvm'),
      readDir: (path) =>
        path === '/home/user/.nvm/versions/node' ? ['v24.22.1'] : [],
      queryOsPaths: () => ['/custom/from-which/opencode'],
    }
  );
  assert.equal(candidates[0], '/custom/from-which/opencode');
  assert.ok(candidates.includes('/opt/homebrew/bin/opencode'));
  assert.ok(candidates.includes('/home/user/.nvm/versions/node/v24.22.1/bin/opencode'));
});

test('windows candidates include npm shim, desktop app and resolve npm shim to real binary', () => {
  const home = 'C:\\Users\\test';
  const appData = join(home, 'AppData', 'Roaming');
  const localAppData = join(home, 'AppData', 'Local');
  const npmDir = join(appData, 'npm');
  const shim = join(npmDir, 'opencode.cmd');
  const realBinary = join(npmDir, 'node_modules', '@opencode', 'cli', 'bin', 'opencode.exe');
  const desktopDir = join(localAppData, 'Programs', 'ai.opencode.desktop');
  const desktopBinary = join(desktopDir, 'opencode-desktop.exe');
  const files = new Set<string>([shim, realBinary, desktopBinary]);

  const candidates = findBinaryCandidates(
    {
      USERPROFILE: home,
      APPDATA: appData,
      LOCALAPPDATA: localAppData,
      PATH: '',
    } as NodeJS.ProcessEnv,
    {
      platform: 'win32',
      isFile: (path) => files.has(path),
      isDir: (path) => path === desktopDir,
      readDir: (path) => (path === desktopDir ? ['opencode-desktop.exe'] : []),
      queryOsPaths: () => [],
    }
  );

  assert.ok(candidates.includes(realBinary));
  assert.ok(!candidates.includes(shim));
  assert.ok(candidates.includes(desktopBinary));
});

test('windows keeps shim as fallback when no real npm binary exists', () => {
  const home = 'C:\\Users\\test';
  const appData = join(home, 'AppData', 'Roaming');
  const shim = join(appData, 'npm', 'opencode.cmd');
  const candidates = findBinaryCandidates(
    { USERPROFILE: home, APPDATA: appData, PATH: '' } as NodeJS.ProcessEnv,
    {
      platform: 'win32',
      isFile: (path) => path === shim,
      isDir: () => false,
      readDir: () => [],
      queryOsPaths: () => [],
    }
  );
  assert.deepEqual(candidates, [shim]);
});

test('collectNodeVersionBinDirs sorts newest first', () => {
  const dirs: string[] = [];
  collectNodeVersionBinDirs(
    '/home/user',
    dirs,
    () => true,
    () => ['v18.1.0', 'v24.22.1', 'v20.0.0']
  );
  assert.deepEqual(dirs, [
    join('/home/user', '.nvm', 'versions', 'node', 'v24.22.1', 'bin'),
    join('/home/user', '.nvm', 'versions', 'node', 'v20.0.0', 'bin'),
    join('/home/user', '.nvm', 'versions', 'node', 'v18.1.0', 'bin'),
  ]);
});

test('resolveBinary rejects unsupported candidates instead of falling back to them', async () => {
  const desktopBinary = join(
    'C:\\Users\\test',
    'AppData',
    'Local',
    'Programs',
    'ai.opencode.desktop',
    'opencode-desktop.exe'
  );
  const desktopDir = join('C:\\Users\\test', 'AppData', 'Local', 'Programs', 'ai.opencode.desktop');
  const files = new Set<string>([desktopBinary]);
  const options = {
    platform: 'win32' as const,
    isFile: (path: string) => files.has(path),
    isDir: (path: string) => path === desktopDir,
    readDir: (path: string) => (path === desktopDir ? ['opencode-desktop.exe'] : []),
    queryOsPaths: () => [],
  };
  const env = {
    USERPROFILE: 'C:\\Users\\test',
    PATH: '',
  } as NodeJS.ProcessEnv;
  const versionRunner = async () => 'v24.22.0';
  await assert.rejects(
    () => resolveBinary(null, env, versionRunner, options),
    /No supported OpenCode CLI found/
  );
});

test('resolveBinary picks a supported candidate among invalid ones', async () => {
  const good = '/opt/homebrew/bin/opencode';
  const files = new Set<string>(['/usr/local/bin/opencode', good]);
  const options = {
    platform: 'darwin' as const,
    isFile: (path: string) => files.has(path),
    isDir: () => false,
    readDir: () => [],
    queryOsPaths: () => ['/usr/local/bin/opencode'],
  };
  const env = { HOME: '/home/test', PATH: '' } as NodeJS.ProcessEnv;
  const runner = async (binary: string) => (binary === good ? '2.6.7' : 'v24.22.0');
  assert.equal(await resolveBinary(null, env, runner, options), good);
});
