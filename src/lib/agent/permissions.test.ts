import { describe, expect, it } from 'vitest';
import type { AgentPermission } from '../../stores/agent';
import {
  getPermissionFiles,
  getPermissionTargetPaths,
  languageForPath,
  normalizeResourcePath,
  parsePatchToSides,
  permissionSessionId,
} from './permissions';

const samplePatch = [
  'diff --git a/src/main.ts b/src/main.ts',
  'index 1111111..2222222 100644',
  '--- a/src/main.ts',
  '+++ b/src/main.ts',
  '@@ -1,4 +1,5 @@',
  ' const a = 1;',
  '-const b = 2;',
  '+const b = 3;',
  '+const c = 4;',
  ' console.log(a, b);',
].join('\n');

function makePermission(overrides: Partial<AgentPermission> = {}): AgentPermission {
  return {
    id: 'per_1',
    sessionID: 'ses_1',
    action: 'edit',
    resources: ['file:///workspace/src/main.ts'],
    metadata: null,
    ...overrides,
  };
}

describe('agent permission helpers', () => {
  it('reads session ids from supported payload spellings', () => {
    expect(permissionSessionId(makePermission())).toBe('ses_1');
    expect(permissionSessionId(makePermission({ sessionID: undefined, sessionId: 'ses_2' }))).toBe(
      'ses_2'
    );
    expect(
      permissionSessionId(makePermission({ sessionID: undefined, session_id: 'ses_3' }))
    ).toBe('ses_3');
  });

  it('normalizes file resources while leaving plain paths untouched', () => {
    expect(normalizeResourcePath('file:///workspace/src/main.ts')).toBe(
      '/workspace/src/main.ts'
    );
    expect(normalizeResourcePath('file:///workspace/src/my%20file.ts')).toBe(
      '/workspace/src/my file.ts'
    );
    expect(normalizeResourcePath('/workspace/src/main.ts')).toBe('/workspace/src/main.ts');
  });

  it('extracts structured files and diffs from permission metadata', () => {
    const permission = makePermission({
      metadata: {
        filepath: 'file:///workspace/src/main.ts',
        diff: samplePatch,
      },
    });
    const files = getPermissionFiles(permission);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe('/workspace/src/main.ts');
    expect(files[0].patch).toContain('@@ -1,4 +1,5 @@');
    expect(files[0].status).toBe('modified');
  });

  it('prefers metadata.files and falls back to metadata.diff', () => {
    const permission = makePermission({
      metadata: {
        files: [
          {
            file: 'file:///workspace/src/a.ts',
            patch: samplePatch,
            status: 'modified',
            additions: 2,
            deletions: 1,
          },
        ],
        diff: samplePatch,
      },
    });
    const files = getPermissionFiles(permission);
    expect(files).toHaveLength(1);
    expect(files[0].file).toBe('/workspace/src/a.ts');
    expect(files[0].additions).toBe(2);
    expect(files[0].status).toBe('modified');

    const fallback = getPermissionFiles(
      makePermission({ metadata: { filepath: 'file:///workspace/src/main.ts', diff: samplePatch } })
    );
    expect(fallback).toHaveLength(1);
    expect(fallback[0].file).toBe('/workspace/src/main.ts');
  });

  it('derives added and deleted statuses from patches', () => {
    const added = getPermissionFiles(
      makePermission({ metadata: { files: [{ file: 'new.ts', patch: 'new file mode 100644\n@@ -0,0 +1 @@\n+x\n' }] } })
    )[0];
    expect(added.status).toBe('added');

    const deleted = getPermissionFiles(
      makePermission({ metadata: { files: [{ file: 'old.ts', patch: 'deleted file mode 100644\n@@ -1 +0,0 @@\n-x\n' }] } })
    )[0];
    expect(deleted.status).toBe('deleted');
  });

  it('returns no files when metadata has no diff', () => {
    expect(getPermissionFiles(makePermission())).toEqual([]);
  });

  it('collects target paths for dirty buffer checks', () => {
    const permission = makePermission({
      metadata: {
        files: [{ file: 'file:///workspace/src/main.ts', patch: samplePatch }],
      },
    });
    expect(getPermissionTargetPaths(permission)).toContain('/workspace/src/main.ts');
  });

  it('reconstructs original and modified sides from a unified patch', () => {
    const sides = parsePatchToSides(samplePatch);
    expect(sides.original).toBe(['const a = 1;', 'const b = 2;', 'console.log(a, b);'].join('\n'));
    expect(sides.modified).toBe(
      ['const a = 1;', 'const b = 3;', 'const c = 4;', 'console.log(a, b);'].join('\n')
    );
  });

  it('ignores patch headers before the first hunk', () => {
    const sides = parsePatchToSides(
      ['--- /dev/null', '+++ b/new.ts', '@@ -0,0 +1,2 @@', '+hello', '+world'].join('\n')
    );
    expect(sides.original).toBe('');
    expect(sides.modified).toBe('hello\nworld');
  });

  it('maps common file extensions to Monaco languages', () => {
    expect(languageForPath('/workspace/src/main.rs')).toBe('rust');
    expect(languageForPath('C:\\repo\\app.tsx')).toBe('typescript');
    expect(languageForPath('README')).toBe('plaintext');
  });
});
