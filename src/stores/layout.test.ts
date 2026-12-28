import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/monaco-loader', () => ({
  getLoadedMonaco: () => null,
}));
vi.mock('../lib/monaco-instance', () => ({
  getMonacoInstance: () => null,
  setMonacoInstance: () => {},
}));

import { layoutStore } from './layout';
import { editorStore } from './editor';
import { settingsStore } from '../lib/settings-store';
import { cloneDefaults } from '../lib/settings-schema';

function editorPaneIds() {
  return layoutStore.getState().columns.flatMap((column) =>
    column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id)
  );
}

describe('workspace layout split and cleanup', () => {
  beforeEach(() => {
    settingsStore.set(cloneDefaults());
    layoutStore.applyPreset('reset');
    const group = editorStore.getState().groups[0];
    for (const id of editorPaneIds()) editorStore.ensureGroup(id);
    editorStore.openFile('/w/a.ts', 'a', 'typescript', group.id);
    editorStore.openFile('/w/b.ts', 'b', 'typescript', group.id);
  });

  it('splits right when dropping a tab on the right edge of a single column', () => {
    expect(layoutStore.getState().columns).toHaveLength(1);
    layoutStore.dropTab('/w/b.ts', layoutStore.getState().columns[0].id, 'right');
    const columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(2);
    const groups = editorStore.getState().groups;
    expect(groups.find((group) => group.id === 'group-1')?.tabIds).toEqual(['/w/a.ts']);
    expect(groups.some((group) => group.tabIds.includes('/w/b.ts') && group.id !== 'group-1')).toBe(
      true
    );
  });

  it('closes an empty split when its last tab is closed', () => {
    layoutStore.dropTab('/w/b.ts', layoutStore.getState().columns[0].id, 'right');
    expect(layoutStore.getState().columns).toHaveLength(2);
    editorStore.closeTab('/w/b.ts');
    const columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(1);
    expect(columns[0].panes.map((pane) => pane.id)).toEqual(['group-1']);
  });

  it('closes an empty split when its last tab is moved to another group', () => {
    layoutStore.dropTab('/w/b.ts', layoutStore.getState().columns[0].id, 'right');
    expect(layoutStore.getState().columns).toHaveLength(2);
    editorStore.moveTab('/w/b.ts', 'group-1');
    const columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(1);
    expect(editorStore.getState().groups.find((group) => group.id === 'group-1')?.tabIds).toEqual([
      '/w/a.ts',
      '/w/b.ts',
    ]);
  });

  it('splits down when dropping a tab on the bottom edge and cleans up on close', () => {
    layoutStore.dropTabOnPane('/w/b.ts', 'group-1', 'down');
    let columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(1);
    expect(columns[0].panes).toHaveLength(2);
    expect(columns[0].panes[0].id).toBe('group-1');
    const lowerGroupId = columns[0].panes[1].id;
    expect(editorStore.getState().groups.find((group) => group.id === lowerGroupId)?.tabIds).toEqual([
      '/w/b.ts',
    ]);

    editorStore.closeTab('/w/b.ts');
    columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(1);
    expect(columns[0].panes.map((pane) => pane.id)).toEqual(['group-1']);
  });

  it('keeps the source group when splitting a single-tab editor', () => {
    editorStore.closeTab('/w/b.ts');
    layoutStore.splitActiveEditor();
    const columns = layoutStore.getState().columns;
    expect(columns).toHaveLength(2);
    expect(editorStore.getState().groups.find((group) => group.id === 'group-1')?.tabIds).toEqual([
      '/w/a.ts',
    ]);
  });

  it('cycles tabs across split groups with cycleTab', () => {
    layoutStore.dropTab('/w/b.ts', layoutStore.getState().columns[0].id, 'right');
    const splitGroup = editorStore.getState().groups.find((group) => group.id !== 'group-1');
    expect(splitGroup?.tabIds).toEqual(['/w/b.ts']);
    expect(editorStore.getState().activeGroupId).toBe(splitGroup?.id);

    editorStore.cycleTab(1);
    expect(editorStore.getState().activeGroupId).toBe('group-1');
    expect(editorStore.getState().activeTabId).toBe('/w/a.ts');

    editorStore.cycleTab(1);
    expect(editorStore.getState().activeGroupId).toBe(splitGroup?.id);
    expect(editorStore.getState().activeTabId).toBe('/w/b.ts');

    editorStore.cycleTab(-1);
    expect(editorStore.getState().activeGroupId).toBe('group-1');
    expect(editorStore.getState().activeTabId).toBe('/w/a.ts');
  });
});
