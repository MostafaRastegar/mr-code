import { describe, expect, it } from 'vitest';
import { buildGitChangesTree, countTreeFiles } from './git-changes-tree';

describe('buildGitChangesTree', () => {
  it('groups changed files into nested folders and sorts folders before files', () => {
    const tree = buildGitChangesTree([
      { path: 'src/components/Zeta.tsx', status: 'modified', staged: false },
      { path: 'README.md', status: 'added', staged: false },
      { path: 'src/lib/tree.ts', status: 'modified', staged: false },
      { path: 'src\\legacy\\old.ts', status: 'deleted', staged: false },
    ]);

    expect(tree.map((node) => node.name)).toEqual(['src', 'README.md']);
    const src = tree[0];
    expect(src.type).toBe('folder');
    if (src.type !== 'folder') return;
    expect(src.children.map((node) => node.name)).toEqual(['components', 'legacy', 'lib']);
    expect(countTreeFiles(tree)).toBe(4);
  });

  it('returns an empty tree for no changes', () => {
    expect(buildGitChangesTree([])).toEqual([]);
    expect(countTreeFiles([])).toBe(0);
  });
});
