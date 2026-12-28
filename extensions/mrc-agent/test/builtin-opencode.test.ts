import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, existsSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { installBuiltinOpenCodeAssets } from '../src/extension/builtinOpenCode';

function createFixture(root: string): { sourceDir: string; configDir: string } {
  const sourceDir = join(root, 'source');
  const configDir = join(root, 'config');
  mkdirSync(join(sourceDir, 'commands'), { recursive: true });
  mkdirSync(join(sourceDir, 'skills', 'mrc-fix'), { recursive: true });
  writeFileSync(join(sourceDir, 'commands', 'mrc-fix.md'), 'command v1\n', 'utf8');
  writeFileSync(join(sourceDir, 'skills', 'mrc-fix', 'SKILL.md'), 'skill v1\n', 'utf8');
  return { sourceDir, configDir };
}

test('installs builtin commands and skills and is idempotent', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mrc-builtins-'));
  try {
    const { sourceDir, configDir } = createFixture(root);
    const first = await installBuiltinOpenCodeAssets(sourceDir, configDir);
    assert.deepEqual(first.written.sort(), ['commands/mrc-fix.md', 'skills/mrc-fix/SKILL.md']);
    assert.equal(
      readFileSync(join(configDir, 'commands', 'mrc-fix.md'), 'utf8'),
      'command v1\n'
    );
    assert.equal(
      readFileSync(join(configDir, 'skills', 'mrc-fix', 'SKILL.md'), 'utf8'),
      'skill v1\n'
    );

    const second = await installBuiltinOpenCodeAssets(sourceDir, configDir);
    assert.deepEqual(second.written, []);
    assert.deepEqual(second.updated, []);
    assert.deepEqual(second.removed, []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('updates unmodified builtin files and preserves user modifications', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mrc-builtins-'));
  try {
    const { sourceDir, configDir } = createFixture(root);
    await installBuiltinOpenCodeAssets(sourceDir, configDir);
    writeFileSync(join(sourceDir, 'commands', 'mrc-fix.md'), 'command v2\n', 'utf8');
    const updated = await installBuiltinOpenCodeAssets(sourceDir, configDir);
    assert.deepEqual(updated.updated, ['commands/mrc-fix.md']);
    assert.equal(
      readFileSync(join(configDir, 'commands', 'mrc-fix.md'), 'utf8'),
      'command v2\n'
    );

    writeFileSync(join(configDir, 'skills', 'mrc-fix', 'SKILL.md'), 'user edit\n', 'utf8');
    writeFileSync(join(sourceDir, 'skills', 'mrc-fix', 'SKILL.md'), 'skill v2\n', 'utf8');
    const preserved = await installBuiltinOpenCodeAssets(sourceDir, configDir);
    assert.deepEqual(preserved.skipped, ['skills/mrc-fix/SKILL.md']);
    assert.equal(
      readFileSync(join(configDir, 'skills', 'mrc-fix', 'SKILL.md'), 'utf8'),
      'user edit\n'
    );
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('removes stale unmodified builtins', async () => {
  const root = mkdtempSync(join(tmpdir(), 'mrc-builtins-'));
  try {
    const { sourceDir, configDir } = createFixture(root);
    await installBuiltinOpenCodeAssets(sourceDir, configDir);
    rmSync(join(sourceDir, 'commands', 'mrc-fix.md'));
    const result = await installBuiltinOpenCodeAssets(sourceDir, configDir);
    assert.deepEqual(result.removed, ['commands/mrc-fix.md']);
    assert.equal(existsSync(join(configDir, 'commands', 'mrc-fix.md')), false);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test('bundled builtin set contains all six commands and skills', () => {
  const builtinDir = resolve(process.cwd(), 'builtin', 'opencode');
  if (!existsSync(builtinDir)) return;
  const actions = ['fix', 'explain', 'review', 'refactor', 'debug', 'deep-plan'];
  for (const action of actions) {
    const commandPath = join(builtinDir, 'commands', `mrc-${action}.md`);
    const skillPath = join(builtinDir, 'skills', `mrc-${action}`, 'SKILL.md');
    assert.equal(existsSync(commandPath), true, commandPath);
    assert.equal(existsSync(skillPath), true, skillPath);
    const command = readFileSync(commandPath, 'utf8');
    assert.match(command, new RegExp(`mrc-${action}`));
    assert.match(command, /^---/);
  }
});
