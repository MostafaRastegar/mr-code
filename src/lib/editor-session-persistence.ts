import { invoke } from './tauri';
import {
  editorStore,
  isDocumentDirty,
  type EditorGroup,
  type EditorSessionSnapshot,
  type EditorTab,
  type OpenFile,
} from '../stores/editor';
import { workspaceStore } from '../stores/workspace';
import { getLayout } from '../stores/layout';
import { isImageFile, languageFromPath } from './languages';
import { resolveLanguageForFile } from './language-resolver';
import { workspaceSessionKey } from './workspace-session-key';
import {
  initializeRecentClosedEditors,
  setClosedHistoryRecordingSuppressed,
} from './recent-closed-editors';

const SNAPSHOT_KEY_PREFIX = 'mrcode-editor-session:v1:';
const SAVE_DEBOUNCE_MS = 60;

interface PersistedEditorTab {
  path: string;
  label: string;
  groupId: string;
  isPinned?: boolean;
  markdownPreview?: boolean;
  htmlPreview?: boolean;
  svgPreview?: boolean;
  csvPreview?: boolean;
  language: string;
  languageAuto?: boolean;
  state: 'Open' | 'Dirty';
  content?: string;
}

interface PersistedEditorSession {
  version: 1;
  tabs: PersistedEditorTab[];
  groups: EditorGroup[];
  activeGroupId: string;
  activeTabId: string | null;
  updatedAt: number;
}

const EMPTY_SESSION: EditorSessionSnapshot = {
  openFiles: [],
  tabs: [],
  groups: [{ id: 'group-1', tabIds: [], activeTabId: null }],
  activeGroupId: 'group-1',
  activeTabId: null,
};

function snapshotStorageKey(workspaceKey: string): string {
  return `${SNAPSHOT_KEY_PREFIX}${workspaceKey}`;
}

function isVirtualPath(path: string): boolean {
  return (
    path.startsWith('untitled:') ||
    (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) && !path.startsWith('file:'))
  );
}

function buildSnapshot(
  state: ReturnType<typeof editorStore.getState>,
  includeCleanContent: boolean
): PersistedEditorSession {
  const fileTabs = state.tabs.filter((tab) => tab.kind !== 'webview');
  const persistedTabs: PersistedEditorTab[] = fileTabs.map((tab) => {
    const file = state.openFiles.get(tab.path);
    const dirty = tab.isDirty || (file ? isDocumentDirty(file.state) : false);
    const imageFile = isImageFile(tab.path);
    const includeContent =
      !imageFile && (includeCleanContent || dirty || isVirtualPath(tab.path) || !file);
    return {
      path: tab.path,
      label: tab.label,
      groupId: tab.groupId,
      isPinned: tab.isPinned,
      markdownPreview: tab.markdownPreview,
      htmlPreview: tab.htmlPreview,
      svgPreview: tab.svgPreview,
      csvPreview: tab.csvPreview,
      language: imageFile ? 'image' : file?.language || languageFromPath(tab.path),
      languageAuto: file?.languageAuto,
      state: dirty ? 'Dirty' : 'Open',
      ...(includeContent ? { content: file?.content ?? '' } : {}),
    };
  });
  const persistedPaths = new Set(persistedTabs.map((tab) => tab.path));
  const groups = state.groups
    .map((group) => ({
      id: group.id,
      tabIds: group.tabIds.filter((tabId) => persistedPaths.has(tabId)),
      activeTabId:
        group.activeTabId && persistedPaths.has(group.activeTabId)
          ? group.activeTabId
          : null,
      locked: group.locked || undefined,
    }))
    .filter((group) => group.tabIds.length > 0);
  const normalizedGroups =
    groups.length > 0 ? groups : [{ id: 'group-1', tabIds: [], activeTabId: null }];
  const activeGroupId = normalizedGroups.some((group) => group.id === state.activeGroupId)
    ? state.activeGroupId
    : normalizedGroups[0].id;
  const activeGroup = normalizedGroups.find((group) => group.id === activeGroupId);
  if (activeGroup && !activeGroup.activeTabId && activeGroup.tabIds.length > 0) {
    activeGroup.activeTabId = activeGroup.tabIds[activeGroup.tabIds.length - 1];
  }
  const activeTabId =
    state.activeTabId && persistedPaths.has(state.activeTabId)
      ? state.activeTabId
      : activeGroup?.activeTabId ?? null;
  return {
    version: 1,
    tabs: persistedTabs,
    groups: normalizedGroups,
    activeGroupId,
    activeTabId,
    updatedAt: Date.now(),
  };
}

const pendingRecoverySaves = new Map<string, string>();
let recoveryWriteInFlight = false;

async function flushRecoverySaves(): Promise<void> {
  if (recoveryWriteInFlight) return;
  recoveryWriteInFlight = true;
  try {
    while (pendingRecoverySaves.size > 0) {
      const next = pendingRecoverySaves.entries().next().value as [string, string];
      pendingRecoverySaves.delete(next[0]);
      try {
        await invoke('save_editor_recovery', {
          workspaceKey: next[0],
          payload: next[1],
        });
      } catch (error) {
        console.warn('[EditorSession] Failed to persist recovery snapshot:', error);
      }
    }
  } finally {
    recoveryWriteInFlight = false;
  }
}

function enqueueRecoverySnapshot(
  workspaceKey: string,
  state: ReturnType<typeof editorStore.getState>
): void {
  let payload: string;
  try {
    payload = JSON.stringify(buildSnapshot(state, false));
  } catch {
    return;
  }
  pendingRecoverySaves.set(workspaceKey, payload);
  void flushRecoverySaves();
}

function persistLocalSnapshot(
  workspaceKey: string,
  state: ReturnType<typeof editorStore.getState>
): void {
  if (typeof localStorage === 'undefined') return;
  const storageKey = snapshotStorageKey(workspaceKey);
  if (state.tabs.every((tab) => tab.kind === 'webview')) {
    try {
      localStorage.removeItem(storageKey);
    } catch {
      // ignore
    }
    return;
  }
  try {
    localStorage.setItem(storageKey, JSON.stringify(buildSnapshot(state, true)));
  } catch (error) {
    try {
      localStorage.setItem(storageKey, JSON.stringify(buildSnapshot(state, false)));
    } catch (fallbackError) {
      console.warn(
        '[EditorSession] Failed to persist workspace editor session:',
        error,
        fallbackError
      );
    }
  }
}

function persistSnapshot(workspaceKey: string, state: ReturnType<typeof editorStore.getState>): void {
  persistLocalSnapshot(workspaceKey, state);
  enqueueRecoverySnapshot(workspaceKey, state);
}

function parseSnapshot(raw: string | null): PersistedEditorSession | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    const record = parsed as Record<string, unknown>;
    if (record.version !== 1 || !Array.isArray(record.tabs)) return null;
    return record as unknown as PersistedEditorSession;
  } catch {
    return null;
  }
}

function readSnapshot(workspaceKey: string): PersistedEditorSession | null {
  if (typeof localStorage === 'undefined') return null;
  try {
    return parseSnapshot(localStorage.getItem(snapshotStorageKey(workspaceKey)));
  } catch {
    return null;
  }
}

async function readBestSnapshot(workspaceKey: string): Promise<PersistedEditorSession | null> {
  const localSnapshot = readSnapshot(workspaceKey);
  let diskSnapshot: PersistedEditorSession | null = null;
  try {
    const raw = await invoke<string | null>('load_editor_recovery', {
      workspaceKey,
    });
    if (typeof raw === 'string') {
      diskSnapshot = parseSnapshot(raw);
    }
  } catch {
    // Browser fallback or older backend: use localStorage only.
  }
  if (diskSnapshot && localSnapshot) {
    return (diskSnapshot.updatedAt || 0) >= (localSnapshot.updatedAt || 0)
      ? diskSnapshot
      : localSnapshot;
  }
  return diskSnapshot ?? localSnapshot;
}

async function hydrateSnapshot(
  snapshot: PersistedEditorSession
): Promise<EditorSessionSnapshot> {
  const tabs: EditorTab[] = [];
  const openFiles: OpenFile[] = [];
  const layoutGroupIds = getLayout()
    .columns.flatMap((column) =>
      column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id)
    )
    .filter(Boolean);
  const persistedGroupIds = new Set(
    (Array.isArray(snapshot.groups) ? snapshot.groups : []).map((group) => group.id)
  );
  const layoutGroupIdSet = new Set(layoutGroupIds);
  const fallbackGroupId =
    (layoutGroupIds.includes(snapshot.activeGroupId)
      ? snapshot.activeGroupId
      : layoutGroupIds[0]) ||
    (persistedGroupIds.has(snapshot.activeGroupId)
      ? snapshot.activeGroupId
      : snapshot.groups?.[0]?.id || 'group-1');
  const resolveGroupId = (groupId: string | undefined): string => {
    if (layoutGroupIds.length === 0) {
      return groupId && persistedGroupIds.has(groupId) ? groupId : fallbackGroupId;
    }
    if (groupId && layoutGroupIdSet.has(groupId)) return groupId;
    if (snapshot.activeGroupId && layoutGroupIdSet.has(snapshot.activeGroupId)) {
      return snapshot.activeGroupId;
    }
    return fallbackGroupId;
  };

  const resolved = await Promise.all(
    snapshot.tabs.map(async (entry) => {
      if (!entry || typeof entry.path !== 'string' || !entry.path) return null;
      const dirty = entry.state === 'Dirty';
      let content = typeof entry.content === 'string' ? entry.content : '';
      const imageFile = isImageFile(entry.path);
      if (!dirty && !isVirtualPath(entry.path)) {
        try {
          content = imageFile
            ? await invoke<string>('read_file_data_url', { path: entry.path })
            : await invoke<string>('read_file', { path: entry.path });
        } catch {
          content = imageFile ? '' : typeof entry.content === 'string' ? entry.content : '';
        }
      }
      const language = imageFile
        ? 'image'
        : resolveLanguageForFile(entry.path, entry.language || languageFromPath(entry.path));
      return { entry, dirty, content, language };
    })
  );

  for (const item of resolved) {
    if (!item) continue;
    const { entry, dirty, content, language } = item;
    const path = entry.path;
    const groupId = resolveGroupId(entry.groupId);
    tabs.push({
      id: path,
      path,
      label: entry.label || path.split(/[\\/]/).pop() || path,
      isDirty: dirty,
      isPinned: entry.isPinned === true,
      groupId,
      kind: 'file',
      markdownPreview: entry.markdownPreview === true ? true : undefined,
      htmlPreview: entry.htmlPreview === true ? true : undefined,
      svgPreview: entry.svgPreview === true ? true : undefined,
      csvPreview: entry.csvPreview === true ? true : undefined,
    });
    openFiles.push({
      path,
      content,
      state: dirty ? 'Dirty' : 'Open',
      language,
      languageAuto: entry.languageAuto,
    });
  }

  const persistedGroups = Array.isArray(snapshot.groups) ? snapshot.groups : [];
  const persistedGroupMap = new Map(
    persistedGroups
      .filter((group) => group && typeof group.id === 'string')
      .map((group) => [group.id, group])
  );
  const validTabIds = new Set(tabs.map((tab) => tab.id));
  const groups: EditorGroup[] = (layoutGroupIds.length > 0 ? layoutGroupIds : [fallbackGroupId]).map(
    (groupId) => {
      const persisted = persistedGroupMap.get(groupId);
      const tabIds = tabs
        .filter((tab) => tab.groupId === groupId)
        .map((tab) => tab.id);
      const persistedActive =
        persisted?.activeTabId && tabIds.includes(persisted.activeTabId)
          ? persisted.activeTabId
          : null;
      return {
        id: groupId,
        tabIds,
        activeTabId: persistedActive ?? tabIds[tabIds.length - 1] ?? null,
        locked: persisted?.locked || undefined,
      };
    }
  );
  for (const tab of tabs) {
    if (!groups.some((group) => group.tabIds.includes(tab.id))) {
      let group = groups.find((item) => item.id === tab.groupId || item.id === fallbackGroupId);
      if (!group) {
        group = { id: tab.groupId || 'group-1', tabIds: [], activeTabId: null };
        groups.push(group);
      }
      group.tabIds.push(tab.id);
      if (!group.activeTabId) group.activeTabId = tab.id;
    }
  }
  if (groups.length === 0) {
    groups.push({ id: 'group-1', tabIds: [], activeTabId: null });
  }
  const persistedActiveGroup = persistedGroupMap.get(snapshot.activeGroupId);
  const preferredActiveTabFromPersisted =
    persistedActiveGroup?.activeTabId && validTabIds.has(persistedActiveGroup.activeTabId)
      ? persistedActiveGroup.activeTabId
      : null;
  for (const group of groups) {
    if (group.id === snapshot.activeGroupId && preferredActiveTabFromPersisted) {
      group.activeTabId = preferredActiveTabFromPersisted;
      continue;
    }
    if (!group.activeTabId && group.tabIds.length > 0) {
      group.activeTabId = group.tabIds[group.tabIds.length - 1];
    }
  }
  const activeGroupId = groups.some((group) => group.id === snapshot.activeGroupId)
    ? snapshot.activeGroupId
    : groups.find((group) => group.tabIds.length > 0)?.id ?? groups[0].id;
  const activeGroup = groups.find((group) => group.id === activeGroupId);
  const activeTabId =
    snapshot.activeTabId && activeGroup?.tabIds.includes(snapshot.activeTabId)
      ? snapshot.activeTabId
      : activeGroup?.activeTabId ?? null;
  if (activeGroup && activeTabId) {
    activeGroup.activeTabId = activeTabId;
  }
  return {
    openFiles,
    tabs,
    groups,
    activeGroupId,
    activeTabId,
  };
}

export function initializeEditorSessionPersistence(): () => void {
  if (typeof window === 'undefined') return () => {};
  let activeKey = workspaceSessionKey(workspaceStore.getState().rootPath);
  let generation = 0;
  let restoring = false;
  let saveTimer: ReturnType<typeof setTimeout> | undefined;
  let disposed = false;

  const clearSaveTimer = () => {
    if (saveTimer !== undefined) {
      clearTimeout(saveTimer);
      saveTimer = undefined;
    }
  };

  const scheduleSave = () => {
    if (disposed || restoring || saveTimer !== undefined) return;
    saveTimer = setTimeout(() => {
      saveTimer = undefined;
      if (!disposed && !restoring) {
        persistLocalSnapshot(activeKey, editorStore.getState());
      }
    }, SAVE_DEBOUNCE_MS);
  };

  const flushSave = () => {
    clearSaveTimer();
    if (!restoring) persistSnapshot(activeKey, editorStore.getState());
  };

  const restoreWorkspaceSnapshot = async (key: string, token: number) => {
    restoring = true;
    setClosedHistoryRecordingSuppressed(true);
    if (editorStore.getState().tabs.length > 0) {
      editorStore.restoreSession(EMPTY_SESSION);
    }
    try {
      const snapshot = await readBestSnapshot(key);
      if (disposed || token !== generation || key !== activeKey) return;
      if (!snapshot) {
        if (token === generation) {
          editorStore.restoreSession(EMPTY_SESSION);
        }
        return;
      }
      const hydrated = await hydrateSnapshot(snapshot);
      if (disposed || token !== generation || key !== activeKey) return;
      editorStore.restoreSession(hydrated);
      const activeTab = hydrated.tabs.find((tab) => tab.id === hydrated.activeTabId);
      if (activeTab && !isVirtualPath(activeTab.path)) {
        workspaceStore.selectFile(activeTab.path);
      }
    } catch (error) {
      console.warn('[EditorSession] Failed to restore workspace editor session:', error);
      if (token === generation) {
        editorStore.restoreSession(EMPTY_SESSION);
      }
    } finally {
      if (token === generation) {
        restoring = false;
        setClosedHistoryRecordingSuppressed(false);
      }
    }
  };

  const disposeRecent = initializeRecentClosedEditors();

  const unsubscribeEditor = editorStore.subscribe(() => {
    if (disposed || restoring) return;
    enqueueRecoverySnapshot(activeKey, editorStore.getState());
    scheduleSave();
  });
  const unsubscribeWorkspace = workspaceStore.subscribe((state) => {
    const nextKey = workspaceSessionKey(state.rootPath);
    if (nextKey === activeKey) return;
    clearSaveTimer();
    if (!restoring) {
      persistSnapshot(activeKey, editorStore.getState());
    }
    activeKey = nextKey;
    generation += 1;
    void restoreWorkspaceSnapshot(nextKey, generation);
  });

  const handlePageHide = () => flushSave();
  const handleBeforeUnload = () => flushSave();
  const handleVisibilityChange = () => {
    if (document.visibilityState === 'hidden') flushSave();
  };
  window.addEventListener('pagehide', handlePageHide);
  window.addEventListener('beforeunload', handleBeforeUnload);
  document.addEventListener('visibilitychange', handleVisibilityChange);

  generation += 1;
  void restoreWorkspaceSnapshot(activeKey, generation);

  return () => {
    if (disposed) return;
    flushSave();
    disposed = true;
    generation += 1;
    restoring = false;
    setClosedHistoryRecordingSuppressed(false);
    clearSaveTimer();
    unsubscribeEditor();
    unsubscribeWorkspace();
    disposeRecent();
    window.removeEventListener('pagehide', handlePageHide);
    window.removeEventListener('beforeunload', handleBeforeUnload);
    document.removeEventListener('visibilitychange', handleVisibilityChange);
  };
}
