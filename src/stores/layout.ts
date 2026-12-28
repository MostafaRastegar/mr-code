import { get, writable } from '../lib/store';
import { editorStore } from './editor';

export type LayoutPaneType = 'editor' | 'panel';

export interface LayoutPane {
  id: string;
  type: LayoutPaneType;
  height?: number;
}

export interface LayoutColumn {
  id: string;
  width: number;
  panes: LayoutPane[];
}

export interface WorkspaceLayout {
  columns: LayoutColumn[];
}

export type LayoutPreset = 'single' | 'two' | 'three' | 'reset';
export type EditorLayoutPreset =
  | 'single'
  | 'twoColumns'
  | 'threeColumns'
  | 'twoRows'
  | 'threeRows'
  | 'grid2x2';
export type DropPosition = 'left' | 'right' | 'up' | 'down' | 'center';
export type PaneDropPosition = 'up' | 'down';

const STORAGE_KEY = 'mrcode-workspace-layout-v2';
const LEGACY_STORAGE_KEY = 'mrcode-workspace-layout-v1';
const DEFAULT_PANE_HEIGHT = 220;
const MIN_PANE_HEIGHT = 100;
const MAX_PANE_HEIGHT = 800;
let counter = 0;

export const maximizedPaneStore = writable<string | null>(null);
export const maximizedEditorGroupStore = writable<string | null>(null);

function nextId(prefix: string): string {
  counter += 1;
  return `${prefix}-${Date.now().toString(36)}-${counter}`;
}

function defaultLayout(): WorkspaceLayout {
  return {
    columns: [
      {
        id: 'col-1',
        width: 1,
        panes: [{ id: 'group-1', type: 'editor' }],
      },
    ],
  };
}

function sanitizeLayout(input: unknown): WorkspaceLayout {
  if (!input || typeof input !== 'object') return defaultLayout();
  const raw = input as { columns?: unknown };
  if (!Array.isArray(raw.columns) || raw.columns.length === 0) return defaultLayout();
  const seen = new Set<string>();
  const columns: LayoutColumn[] = [];
  for (const rawColumn of raw.columns) {
    if (!rawColumn || typeof rawColumn !== 'object') continue;
    const column = rawColumn as { id?: unknown; width?: unknown; panes?: unknown };
    if (!Array.isArray(column.panes)) continue;
    const panes: LayoutPane[] = [];
    for (const rawPane of column.panes) {
      if (!rawPane || typeof rawPane !== 'object') continue;
      const pane = rawPane as { id?: unknown; type?: unknown; height?: unknown };
      if (typeof pane.id !== 'string' || seen.has(pane.id)) continue;
      if (pane.type !== 'editor') continue;
      seen.add(pane.id);
      const normalized: LayoutPane = { id: pane.id, type: pane.type };
      if (typeof pane.height === 'number' && Number.isFinite(pane.height)) {
        normalized.height = Math.min(MAX_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, pane.height));
      }
      panes.push(normalized);
    }
    if (panes.length === 0) continue;
    const id = typeof column.id === 'string' ? column.id : nextId('col');
    const width = typeof column.width === 'number' && Number.isFinite(column.width) && column.width > 0 ? column.width : 1;
    columns.push({ id, width, panes });
  }
  if (columns.length === 0) return defaultLayout();
  if (!columns.some((column) => column.panes.some((pane) => pane.type === 'editor'))) {
    const groupId = nextId('group');
    columns[0].panes.unshift({ id: groupId, type: 'editor' });
  }
  return { columns };
}

function loadLayout(): WorkspaceLayout {
  if (typeof localStorage === 'undefined') return defaultLayout();
  try {
    let raw = localStorage.getItem(STORAGE_KEY);
    let legacy = false;
    if (!raw) {
      raw = localStorage.getItem(LEGACY_STORAGE_KEY);
      legacy = true;
    }
    if (!raw) return defaultLayout();
    const parsed = JSON.parse(raw);
    if (legacy && parsed && typeof parsed === 'object' && Array.isArray(parsed.columns)) {
      parsed.columns = parsed.columns
        .map((column: any) => ({
          ...column,
          panes: Array.isArray(column?.panes)
            ? column.panes.filter((pane: any) => pane?.type !== 'agent')
            : column?.panes,
        }))
        .filter((column: any) => Array.isArray(column.panes) && column.panes.length > 0);
    }
    const layout = sanitizeLayout(parsed);
    if (legacy) {
      saveLayout(layout);
      localStorage.removeItem(LEGACY_STORAGE_KEY);
    }
    return layout;
  } catch {
    return defaultLayout();
  }
}

let pendingLayout: WorkspaceLayout | null = null;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function saveLayout(layout: WorkspaceLayout): void {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(layout));
  } catch {
    // ignore persistence failure
  }
}

function scheduleSaveLayout(layout: WorkspaceLayout): void {
  pendingLayout = layout;
  if (typeof window === 'undefined') return;
  if (saveTimer !== null) return;
  saveTimer = setTimeout(() => {
    saveTimer = null;
    const pending = pendingLayout;
    pendingLayout = null;
    if (pending) saveLayout(pending);
  }, 250);
}

export function flushLayoutSave(): void {
  if (saveTimer !== null) {
    clearTimeout(saveTimer);
    saveTimer = null;
  }
  const pending = pendingLayout;
  pendingLayout = null;
  if (pending) saveLayout(pending);
}

function findPane(layout: WorkspaceLayout, paneId: string): { column: LayoutColumn; index: number } | null {
  for (const column of layout.columns) {
    const index = column.panes.findIndex((pane) => pane.id === paneId);
    if (index !== -1) return { column, index };
  }
  return null;
}

function editorPaneIds(layout: WorkspaceLayout): string[] {
  return layout.columns.flatMap((column) =>
    column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id)
  );
}

function reconcileEditorGroups(layout: WorkspaceLayout): void {
  const ids = editorPaneIds(layout);
  for (const id of ids) {
    editorStore.ensureGroup(id);
  }
  const state = editorStore.getState();
  if (!ids.includes(state.activeGroupId)) {
    if (ids.length > 0) editorStore.setActiveGroup(ids[0]);
  }
}

let layoutMutating = 0;

function pruneEmptyEditorPanesFromLayout(layout: WorkspaceLayout): void {
  const editorPaneCount = layout.columns.reduce(
    (count, column) => count + column.panes.filter((pane) => pane.type === 'editor').length,
    0
  );
  if (editorPaneCount <= 1) return;
  const state = editorStore.getState();
  const removed: string[] = [];
  for (const column of layout.columns) {
    column.panes = column.panes.filter((pane) => {
      if (pane.type !== 'editor') return true;
      const group = state.groups.find((item) => item.id === pane.id);
      if (group && group.tabIds.length > 0) return true;
      removed.push(pane.id);
      return false;
    });
  }
  if (removed.length === 0) return;
  layout.columns = layout.columns.filter((column) => column.panes.length > 0);
  for (const id of removed) {
    editorStore.closeGroup(id);
  }
}

function createLayoutStore() {
  const initial = loadLayout();
  const { subscribe, update, getState } = writable<WorkspaceLayout>(initial);
  reconcileEditorGroups(initial);

  const mutate = (updater: (layout: WorkspaceLayout) => WorkspaceLayout) => {
    layoutMutating += 1;
    try {
      update((layout) => {
        const next = sanitizeLayout(updater(layout));
        scheduleSaveLayout(next);
        reconcileEditorGroups(next);
        const maximizedId = get(maximizedPaneStore);
        if (maximizedId && !findPane(next, maximizedId)) {
          maximizedPaneStore.set(null);
        }
        const maximizedGroup = get(maximizedEditorGroupStore);
        if (maximizedGroup && !editorPaneIds(next).includes(maximizedGroup)) {
          maximizedEditorGroupStore.set(null);
        }
        return next;
      });
    } finally {
      layoutMutating -= 1;
    }
  };

  const createEditorPane = (): LayoutPane => {
    const id = nextId('group');
    const pane: LayoutPane = { id, type: 'editor' };
    editorStore.ensureGroup(id);
    return pane;
  };

  const ensureColumns = (layout: WorkspaceLayout, count: number) => {
    while (layout.columns.length < count) {
      const pane = createEditorPane();
      layout.columns.push({ id: nextId('col'), width: 1, panes: [pane] });
    }
  };

  const ensureColumnNotEmpty = (layout: WorkspaceLayout) => {
    if (layout.columns.length === 0) {
      const pane = createEditorPane();
      layout.columns.push({ id: nextId('col'), width: 1, panes: [pane] });
    }
    if (!layout.columns.some((column) => column.panes.some((pane) => pane.type === 'editor'))) {
      const pane = createEditorPane();
      layout.columns[0].panes.unshift(pane);
    }
  };

  const splitActiveEditor = (mode: 'left' | 'right' | 'up' | 'down') => {
    mutate((layout) => {
      const activeGroupId = editorStore.getState().activeGroupId;
      let sourceColumn = layout.columns.find((column) =>
        column.panes.some((pane) => pane.id === activeGroupId)
      );
      if (!sourceColumn) {
        sourceColumn = layout.columns.find((column) =>
          column.panes.some((pane) => pane.type === 'editor')
        );
      }
      if (!sourceColumn) return layout;
      const sourcePane = sourceColumn.panes.find((pane) => pane.type === 'editor');
      const sourceGroupId = sourcePane?.id ?? activeGroupId;
      const newPane = createEditorPane();
      const sourceState = editorStore.getState();
      const sourceGroup = sourceState.groups.find((group) => group.id === sourceGroupId);
      const tabToMove = sourceGroup?.activeTabId;
      if (mode === 'left' || mode === 'right') {
        const columnIndex = layout.columns.findIndex((column) => column.id === sourceColumn!.id);
        layout.columns.splice(mode === 'left' ? columnIndex : columnIndex + 1, 0, {
          id: nextId('col'),
          width: 1,
          panes: [newPane],
        });
      } else {
        const paneIndex = sourceColumn.panes.findIndex((pane) => pane.id === sourceGroupId);
        sourceColumn.panes.splice(mode === 'up' ? paneIndex : paneIndex + 1, 0, newPane);
      }
      if (tabToMove && (sourceGroup?.tabIds.length ?? 0) > 1) {
        editorStore.moveTab(tabToMove, newPane.id);
      } else {
        editorStore.setActiveGroup(newPane.id);
      }
      return layout;
    });
  };

  return {
    subscribe,
    getState,
    applyPreset: (preset: LayoutPreset) => {
      maximizedPaneStore.set(null);
      if (preset === 'reset') {
        const current = getState();
        const groups = current.columns.flatMap((column) =>
          column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id)
        );
        for (const id of groups) {
          editorStore.closeGroup(id);
        }
        editorStore.closeGroup('group-1');
        mutate(() => defaultLayout());
        return;
      }
      if (preset === 'single') {
        mutate((layout) => {
          const panes = layout.columns.flatMap((column) => column.panes);
          const unique: LayoutPane[] = [];
          const seen = new Set<string>();
          for (const pane of panes) {
            if (seen.has(pane.id)) continue;
            if (pane.type === 'panel' && unique.some((item) => item.type === 'panel')) continue;
            seen.add(pane.id);
            unique.push(pane);
          }
          return {
            columns: [{ id: layout.columns[0]?.id ?? nextId('col'), width: 1, panes: unique }],
          };
        });
        return;
      }
      if (preset === 'two') {
        mutate((layout) => {
          ensureColumns(layout, 2);
          return layout;
        });
        return;
      }
      mutate((layout) => {
        ensureColumns(layout, 3);
        return layout;
      });
    },

    splitActiveEditor: () => splitActiveEditor('right'),
    splitActiveEditorLeft: () => splitActiveEditor('left'),
    splitActiveEditorDown: () => splitActiveEditor('down'),
    splitActiveEditorUp: () => splitActiveEditor('up'),

    applyEditorLayout: (preset: EditorLayoutPreset) => {
      maximizedEditorGroupStore.set(null);
      const desired: number[][] =
        preset === 'single'
          ? [[1]]
          : preset === 'twoColumns'
            ? [[1], [1]]
            : preset === 'threeColumns'
              ? [[1], [1], [1]]
              : preset === 'twoRows'
                ? [[2]]
                : preset === 'threeRows'
                  ? [[3]]
                  : [
                      [2],
                      [2],
                    ];
      mutate((layout) => {
        const available = layout.columns.flatMap((column) =>
          column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id)
        );
        const total = desired.reduce((sum, counts) => sum + counts[0], 0);
        while (available.length < total) {
          available.push(createEditorPane().id);
        }
        const extra = available.slice(total);
        let cursor = 0;
        layout.columns = desired.map((counts) => {
          const panes: LayoutPane[] = [];
          for (let index = 0; index < counts[0]; index += 1) {
            panes.push({ id: available[cursor], type: 'editor' });
            cursor += 1;
          }
          return { id: nextId('col'), width: 1, panes };
        });
        for (const id of extra) {
          editorStore.closeGroup(id);
        }
        return layout;
      });
    },

    resetGroupSizes: () => {
      mutate((layout) => {
        layout.columns = layout.columns.map((column) => ({ ...column, width: 1 }));
        return layout;
      });
    },

    toggleMaximizeEditorGroup: () => {
      const current = get(maximizedEditorGroupStore);
      const active = editorStore.getState().activeGroupId;
      maximizedEditorGroupStore.set(current === active ? null : active);
    },

    closeColumn: (columnId: string) => {
      const current = getState();
      if (current.columns.length <= 1) return;
      const column = current.columns.find((item) => item.id === columnId);
      if (!column) return;
      mutate((layout) => {
        layout.columns = layout.columns.filter((item) => item.id !== columnId);
        ensureColumnNotEmpty(layout);
        return layout;
      });
      for (const pane of column.panes) {
        if (pane.type === 'editor') {
          editorStore.closeGroup(pane.id);
        }
      }
    },

    closePane: (paneId: string) => {
      mutate((layout) => {
        const found = findPane(layout, paneId);
        if (!found) return layout;
        if (found.column.panes.length === 1 && layout.columns.length === 1 && found.column.panes[0].type === 'editor') {
          return layout;
        }
        found.column.panes.splice(found.index, 1);
        if (found.column.panes.length === 0) {
          layout.columns = layout.columns.filter((column) => column.id !== found.column.id);
        }
        ensureColumnNotEmpty(layout);
        return layout;
      });
      const pane = getState().columns.flatMap((column) => column.panes).find((item) => item.id === paneId);
      if (!pane) editorStore.closeGroup(paneId);
    },

    movePane: (paneId: string, targetColumnId: string, position: DropPosition) => {
      mutate((layout) => {
        const found = findPane(layout, paneId);
        if (!found) return layout;
        const pane = found.column.panes[found.index];
        found.column.panes.splice(found.index, 1);
        const sourceColumn = found.column;
        if (sourceColumn.panes.length === 0) {
          layout.columns = layout.columns.filter((column) => column.id !== sourceColumn.id);
        }
        const targetColumn = layout.columns.find((column) => column.id === targetColumnId);
        if (!targetColumn) {
          if (layout.columns.length === 0) {
            layout.columns.push({ id: nextId('col'), width: 1, panes: [pane] });
          }
          ensureColumnNotEmpty(layout);
          return layout;
        }
        if (position === 'center') {
          targetColumn.panes.push(pane);
        } else {
          const index = layout.columns.findIndex((column) => column.id === targetColumnId);
          layout.columns.splice(position === 'left' ? index : index + 1, 0, {
            id: nextId('col'),
            width: 1,
            panes: [pane],
          });
        }
        pruneEmptyEditorPanesFromLayout(layout);
        ensureColumnNotEmpty(layout);
        return layout;
      });
    },

    dropTab: (tabId: string, targetColumnId: string, position: DropPosition) => {
      mutate((layout) => {
        const targetColumn = layout.columns.find((column) => column.id === targetColumnId);
        if (!targetColumn) return layout;
        const ensureEditorInColumn = (column: LayoutColumn): string => {
          const existing = column.panes.find((pane) => pane.type === 'editor');
          if (existing) return existing.id;
          const pane = createEditorPane();
          column.panes.unshift(pane);
          return pane.id;
        };
        if (position === 'center') {
          const groupId = ensureEditorInColumn(targetColumn);
          editorStore.moveTab(tabId, groupId);
          pruneEmptyEditorPanesFromLayout(layout);
          return layout;
        }
        const pane = createEditorPane();
        const index = layout.columns.findIndex((column) => column.id === targetColumnId);
        layout.columns.splice(position === 'left' ? index : index + 1, 0, {
          id: nextId('col'),
          width: 1,
          panes: [pane],
        });
        editorStore.moveTab(tabId, pane.id);
        pruneEmptyEditorPanesFromLayout(layout);
        return layout;
      });
    },

    dropTabOnPane: (tabId: string, targetPaneId: string, position: PaneDropPosition) => {
      mutate((layout) => {
        const found = findPane(layout, targetPaneId);
        if (!found) return layout;
        const pane = createEditorPane();
        found.column.panes.splice(position === 'up' ? found.index : found.index + 1, 0, pane);
        editorStore.moveTab(tabId, pane.id);
        pruneEmptyEditorPanesFromLayout(layout);
        return layout;
      });
    },

    movePaneOnPane: (paneId: string, targetPaneId: string, position: PaneDropPosition) => {
      mutate((layout) => {
        if (paneId === targetPaneId) return layout;
        const source = findPane(layout, paneId);
        const target = findPane(layout, targetPaneId);
        if (!source || !target) return layout;
        const pane = source.column.panes[source.index];
        source.column.panes.splice(source.index, 1);
        if (source.column.panes.length === 0) {
          layout.columns = layout.columns.filter((column) => column.id !== source.column.id);
        }
        const targetIndex = target.column.panes.findIndex((item) => item.id === targetPaneId);
        if (targetIndex === -1) {
          ensureColumnNotEmpty(layout);
          return layout;
        }
        target.column.panes.splice(position === 'up' ? targetIndex : targetIndex + 1, 0, pane);
        pruneEmptyEditorPanesFromLayout(layout);
        ensureColumnNotEmpty(layout);
        return layout;
      });
    },

    pruneEmptyEditorPanes: () => {
      mutate((layout) => {
        pruneEmptyEditorPanesFromLayout(layout);
        return layout;
      });
    },

    resizePaneHeight: (columnId: string, paneId: string, delta: number) => {
      mutate((layout) => {
        const column = layout.columns.find((item) => item.id === columnId);
        if (!column) return layout;
        const index = column.panes.findIndex((pane) => pane.id === paneId);
        if (index <= 0) return layout;
        const lower = column.panes[index];
        const upper = column.panes[index - 1];
        const lowerFixed = lower.type !== 'editor';
        const upperFixed = upper.type !== 'editor';
        if (!lowerFixed && !upperFixed) return layout;
        if (lowerFixed && upperFixed) {
          const upperHeight = upper.height ?? DEFAULT_PANE_HEIGHT;
          const lowerHeight = lower.height ?? DEFAULT_PANE_HEIGHT;
          const total = upperHeight + lowerHeight;
          const nextUpper = Math.min(total - MIN_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, upperHeight + delta));
          const nextLower = total - nextUpper;
          if (nextLower < MIN_PANE_HEIGHT || nextLower > MAX_PANE_HEIGHT) return layout;
          upper.height = nextUpper;
          lower.height = nextLower;
          return layout;
        }
        if (lowerFixed) {
          const current = lower.height ?? DEFAULT_PANE_HEIGHT;
          lower.height = Math.min(MAX_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, current - delta));
          return layout;
        }
        const current = upper.height ?? DEFAULT_PANE_HEIGHT;
        upper.height = Math.min(MAX_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, current + delta));
        return layout;
      });
    },

    resizeColumns: (columnId: string, delta: number) => {
      mutate((layout) => {
        const index = layout.columns.findIndex((column) => column.id === columnId);
        if (index === -1) return layout;
        const current = layout.columns[index];
        const neighbor = layout.columns[index + 1] ?? layout.columns[index - 1];
        if (!neighbor) return layout;
        const total = current.width + neighbor.width;
        const minWidth = 0.2;
        const nextWidth = Math.min(total - minWidth, Math.max(minWidth, current.width + delta));
        const otherWidth = total - nextWidth;
        if (nextWidth < minWidth || otherWidth < minWidth) return layout;
        current.width = nextWidth;
        neighbor.width = otherWidth;
        return layout;
      });
    },
  };
}

export const layoutStore = createLayoutStore();
export function getLayout(): WorkspaceLayout {
  return get(layoutStore);
}

let pruningEmptyPanes = false;
editorStore.subscribe(() => {
  if (layoutMutating > 0 || pruningEmptyPanes) return;
  const layout = get(layoutStore);
  const state = editorStore.getState();
  const editorPanes = layout.columns.flatMap((column) =>
    column.panes.filter((pane) => pane.type === 'editor')
  );
  if (editorPanes.length <= 1) return;
  const hasEmpty = editorPanes.some((pane) => {
    const group = state.groups.find((item) => item.id === pane.id);
    return !group || group.tabIds.length === 0;
  });
  if (!hasEmpty) return;
  pruningEmptyPanes = true;
  try {
    layoutStore.pruneEmptyEditorPanes();
  } finally {
    pruningEmptyPanes = false;
  }
});

if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', () => flushLayoutSave());
}

export interface LayoutDragInfo {
  kind: 'pane' | 'tab';
  id: string;
}

export const LAYOUT_DRAG_EVENT = 'mrcode-layout-drag';

let activeLayoutDrag: LayoutDragInfo | null = null;

export function getActiveLayoutDrag(): LayoutDragInfo | null {
  return activeLayoutDrag;
}

export function notifyLayoutDragStart(kind: LayoutDragInfo['kind'], id: string): void {
  activeLayoutDrag = { kind, id };
  if (typeof window === 'undefined') return;
  window.dispatchEvent(
    new CustomEvent(LAYOUT_DRAG_EVENT, { detail: activeLayoutDrag })
  );
}

export function notifyLayoutDragEnd(): void {
  activeLayoutDrag = null;
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent(LAYOUT_DRAG_EVENT, { detail: null }));
}
