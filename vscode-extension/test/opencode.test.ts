import { chmodSync, mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import {
  findBinaryCandidates,
  parseVersion,
  resolveBinary,
  validateVersion,
} from '../src/opencode/discovery';
import { drainSseEvents, parsePermission } from '../src/opencode/manager';

const tempRoots: string[] = [];

function makeTempRoot(): string {
  const root = mkdtempSync(join(tmpdir(), 'mrcode-agent-test-'));
  tempRoots.push(root);
  return root;
}

function createExecutable(path: string): void {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, '#!/bin/sh\nexit 0\n');
  chmodSync(path, 0o755);
}

afterAll(() => {
  for (const root of tempRoots) {
    rmSync(root, { recursive: true, force: true });
  }
});

describe('OpenCode version handling', () => {
  it('parses prefixes, suffixes, and shorthand versions', () => {
    expect(parseVersion('2.6.4')).toEqual([2, 6, 4]);
    expect(parseVersion('v2.6.4')).toEqual([2, 6, 4]);
    expect(parseVersion('opencode 2.6.4-beta.1')).toEqual([2, 6, 4]);
    expect(parseVersion('2.7')).toEqual([2, 7, 0]);
    expect(parseVersion('unknown')).toBeNull();
  });

  it('enforces minimum version and supported major version', () => {
    expect(validateVersion('2.6.0')).toBeNull();
    expect(validateVersion('v2.6.4')).toBeNull();
    expect(validateVersion('2.5.9')).toContain('>= 2.6.0');
    expect(validateVersion('1.9.0')).toContain('major version 2');
    expect(validateVersion('3.0.0')).toContain('major version 2');
    expect(validateVersion('not-a-version')).toContain('Could not determine');
  });
});

describe('OpenCode binary discovery', () => {
  it('scans nvm versions, home directories, and PATH', () => {
    const home = '/home/tester';
    const existing = new Set<string>();
    const dirs = new Set<string>();
    const files = [
      `${home}/.nvm/versions/node/v24.1.0/bin/opencode`,
      `${home}/.nvm/versions/node/v22.0.0/bin/opencode`,
      `${home}/.opencode/bin/opencode`,
      '/custom/bin/opencode',
      '/usr/local/bin/opencode',
    ];
    for (const file of files) existing.add(file);
    dirs.add(`${home}/.nvm/versions/node/v24.1.0/bin`);
    dirs.add(`${home}/.nvm/versions/node/v22.0.0/bin`);
    const candidates = findBinaryCandidates(
      { HOME: home, PATH: '/custom/bin' },
      {
        isFile: (path) => existing.has(path),
        isDir: (path) => dirs.has(path),
        readDir: () => ['v22.0.0', 'v24.1.0'],
      }
    );
    expect(candidates).toEqual([
      '/custom/bin/opencode',
      `${home}/.nvm/versions/node/v24.1.0/bin/opencode`,
      `${home}/.nvm/versions/node/v22.0.0/bin/opencode`,
      `${home}/.opencode/bin/opencode`,
      '/usr/local/bin/opencode',
    ]);
  });

  it('prefers the highest valid supported version even with a stale binary first', async () => {
    const root = makeTempRoot();
    const bin = join(root, 'bin');
    const home = join(root, 'home');
    mkdirSync(bin, { recursive: true });
    const stale = join(bin, 'opencode');
    const local = join(home, '.local', 'bin', 'opencode');
    const nvm = join(home, '.nvm', 'versions', 'node', 'v24.22.1', 'bin', 'opencode');
    createExecutable(stale);
    createExecutable(local);
    createExecutable(nvm);
    const versions: Record<string, string> = {
      [stale]: 'opencode v2.3.0',
      [local]: 'opencode v2.6.4',
      [nvm]: 'opencode v2.6.6',
    };
    const selected = await resolveBinary(
      null,
      { HOME: home, PATH: bin },
      async (binary) => versions[binary]
    );
    expect(selected).toBe(nvm);
  });

  it('uses a configured binary path and rejects missing paths', async () => {
    const root = makeTempRoot();
    const configured = join(root, 'custom-opencode');
    createExecutable(configured);
    expect(await resolveBinary(configured, {}, async () => 'v2.6.6')).toBe(configured);
    await expect(resolveBinary(join(root, 'missing'), {}, async () => 'v2.6.6')).rejects.toThrow(
      'Configured OpenCode binary was not found'
    );
  });
});

describe('SSE parsing', () => {
  it('parses complete lines and keeps partial data', () => {
    const input = Buffer.from(
      ': heartbeat\ndata: {"type":"server.connected","data":{}}\ndata: {"type":"partial'
    );
    const drained = drainSseEvents(input);
    expect(drained.events).toEqual([{ type: 'server.connected', data: {} }]);
    expect(drained.rest.toString('utf8')).toBe('data: {"type":"partial');
    const next = drainSseEvents(Buffer.concat([drained.rest, Buffer.from('","data":{}}\n')]));
    expect(next.events).toEqual([{ type: 'partial', data: {} }]);
    expect(next.rest.length).toBe(0);
  });

  it('handles UTF-8 split across chunks', () => {
    const payload = Buffer.from('data: {"type":"message","data":{"text":"سلام"}}\n');
    const split = payload.indexOf(0xd8) + 1;
    const first = drainSseEvents(payload.subarray(0, split));
    expect(first.events).toEqual([]);
    const second = drainSseEvents(Buffer.concat([first.rest, payload.subarray(split)]));
    expect(second.events).toEqual([{ type: 'message', data: { text: 'سلام' } }]);
  });

  it('ignores invalid JSON and blank data', () => {
    const drained = drainSseEvents(
      Buffer.from('data: not-json\ndata:   \ndata: {"ok":true}\r\n')
    );
    expect(drained.events).toEqual([{ ok: true }]);
  });
});

describe('permission parsing', () => {
  it('normalizes API payloads', () => {
    const permission = parsePermission({
      id: 'per_1',
      sessionID: 'ses_1',
      action: 'edit',
      resources: ['src/main.rs'],
      message: 'Allow edit?',
    });
    expect(permission).toMatchObject({
      id: 'per_1',
      sessionID: 'ses_1',
      action: 'edit',
      resources: ['src/main.rs'],
      message: 'Allow edit?',
    });
  });

  it('requires id and session', () => {
    expect(parsePermission({ id: 'per_1', action: 'edit' })).toBeNull();
    expect(parsePermission({ action: 'edit' })).toBeNull();
  });
});
