import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildWorkspacePermissionRules,
  classifyGitTransfer,
  DEFAULT_AUTO_APPROVE_SETTINGS,
  evaluateAutoApproval,
  managedActionsDeniedByRules,
  mergeSessionPermissionRules,
  samePermissionRules,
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

test('defaults enable base workspace permissions and keep broader ones off', () => {
  assert.equal(DEFAULT_AUTO_APPROVE_SETTINGS.readProject, true);
  assert.equal(DEFAULT_AUTO_APPROVE_SETTINGS.editProject, true);
  assert.equal(DEFAULT_AUTO_APPROVE_SETTINGS.executeSafe, true);
  for (const key of [
    'readAll',
    'editAll',
    'executeAll',
    'browser',
    'mcp',
    'notifications',
    'yolo',
  ] as const) {
    assert.equal(DEFAULT_AUTO_APPROVE_SETTINGS[key], false, key);
  }
  assert.equal(approve('read', ['src/index.ts'], {}).approved, true);
  assert.equal(approve('edit', ['src/index.ts'], {}).approved, true);
  assert.equal(approve('shell', ['git status'], {}).approved, true);
  assert.equal(approve('read', ['/etc/passwd'], {}).approved, false);
  assert.equal(approve('edit', ['/tmp/a.ts'], {}).approved, false);
  assert.equal(approve('shell', ['rm -rf /'], {}).approved, false);
  assert.equal(approve('webfetch', ['https://example.com'], {}).approved, false);
  assert.equal(approve('github_search', ['*'], {}).approved, false);
  assert.equal(approve('read', ['src/index.ts'], { readProject: false }).approved, false);
  assert.equal(approve('edit', ['src/index.ts'], { editProject: false }).approved, false);
  assert.equal(approve('shell', ['git status'], { executeSafe: false }).approved, false);
});

test('read project vs read all requires base toggle', () => {
  assert.equal(approve('read', ['src/index.ts'], { readProject: true }).approved, true);
  assert.equal(approve('read', [`${workspaceRoot}/src/index.ts`], { readProject: true }).approved, true);
  assert.equal(approve('read', ['file:///workspace/project/src/a.ts'], { readProject: true }).approved, true);
  assert.equal(approve('read', ['/etc/passwd'], { readProject: true }).approved, false);
  assert.equal(approve('read', ['/etc/passwd'], { readProject: false, readAll: true }).approved, false);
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
  assert.equal(approve('edit', ['/tmp/a.ts'], { editProject: false, editAll: true }).approved, false);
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
  assert.equal(approve('shell', ['git status'], { executeSafe: false, executeAll: true }).approved, false);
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
  assert.equal(normalized.editProject, true);
  const disabled = normalizeAutoApproveSettings({
    readProject: false,
    editProject: false,
    executeSafe: false,
  });
  assert.equal(disabled.readProject, false);
  assert.equal(disabled.editProject, false);
  assert.equal(disabled.executeSafe, false);
  const legacy = withLegacyReadPolicy({ ...normalized, readProject: false }, 'allow');
  assert.equal(legacy.readProject, true);
  assert.equal(withLegacyReadPolicy(withSettings({ readProject: false }), 'ask').readProject, false);
});

test('auto approve keys are partitioned into workspace and global scopes', () => {
  assert.deepEqual([...WORKSPACE_AUTO_APPROVE_KEYS], [
    'readProject',
    'readAll',
    'editProject',
    'editAll',
    'executeSafe',
    'executeAll',
    'gitCommit',
    'gitPush',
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

test('workspace permission rules ask for managed OpenCode actions', () => {
  const rules = buildWorkspacePermissionRules();
  const actions = new Set(rules.map((rule) => rule.action));
  for (const action of [
    'read',
    'edit',
    'shell',
    'external_directory',
    'webfetch',
    'websearch',
  ]) {
    assert.equal(actions.has(action), true, action);
  }
  assert.equal(
    rules.every((rule) => rule.resource === '*' && rule.effect === 'ask'),
    true
  );
  assert.equal(actions.has('question'), false);
  assert.equal(actions.has('subagent'), false);
});

test('merging session permission rules preserves non-managed rules', () => {
  const managed = buildWorkspacePermissionRules();
  const existing = [
    { action: 'external_directory', resource: '/tmp/*', effect: 'allow' },
    { action: 'read', resource: '*', effect: 'allow' },
    { action: 'custom', resource: 'x', effect: 'deny' },
  ];
  const merged = mergeSessionPermissionRules(existing, managed);
  assert.deepEqual(merged[0], existing[0]);
  assert.deepEqual(merged[1], existing[1]);
  assert.deepEqual(merged[2], existing[2]);
  assert.equal(merged.length, 3 + managed.length);
  const readRules = merged.filter((rule) => rule.action === 'read');
  assert.equal(readRules.length, 2);
  assert.equal(readRules[1].effect, 'ask');
  assert.equal(
    samePermissionRules(
      mergeSessionPermissionRules(merged, managed),
      merged
    ),
    true
  );
});

test('managed permission rules never override agent deny rules', () => {
  const denied = managedActionsDeniedByRules([
    { action: 'edit', resource: '/readonly/*', effect: 'deny' },
    { action: 'read', resource: '*.secret', effect: 'allow' },
  ]);
  assert.equal(denied.has('edit'), true);
  assert.equal(denied.has('read'), false);
  const rules = buildWorkspacePermissionRules(denied);
  assert.equal(rules.some((rule) => rule.action === 'edit'), false);
  assert.equal(rules.some((rule) => rule.action === 'read'), true);

  const wildcardDenied = managedActionsDeniedByRules([
    { action: '*', resource: '*', effect: 'deny' },
  ]);
  assert.equal(buildWorkspacePermissionRules(wildcardDenied).length, 0);
});

test('git commit and push are workspace permissions with their own toggles', () => {
  for (const key of ['gitCommit', 'gitPush'] as const) {
    assert.equal(isWorkspaceAutoApproveKey(key), true, key);
    assert.equal(isGlobalAutoApproveKey(key), false, key);
    assert.equal(WORKSPACE_AUTO_APPROVE_KEYS.includes(key), true, key);
  }
  assert.equal(approve('shell', ['git commit -m "fix"'], {}).approved, false);
  const commit = approve('shell', ['git commit -m "fix"'], { gitCommit: true });
  assert.equal(commit.approved, true);
  assert.equal(commit.category, 'git-commit');
  assert.equal(approve('shell', ['git commit --amend --no-edit'], { gitCommit: true }).approved, true);

  assert.equal(approve('shell', ['git push origin main'], {}).approved, false);
  const push = approve('shell', ['git push origin main'], { gitPush: true });
  assert.equal(push.approved, true);
  assert.equal(push.category, 'git-push');
  assert.equal(approve('shell', ['git -C repo push'], { gitPush: true }).approved, true);

  const force = approve('shell', ['git push --force origin main'], { gitPush: true });
  assert.equal(force.approved, false);
  assert.equal(
    approve('shell', ['git push -f origin main'], { gitPush: true, executeAll: true }).approved,
    true
  );
  assert.equal(approve('shell', ['git push --delete origin old'], { gitPush: true }).approved, false);
  assert.equal(approve('shell', ['git push origin +main'], { gitPush: true }).approved, false);
  assert.equal(approve('shell', ['git push --mirror'], { gitPush: true }).approved, false);
  assert.equal(approve('shell', ['git push origin main'], { gitPush: false }).approved, false);
});

test('git transfer classifier handles chained commands and flags', () => {
  assert.equal(classifyGitTransfer('git commit -m "msg"'), 'commit');
  assert.equal(classifyGitTransfer('git push origin main'), 'push');
  assert.equal(classifyGitTransfer('git push --force-with-lease origin main'), 'push-force');
  assert.equal(classifyGitTransfer('git commit -m "x" && rm -rf /'), null);
  assert.equal(classifyGitTransfer('git status'), null);
  assert.equal(classifyGitTransfer('ls -la'), null);
  assert.equal(classifyGitTransfer('git push origin main; echo hi'), null);
});
