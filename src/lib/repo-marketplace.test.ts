import { describe, expect, it } from 'vitest';
import {
  collectRepoCategories,
  filterRepoExtensions,
  repoExtensionId,
  repoUpdateMap,
  repoUpdatesCount,
  type RepoMarketplaceExtension,
} from './repo-marketplace';

function extension(overrides: Partial<RepoMarketplaceExtension> = {}): RepoMarketplaceExtension {
  return {
    publisher: 'mrcode',
    name: 'python',
    display_name: 'Python',
    version: '1.0.0',
    description: 'Native Python language support',
    categories: ['Programming Languages', 'Linters'],
    keywords: ['python', 'basedpyright'],
    icon_url: null,
    vsix_url: 'https://example.com/python-1.0.0.vsix',
    folder_url: 'https://github.com/example/repo/tree/main/extensions/python',
    repository_url: null,
    installed_version: null,
    update_available: false,
    ...overrides,
  };
}

describe('repo-marketplace helpers', () => {
  it('builds extension ids', () => {
    expect(repoExtensionId(extension())).toBe('mrcode.python');
  });

  it('collects unique sorted categories', () => {
    const result = collectRepoCategories([
      extension(),
      extension({ name: 'cpp', categories: ['Programming Languages', 'Debuggers'] }),
    ]);
    expect(result).toEqual(['Debuggers', 'Linters', 'Programming Languages']);
  });

  it('filters by query across name, description, keywords and categories', () => {
    const extensions = [
      extension(),
      extension({
        name: 'git-history',
        display_name: 'Git History',
        description: 'View and search git log',
        categories: ['SCM Providers'],
        keywords: ['git', 'blame'],
      }),
    ];
    expect(filterRepoExtensions(extensions, 'git', null, false).map((ext) => ext.name)).toEqual([
      'git-history',
    ]);
    expect(filterRepoExtensions(extensions, 'basedpyright', null, false).map((ext) => ext.name)).toEqual([
      'python',
    ]);
    expect(filterRepoExtensions(extensions, 'scm', null, false).map((ext) => ext.name)).toEqual([
      'git-history',
    ]);
    expect(filterRepoExtensions(extensions, 'python linters', null, false)).toHaveLength(1);
    expect(filterRepoExtensions(extensions, 'python linters', null, false)[0].name).toBe('python');
  });

  it('filters by category and updates only', () => {
    const extensions = [
      extension(),
      extension({ name: 'git-history', categories: ['SCM Providers'], update_available: true }),
      extension({ name: 'cpp', categories: ['Programming Languages'] }),
    ];
    expect(filterRepoExtensions(extensions, '', 'Programming Languages', false)).toHaveLength(2);
    expect(filterRepoExtensions(extensions, '', null, true).map((ext) => ext.name)).toEqual([
      'git-history',
    ]);
    expect(repoUpdatesCount(extensions)).toBe(1);
  });

  it('maps updates by extension id', () => {
    const extensions = [
      extension({ update_available: true, installed_version: '0.9.0' }),
      extension({ name: 'cpp' }),
    ];
    const map = repoUpdateMap(extensions);
    expect(map.has('mrcode.python')).toBe(true);
    expect(map.has('mrcode.cpp')).toBe(false);
  });
});
