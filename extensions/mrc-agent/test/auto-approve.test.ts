import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_AUTO_APPROVE_SETTINGS,
  evaluateAutoApproval,
  GLOBAL_AUTO_APPROVE_KEYS,
  isGlobalAutoApproveKey,
  isPathInsideWorkspace,
  isWorkspaceAutoApproveKey,
  isSafeShellCommand,
  normalizeAutoApproveSettings,
  withLegacyReadPolicy,
  WORKSPACE_AUTO_APPROVE_KEYS,
  type AutoApproveSettings,
} from '../src/autoApprove';

const workspaceRoot = '/workspace/project';
const withSettings = (overrides: Partial<AutoApproveSettings>): AutoApproveSettings => ({
  ...DEFAULT_AUTO_APPROVE_SETTINGS,
  ...overrides,
});
const approve = (
  action: string,
  resources: string[],
  settings: Partial<AutoApproveSettings>,
  root: string | null = workspaceRoot
) => evaluateAutoApproval({ action, resources }, withSettings(settings), { workspaceRoot: root });

test('defaults deny every category', () => {
  assert.equal(approve('read', ['src/index.ts'], {}).approved, false);
  assert.equal(approve('edit', ['src/index.ts'], {}).approved, false);
  assert.equal(approve('shell', ['git status'], {}).approved, false);
  assert.equal(approve('webfetch', ['https://example.com'], {}).approved, false);
  assert.equal(approve('github_search', ['*'], {}).approved, false);
});

test('read project vs read all requires base toggle', () => {
  assert.equal(approve('read', ['src/index.ts'], { readProject: true }).approved, true);
  assert.equal(approve('read', [`${workspaceRoot}/src/index.ts`], { readProject: true }).approved, true);
  assert.equal(approve('read', ['file:///workspace/project/src/a.ts'], { readProject: true }).approved, true);
  assert.equal(approve('read', ['/etc/passwd'], { readProject: true }).approved, false);
  assert.equal(approve('read', ['/etc/passwd'], { readAll: true }).approved, false);
  assert.equal(
    approve('read', ['/etc/passwd'], { readProject: true, readAll: true }).approved,
    true
  );
  assert.equal(
    approve('read', ['src/a.ts', '/etc/passwd'], { readProject: true, readAll: true }).approved,
    true
  );
  assert.equal(
    approve('read', ['src/a.ts', '/etc/passwd'], { readProject: true }).approved,
    false
  );
  assert.equal(approve('glob', ['**/*.ts'], { readProject: true }).approved, true);
  assert.equal(approve('grep', ['TODO'], { readProject: true }).approved, true);
});

test('edit project vs edit all requires base toggle', () => {
  assert.equal(approve('edit', ['src/a.ts'], { editProject: true }).approved, true);
  assert.equal(approve('write', ['src/a.ts'], { editProject: true }).approved, true);
  assert.equal(approve('patch', ['src/a.ts'], { editProject: true }).approved, true);
  assert.equal(approve('edit', ['/tmp/a.ts'], { editProject: true }).approved, false);
  assert.equal(approve('edit', ['/tmp/a.ts'], { editAll: true }).approved, false);
  assert.equal(
    approve('edit', ['/tmp/a.ts'], { editProject: true, editAll: true }).approved,
    true
  );
  assert.equal(
    approve('edit', ['src/a.ts', '/tmp/b.ts'], { editProject: true }).approved,
    false
  );
});

test('workspace containment rejects sibling prefix paths', () => {
  assert.equal(isPathInsideWorkspace('src/a.ts', workspaceRoot), true);
  assert.equal(isPathInsideWorkspace('../project/src/a.ts', workspaceRoot), true);
  assert.equal(isPathInsideWorkspace('../project-other/a.ts', workspaceRoot), false);
  assert.equal(isPathInsideWorkspace('/workspace/project-other/a.ts', workspaceRoot), false);
  assert.equal(isPathInsideWorkspace('src/a.ts', null), false);
});

test('safe shell classifier covers safe and approval-required commands', () => {
  for (const command of [
    'git status',
    'git diff --stat',
    'git log --oneline -5',
    'git branch --show-current',
    'ls -la',
    'cat package.json',
    'npm test',
    'npm run build',
    'pnpm test',
    'cargo check',
    'cargo fmt --check',
    'find . -name *.ts',
    'pytest -q',
    'python -m pytest',
    'rg TODO src',
  ]) {
    assert.equal(isSafeShellCommand(command), true, command);
  }
  for (const command of [
    'npm install lodash',
    'rm -rf /tmp/x',
    'mv a b',
    'sed -i s/a/b/ file',
    'git push origin main',
    'git reset --hard',
    'git branch -D main',
    'git tag v1.0',
    'find . -delete',
    'cat a && rm b',
    'cat a; echo b',
    'echo hi > out.txt',
    'curl https://example.com',
    'FOO=1 npm test',
    'sudo ls',
    '/bin/ls',
    'sh -c ls',
    'node -e "require(\'fs\')"',
    'cat $(pwd)',
  ]) {
    assert.equal(isSafeShellCommand(command), false, command);
  }
});

test('shell auto-approve requires executeSafe base and all resources safe', () => {
  assert.equal(approve('shell', ['git status'], { executeSafe: true }).approved, true);
  assert.equal(approve('shell', ['git status'], { executeAll: true }).approved, false);
  assert.equal(approve('shell', ['npm install x'], { executeSafe: true }).approved, false);
  assert.equal(
    approve('shell', ['npm install x'], { executeSafe: true, executeAll: true }).approved,
    true
  );
  assert.equal(
    approve('shell', ['git status', 'rm -rf x'], { executeSafe: true }).approved,
    false
  );
  assert.equal(
    approve('shell', ['git status', 'rm -rf x'], { executeSafe: true, executeAll: true }).approved,
    true
  );
});

test('browser and MCP categories', () => {
  assert.equal(approve('webfetch', ['https://example.com'], { browser: true }).approved, true);
  assert.equal(approve('websearch', ['query'], { browser: true }).approved, true);
  assert.equal(approve('webfetch', ['https://example.com'], {}).approved, false);
  assert.equal(approve('github_search', ['*'], { mcp: true }).approved, true);
  assert.equal(approve('opencode_read_mcp_resource', ['srv:x'], { mcp: true }).approved, true);
  assert.equal(approve('opencode_list_mcp_resources', ['srv'], { mcp: true }).approved, true);
  assert.equal(approve('github_search', ['*'], {}).approved, false);
  assert.equal(approve('subagent', ['general'], { mcp: true }).approved, false);
  assert.equal(approve('skill', ['setup'], { mcp: true }).approved, false);
});

test('external directory requires both read-all and edit-all', () => {
  assert.equal(approve('external_directory', ['/tmp/*'], { readProject: true, readAll: true }).approved, false);
  assert.equal(
    approve('external_directory', ['/tmp/*'], {
      readProject: true,
      readAll: true,
      editProject: true,
      editAll: true,
    }).approved,
    true
  );
});

test('YOLO approves everything including unknown actions and dangerous commands', () => {
  const settings = { yolo: true };
  assert.equal(approve('read', ['/etc/passwd'], settings).approved, true);
  assert.equal(approve('edit', ['/etc/passwd'], settings).approved, true);
  assert.equal(approve('shell', ['rm -rf /'], settings).approved, true);
  assert.equal(approve('webfetch', ['https://example.com'], settings).approved, true);
  assert.equal(approve('github_search', ['*'], settings).approved, true);
  assert.equal(approve('custom_action', ['x'], settings).approved, true);
  assert.equal(approve('external_directory', ['/tmp/*'], settings).approved, true);
  assert.equal(approve('subagent', ['general'], settings).approved, true);
});

test('settings normalization and legacy read policy', () => {
  const normalized = normalizeAutoApproveSettings({ readProject: true, yolo: 'yes', mcp: true });
  assert.equal(normalized.readProject, true);
  assert.equal(normalized.mcp, true);
  assert.equal(normalized.yolo, false);
  assert.equal(normalized.editProject, false);
  const legacy = withLegacyReadPolicy(normalized, 'allow');
  assert.equal(legacy.readProject, true);
  assert.equal(withLegacyReadPolicy(withSettings({}), 'ask').readProject, false);
});

test('auto approve keys are partitioned into workspace and global scopes', () => {
  assert.deepEqual([...WORKSPACE_AUTO_APPROVE_KEYS], [
    'readProject',
    'readAll',
    'editProject',
    'editAll',
    'executeSafe',
    'executeAll',
  ]);
  assert.deepEqual([...GLOBAL_AUTO_APPROVE_KEYS], ['browser', 'mcp', 'notifications', 'yolo']);
  for (const key of WORKSPACE_AUTO_APPROVE_KEYS) {
    assert.equal(isWorkspaceAutoApproveKey(key), true);
    assert.equal(isGlobalAutoApproveKey(key), false);
  }
  for (const key of GLOBAL_AUTO_APPROVE_KEYS) {
    assert.equal(isGlobalAutoApproveKey(key), true);
    assert.equal(isWorkspaceAutoApproveKey(key), false);
  }
});
