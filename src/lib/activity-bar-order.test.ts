import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ACTIVITY_BAR_ORDER_STORAGE_KEY,
  reorderActivityIds,
  sanitizeActivityBarOrder,
  sortOrderedActivities,
} from './activity-bar-order';

describe('activity bar ordering helpers', () => {
  it('sanitizes stored order by removing invalid and duplicate ids', () => {
    expect(sanitizeActivityBarOrder(['scm', '', 'explorer', 'scm', 42, null])).toEqual([
      'scm',
      'explorer',
    ]);
    expect(sanitizeActivityBarOrder('invalid')).toEqual([]);
  });

  it('sorts remembered ids first and falls back to priority for new items', () => {
    const items = [
      { id: 'explorer', priority: 100 },
      { id: 'search', priority: 90 },
      { id: 'scm', priority: 80 },
      { id: 'extension-view', priority: 200 },
    ];

    expect(
      sortOrderedActivities(items, ['scm', 'explorer']).map((item) => item.id)
    ).toEqual(['scm', 'explorer', 'extension-view', 'search']);
  });

  it('moves an item before or after a target id', () => {
    const ids = ['explorer', 'search', 'scm', 'debug'];

    expect(reorderActivityIds(ids, 'debug', 'search', 'before')).toEqual([
      'explorer',
      'debug',
      'search',
      'scm',
    ]);
    expect(reorderActivityIds(ids, 'explorer', 'search', 'after')).toEqual([
      'search',
      'explorer',
      'scm',
      'debug',
    ]);
  });

  it('ignores invalid reorder requests', () => {
    const ids = ['explorer', 'search'];
    expect(reorderActivityIds(ids, 'explorer', 'explorer', 'before')).toBe(ids);
    expect(reorderActivityIds(ids, 'missing', 'search', 'before')).toBe(ids);
    expect(reorderActivityIds(ids, 'explorer', 'missing', 'before')).toBe(ids);
  });
});

describe('activity bar order persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetModules();
  });

  it('persists reordered ids across store reloads', async () => {
    const first = await import('./activity-bar-order');
    first.activityBarOrderStore.setOrder(['scm', 'explorer', 'search']);
    expect(JSON.parse(localStorage.getItem(ACTIVITY_BAR_ORDER_STORAGE_KEY) ?? 'null')).toEqual([
      'scm',
      'explorer',
      'search',
    ]);

    vi.resetModules();
    const second = await import('./activity-bar-order');
    expect(second.activityBarOrderStore.getState()).toEqual([
      'scm',
      'explorer',
      'search',
    ]);
  });

  it('falls back to an empty order when persisted data is invalid', async () => {
    localStorage.setItem(ACTIVITY_BAR_ORDER_STORAGE_KEY, '{not-json');
    const module = await import('./activity-bar-order');
    expect(module.activityBarOrderStore.getState()).toEqual([]);
  });
});
