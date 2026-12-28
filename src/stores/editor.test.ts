import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../lib/monaco-loader', () => ({
  getLoadedMonaco: () => null,
}));
vi.mock('../lib/monaco-instance', () => ({
  getMonacoInstance: () => null,
  setMonacoInstance: () => {},
}));

import { editorStore } from './editor';
import { settingsStore } from '../lib/settings-store';
import { cloneDefaults } from '../lib/settings-schema';

function resetEditor() {
  editorStore.restoreSession({
    openFiles: [],
    tabs: [],
    groups: [{ id: 'group-1', tabIds: [], activeTabId: null }],
    activeGroupId: 'group-1',
    activeTabId: null,
  });
}

describe('editor store preview and limit settings', () => {
  beforeEach(() => {
    resetEditor();
    settingsStore.set(cloneDefaults());
  });

  it('replaces an existing preview tab when opening another preview', () => {
    editorStore.openFile('/w/a.ts', 'a', 'typescript', undefined, { preview: true });
    editorStore.openFile('/w/b.ts', 'b', 'typescript', undefined, { preview: true });
    const state = editorStore.getState();
    expect(state.tabs.map((tab) => tab.path)).toEqual(['/w/b.ts']);
    expect(state.tabs[0].isPreview).toBe(true);

    editorStore.openFile('/w/c.ts', 'c', 'typescript');
    const next = editorStore.getState();
    expect(next.tabs.map((tab) => tab.path)).toEqual(['/w/b.ts', '/w/c.ts']);
    expect(next.tabs.find((tab) => tab.path === '/w/c.ts')?.isPreview).toBe(false);
  });

  it('promotes a preview tab when it becomes active', () => {
    editorStore.openFile('/w/a.ts', 'a', 'typescript', undefined, { preview: true });
    editorStore.openFile('/w/b.ts', 'b', 'typescript');
    editorStore.switchTab('/w/a.ts');
    expect(editorStore.getState().tabs.find((tab) => tab.id === '/w/a.ts')?.isPreview).toBe(false);
  });

  it('closes oldest clean tabs beyond the configured editor limit', () => {
    const settings = cloneDefaults();
    settings.workbench.editorLimitEnabled = true;
    settings.workbench.editorLimit = 2;
    settingsStore.set(settings);

    editorStore.openFile('/w/a.ts', 'a', 'typescript');
    editorStore.openFile('/w/b.ts', 'b', 'typescript');
    editorStore.openFile('/w/c.ts', 'c', 'typescript');
    const state = editorStore.getState();
    expect(state.tabs.map((tab) => tab.path)).toEqual(['/w/b.ts', '/w/c.ts']);
    expect(state.openFiles.has('/w/a.ts')).toBe(false);
  });
});
