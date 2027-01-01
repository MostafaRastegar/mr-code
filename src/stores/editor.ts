import { get, writable } from '../lib/store';
import { getLoadedMonaco } from '../lib/monaco-loader';
import { getMonacoInstance } from '../lib/monaco-instance';
import { isCsvFile, isHtmlFile, isMarkdownFile, isSvgFile } from '../lib/languages';
import { settingsStore } from '../lib/settings-store';

/**
 * STATE MACHINE: DocumentLifecycle
 *
 * Tracks the lifecycle state of an open document in the editor.
 *
 * State Diagram:
 *
 *   Closed ──► Opening ──► Open ──► Dirty ──► Saving ──► Open
 *     ▲           │                   ▲          │          │
 *     │   (error) │                   │  (fail)  │          │
 *     │           ▼                   │          ▼          │
 *     │        Closed                 └───── Dirty         │
 *     │                                                     │
 *     │                        Closing                      │
 *     │                     ▲         ▲                     │
 *     │                     │         │                     │
 *     │              (from Open) (from Dirty, force)        │
 *     └─────────────────────┴─────────┘                     │
 *                                                           │
 *     Closed ◄────────── Closing ◄──────────────────────────┘
 *
 * Transitions:
 *   Closed   -> Opening   (openFile() called, loading content)
 *   Opening  -> Open      (content loaded, tab created, model set)
 *   Opening  -> Closed    (load failed, file not found)
 *   Open     -> Dirty     (user edits content, model change detected)
 *   Dirty    -> Saving    (save initiated, content being written to disk)
 *   Saving   -> Open      (save completed successfully, file on disk matches editor)
 *   Saving   -> Dirty     (save failed, content still modified in memory)
 *   Open     -> Closing   (closeTab() called on clean file)
 *   Dirty    -> Closing   (closeTab(force=true) called, discarding changes)
 *   Closing  -> Closed    (Monaco model disposed, tab removed)
 *
 * Concurrency:
 *   Store updates are synchronous within their update callbacks.
 *   No races possible — this is purely UI state.
 *   However, the save operation is async (IPC to backend). Between initiating
 *   save and receiving confirmation, the user can continue editing, which
 *   transitions Saving -> Dirty (the save result then applies to the old content,
 *   and the document remains Dirty with the new unsaved changes).
 *
 * Interruption Table:
 * ┌──────────┬────────────────────────────────────────────────────────────────┐
 * │ State    │ What happens if app crashes or frontend reloads               │
 * ├──────────┼────────────────────────────────────────────────────────────────┤
 * │ Closed   │ Safe. No data to lose.                                        │
 * │ Opening  │ No data loss. File content is on disk. Reopen after restart.  │
 * │ Open     │ No data loss. Content matches disk (clean state).             │
 * │ Dirty    │ DATA LOSS. Unsaved changes in Monaco model are lost.          │
 * │          │ The file on disk has the last saved version.                  │
 * │          │ TODO: Consider auto-save or recovery file mechanism.          │
 * │ Saving   │ UNCERTAIN. Save IPC may or may not have completed.           │
 * │          │ File on disk may have old or new content.                     │
 * │          │ On restart: file reflects whatever was last written to disk.  │
 * │ Closing  │ Monaco model being disposed. No data loss (content already   │
 * │          │ saved or user chose to discard).                              │
 * └──────────┴────────────────────────────────────────────────────────────────┘
 */
export type DocumentState = 'Closed' | 'Opening' | 'Open' | 'Dirty' | 'Saving' | 'Closing';

/** Backward-compatible helper: returns true if document has unsaved changes. */
export function isDocumentDirty(state: DocumentState): boolean {
  return state === 'Dirty' || state === 'Saving';
}

export interface OpenFile {
  path: string;
  content: string;
  savedContent?: string;
  state: DocumentState;
  language: string;
  languageAuto?: boolean;
}

export interface EditorTab {
  id: string;
  path: string;
  label: string;
  isDirty: boolean;
  isPinned: boolean;
  isPreview?: boolean;
  groupId: string;
  kind?: 'file' | 'webview';
  webviewPanelId?: string;
  markdownPreview?: boolean;
  htmlPreview?: boolean;
  svgPreview?: boolean;
  csvPreview?: boolean;
}

export interface EditorGroup {
  id: string;
  tabIds: string[];
  activeTabId: string | null;
  locked?: boolean;
}

interface EditorState {
  openFiles: Map<string, OpenFile>;
  tabs: EditorTab[];
  groups: EditorGroup[];
  activeGroupId: string;
  activeTabId: string | null;
  recentGroupIds: string[];
  autoSaveEnabled: boolean;
  autoSaveDelay: number;
}

export interface EditorSessionSnapshot {
  openFiles: OpenFile[];
  tabs: EditorTab[];
  groups: EditorGroup[];
  activeGroupId?: string;
  activeTabId?: string | null;
}

export function editorPathToUri(path: string): string {
  if (/^[A-Za-z]:[\\/]/.test(path)) {
    return `file://${path}`;
  }
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(path)) {
    return path;
  }
  return `file://${path}`;
}

function syncActiveGroup(state: EditorState): void {
  if (!state.groups.some((group) => group.id === state.activeGroupId)) {
    state.activeGroupId = state.groups[0]?.id ?? 'group-1';
  }
  const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
  state.activeTabId = activeGroup?.activeTabId ?? null;
  if (state.activeGroupId) {
    state.recentGroupIds = [
      state.activeGroupId,
      ...state.recentGroupIds.filter((id) => id !== state.activeGroupId),
    ];
  }
  const validGroupIds = new Set(state.groups.map((group) => group.id));
  state.recentGroupIds = state.recentGroupIds.filter((id) => validGroupIds.has(id));
}

function resolveUnlockedGroup(state: EditorState, preferred: string): string {
  const target = state.groups.find((group) => group.id === preferred);
  if (target && !target.locked) return preferred;
  for (const id of state.recentGroupIds) {
    const group = state.groups.find((item) => item.id === id);
    if (group && !group.locked) return group.id;
  }
  const unlocked = state.groups.find((group) => !group.locked);
  return unlocked?.id ?? preferred;
}

function reorderPinnedTabs(state: EditorState, group: EditorGroup): void {
  const isPinned = (id: string) => Boolean(state.tabs.find((tab) => tab.id === id)?.isPinned);
  const pinned = group.tabIds.filter(isPinned);
  const rest = group.tabIds.filter((id) => !isPinned(id));
  group.tabIds = [...pinned, ...rest];
}

/** Derive tab isDirty from the OpenFile state for backward compatibility. */
function deriveTabDirty(tabs: EditorTab[], path: string, fileState: DocumentState): EditorTab[] {
  const dirty = isDocumentDirty(fileState);
  let changed = false;
  const next = tabs.map((tab) => {
    if (tab.path !== path || tab.isDirty === dirty) return tab;
    changed = true;
    return { ...tab, isDirty: dirty };
  });
  return changed ? next : tabs;
}

function createEditorStore() {
  const { subscribe, update, getState } = writable<EditorState>({
    openFiles: new Map(),
    tabs: [],
    groups: [{ id: 'group-1', tabIds: [], activeTabId: null }],
    activeGroupId: 'group-1',
    activeTabId: null,
    recentGroupIds: ['group-1'],
    autoSaveEnabled: false,
    autoSaveDelay: 1000,
  });

  return {
    subscribe,
    getState,
    ensureGroup: (groupId: string) => {
      update((state) => {
        if (!state.groups.some((group) => group.id === groupId)) {
          state.groups.push({ id: groupId, tabIds: [], activeTabId: null });
        }
        syncActiveGroup(state);
        return state;
      });
    },

    closeGroup: (groupId: string) => {
      update((state) => {
        const group = state.groups.find((item) => item.id === groupId);
        if (!group) return state;
        for (const tabId of group.tabIds) {
          const index = state.tabs.findIndex((tab) => tab.id === tabId);
          if (index === -1) continue;
          const tab = state.tabs[index];
          state.openFiles.delete(tab.path);
          state.tabs.splice(index, 1);
        }
        state.groups = state.groups.filter((item) => item.id !== groupId);
        if (state.groups.length === 0) {
          state.groups.push({ id: 'group-1', tabIds: [], activeTabId: null });
        }
        syncActiveGroup(state);
        return state;
      });
    },

    setActiveGroup: (groupId: string) => {
      update((state) => {
        if (!state.groups.some((group) => group.id === groupId)) {
          state.groups.push({ id: groupId, tabIds: [], activeTabId: null });
        }
        state.activeGroupId = groupId;
        syncActiveGroup(state);
        return state;
      });
    },

    moveTab: (tabId: string, targetGroupId: string, index?: number) => {
      update((state) => {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab) return state;
        if (!state.groups.some((group) => group.id === targetGroupId)) {
          state.groups.push({ id: targetGroupId, tabIds: [], activeTabId: null });
        }
        const sourceGroup = state.groups.find((group) => group.id === tab.groupId);
        if (sourceGroup) {
          const sourceIndex = sourceGroup.tabIds.indexOf(tabId);
          if (sourceIndex !== -1) sourceGroup.tabIds.splice(sourceIndex, 1);
          if (sourceGroup.activeTabId === tabId) {
            sourceGroup.activeTabId = sourceGroup.tabIds[Math.max(0, sourceIndex - 1)] ?? null;
          }
        }
        const targetGroup = state.groups.find((group) => group.id === targetGroupId)!;
        const targetIndex = targetGroup.tabIds.indexOf(tabId);
        if (targetIndex !== -1) targetGroup.tabIds.splice(targetIndex, 1);
        if (typeof index === 'number') {
          targetGroup.tabIds.splice(Math.max(0, Math.min(index, targetGroup.tabIds.length)), 0, tabId);
        } else {
          targetGroup.tabIds.push(tabId);
        }
        tab.groupId = targetGroupId;
        targetGroup.activeTabId = tabId;
        state.activeGroupId = targetGroupId;
        syncActiveGroup(state);
        return state;
      });
    },

    openFile: (
      path: string,
      content: string,
      language: string = 'typescript',
      groupId?: string,
      options?: { languageAuto?: boolean; preview?: boolean }
    ) => {
      update((state) => {
        const id = path;
        const label = path.split('/').pop() || path;
        const requestedGroupId = groupId ?? state.activeGroupId;
        const preview = options?.preview === true;
        const existingTab = state.tabs.find((t) => t.id === id);
        const targetGroupId =
          existingTab?.groupId && !groupId ? existingTab.groupId : resolveUnlockedGroup(state, requestedGroupId);
        if (!state.groups.some((group) => group.id === targetGroupId)) {
          state.groups.push({ id: targetGroupId, tabIds: [], activeTabId: null });
        }

        if (preview) {
          const group = state.groups.find((item) => item.id === targetGroupId);
          const stalePreviewIds = (group?.tabIds ?? []).filter((tabId) => {
            if (tabId === id) return false;
            const candidate = state.tabs.find((tab) => tab.id === tabId);
            if (!candidate || !candidate.isPreview || candidate.isPinned) return false;
            const candidateFile = state.openFiles.get(candidate.path);
            return !isDocumentDirty(candidateFile?.state ?? 'Closed');
          });
          for (const previewId of stalePreviewIds) {
            const candidate = state.tabs.find((tab) => tab.id === previewId);
            if (!candidate) continue;
            state.openFiles.delete(candidate.path);
            state.tabs = state.tabs.filter((tab) => tab.id !== previewId);
            if (group) {
              group.tabIds = group.tabIds.filter((tabId) => tabId !== previewId);
              if (group.activeTabId === previewId) group.activeTabId = null;
            }
          }
        }

        state.openFiles.set(path, {
          path,
          content,
          savedContent: content,
          state: 'Open',
          language,
          languageAuto: options?.languageAuto,
        });

        const existing = state.tabs.find((t) => t.id === id);
        if (!existing) {
          state.tabs.push({
            id,
            path,
            label,
            isDirty: false,
            isPinned: false,
            isPreview: preview,
            groupId: targetGroupId,
          });
          const targetGroup = state.groups.find((group) => group.id === targetGroupId)!;
          targetGroup.tabIds.push(id);
          targetGroup.activeTabId = id;
          state.activeGroupId = targetGroupId;
        } else {
          if (!preview) existing.isPreview = false;
          existing.groupId = existing.groupId || targetGroupId;
          const group = state.groups.find((item) => item.id === existing.groupId);
          if (group) {
            if (!group.tabIds.includes(id)) group.tabIds.push(id);
            group.activeTabId = id;
            state.activeGroupId = group.id;
          }
        }

        const settings = get(settingsStore);
        if (settings.workbench.editorLimitEnabled && settings.workbench.editorLimit >= 1) {
          const limit = settings.workbench.editorLimit;
          const targetGroup = state.groups.find((group) => group.id === targetGroupId);
          if (targetGroup && targetGroup.tabIds.length > limit) {
            for (const candidateId of [...targetGroup.tabIds]) {
              if (targetGroup.tabIds.length <= limit) break;
              if (candidateId === id) continue;
              const candidate = state.tabs.find((tab) => tab.id === candidateId);
              if (!candidate || candidate.isPinned) continue;
              const candidateFile = state.openFiles.get(candidate.path);
              if (isDocumentDirty(candidateFile?.state ?? 'Closed')) continue;
              state.openFiles.delete(candidate.path);
              state.tabs = state.tabs.filter((tab) => tab.id !== candidateId);
              const index = targetGroup.tabIds.indexOf(candidateId);
              if (index !== -1) targetGroup.tabIds.splice(index, 1);
              if (targetGroup.activeTabId === candidateId) {
                targetGroup.activeTabId = targetGroup.tabIds[Math.max(0, index - 1)] ?? null;
              }
            }
          }
        }

        syncActiveGroup(state);

        return state;
      });
    },

    restoreSession: (snapshot: EditorSessionSnapshot) => {
      update((state) => {
        state.openFiles = new Map(
          snapshot.openFiles.map((file) => [
            file.path,
            {
              ...file,
              savedContent:
                file.savedContent ?? (file.state === 'Open' ? file.content : undefined),
            },
          ])
        );
        state.tabs = snapshot.tabs.map((tab) => ({ ...tab }));
        const groups = snapshot.groups
          .map((group) => ({
            ...group,
            tabIds: group.tabIds.filter((tabId) =>
              state.tabs.some((tab) => tab.id === tabId)
            ),
            activeTabId:
              group.activeTabId &&
              state.tabs.some((tab) => tab.id === group.activeTabId)
                ? group.activeTabId
                : null,
          }))
          .filter((group) => group.tabIds.length > 0 || group.id === snapshot.activeGroupId);
        state.groups =
          groups.length > 0 ? groups : [{ id: 'group-1', tabIds: [], activeTabId: null }];
        state.activeGroupId =
          snapshot.activeGroupId &&
          state.groups.some((group) => group.id === snapshot.activeGroupId)
            ? snapshot.activeGroupId
            : state.groups[0].id;
        const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
        if (activeGroup && !activeGroup.activeTabId) {
          activeGroup.activeTabId = activeGroup.tabIds[activeGroup.tabIds.length - 1] ?? null;
        }
        state.activeTabId =
          snapshot.activeTabId &&
          state.tabs.some(
            (tab) =>
              tab.id === snapshot.activeTabId &&
              tab.groupId === state.activeGroupId
          )
            ? snapshot.activeTabId
            : activeGroup?.activeTabId ?? null;
        if (activeGroup && state.activeTabId) {
          activeGroup.activeTabId = state.activeTabId;
        }
        state.recentGroupIds = [state.activeGroupId];
        syncActiveGroup(state);
        return state;
      });
    },

    closeTab: (tabId: string, force: boolean = false) => {
      update((state) => {
        const index = state.tabs.findIndex((t) => t.id === tabId);
        if (index === -1) return state;

        const tab = state.tabs[index];
        const file = state.openFiles.get(tab.path);
        const fileState = file?.state ?? 'Closed';

        if (!force && isDocumentDirty(fileState)) {
          return state;
        }

        if (file) {
          state.openFiles.set(tab.path, { ...file, state: 'Closing' });
        }

        state.openFiles.delete(tab.path);
        state.tabs.splice(index, 1);

        const group = state.groups.find((item) => item.id === tab.groupId);
        if (group) {
          const groupIndex = group.tabIds.indexOf(tabId);
          if (groupIndex !== -1) group.tabIds.splice(groupIndex, 1);
          if (group.activeTabId === tabId) {
            group.activeTabId = group.tabIds[Math.max(0, groupIndex - 1)] ?? null;
          }
        }

        syncActiveGroup(state);

        return state;
      });
    },

    cycleTab: (delta: number) => {
      update((state) => {
        const groupsWithTabs = state.groups.filter((group) => group.tabIds.length > 0);
        if (groupsWithTabs.length === 0) return state;
        const currentGroup =
          state.groups.find((item) => item.id === state.activeGroupId) ?? groupsWithTabs[0];
        const flatOrder = groupsWithTabs.flatMap((group) =>
          group.tabIds.map((tabId) => ({ groupId: group.id, tabId }))
        );
        const currentTabId = currentGroup?.activeTabId ?? state.activeTabId;
        const currentIndex = flatOrder.findIndex((entry) => entry.tabId === currentTabId);
        const nextIndex =
          currentIndex === -1
            ? delta >= 0
              ? 0
              : flatOrder.length - 1
            : (currentIndex + delta + flatOrder.length) % flatOrder.length;
        const target = flatOrder[nextIndex];
        const targetGroup = state.groups.find((group) => group.id === target.groupId);
        if (!targetGroup) return state;
        targetGroup.activeTabId = target.tabId;
        state.activeGroupId = targetGroup.id;
        syncActiveGroup(state);
        return state;
      });
    },

    switchTab: (tabId: string) => {
      update((state) => {
        const tab = state.tabs.find((t) => t.id === tabId);
        if (!tab) return state;
        if (tab.isPreview) tab.isPreview = false;

        const group = state.groups.find((item) => item.id === tab.groupId);
        if (group) {
          group.activeTabId = tabId;
          state.activeGroupId = group.id;
        }
        syncActiveGroup(state);

        return state;
      });
    },

    setTabPinned: (tabId: string, pinned: boolean) => {
      update((state) => {
        const tab = state.tabs.find((item) => item.id === tabId);
        if (!tab || tab.isPinned === pinned) return state;
        tab.isPinned = pinned;
        const group = state.groups.find((item) => item.id === tab.groupId);
        if (group) reorderPinnedTabs(state, group);
        return state;
      });
    },

    togglePinTab: (tabId?: string) => {
      update((state) => {
        const targetId = tabId ?? state.activeTabId;
        const tab = state.tabs.find((item) => item.id === targetId);
        if (!tab) return state;
        tab.isPinned = !tab.isPinned;
        const group = state.groups.find((item) => item.id === tab.groupId);
        if (group) reorderPinnedTabs(state, group);
        return state;
      });
    },

    setGroupLocked: (groupId: string, locked: boolean) => {
      update((state) => {
        const group = state.groups.find((item) => item.id === groupId);
        if (!group) return state;
        group.locked = locked || undefined;
        return state;
      });
    },

    toggleGroupLock: (groupId?: string) => {
      update((state) => {
        const targetId = groupId ?? state.activeGroupId;
        const group = state.groups.find((item) => item.id === targetId);
        if (!group) return state;
        group.locked = group.locked ? undefined : true;
        return state;
      });
    },

    toggleMarkdownPreview: (tabId?: string) => {
      update((state) => {
        const targetId = tabId ?? state.activeTabId;
        const tab = state.tabs.find((item) => item.id === targetId);
        if (!tab) return state;
        const file = state.openFiles.get(tab.path);
        if (!isMarkdownFile(tab.path, file?.language)) return state;
        tab.markdownPreview = !tab.markdownPreview;
        return state;
      });
    },

    toggleHtmlPreview: (tabId?: string) => {
      update((state) => {
        const targetId = tabId ?? state.activeTabId;
        const tab = state.tabs.find((item) => item.id === targetId);
        if (!tab) return state;
        const file = state.openFiles.get(tab.path);
        if (!isHtmlFile(tab.path, file?.language)) return state;
        tab.htmlPreview = !tab.htmlPreview;
        return state;
      });
    },

    toggleSvgPreview: (tabId?: string) => {
      update((state) => {
        const targetId = tabId ?? state.activeTabId;
        const tab = state.tabs.find((item) => item.id === targetId);
        if (!tab) return state;
        const file = state.openFiles.get(tab.path);
        if (!isSvgFile(tab.path, file?.language)) return state;
        tab.svgPreview = !tab.svgPreview;
        return state;
      });
    },

    toggleCsvPreview: (tabId?: string) => {
      update((state) => {
        const targetId = tabId ?? state.activeTabId;
        const tab = state.tabs.find((item) => item.id === targetId);
        if (!tab) return state;
        const file = state.openFiles.get(tab.path);
        if (!isCsvFile(tab.path, file?.language)) return state;
        tab.csvPreview = !tab.csvPreview;
        return state;
      });
    },

    openWebviewTab: (input: { panelId: string; title: string; viewType?: string; groupId?: string }) => {
      update((state) => {
        const id = `webview-tab:${input.panelId}`;
        const label = input.title || input.viewType || 'Extension Panel';
        const existing = state.tabs.find((t) => t.id === id);
        if (existing) {
          existing.label = label;
          const group = state.groups.find((item) => item.id === existing.groupId);
          if (group) {
            group.activeTabId = id;
            state.activeGroupId = group.id;
          }
          syncActiveGroup(state);
          return state;
        }
        const targetGroupId = input.groupId ?? state.activeGroupId;
        if (!state.groups.some((item) => item.id === targetGroupId)) {
          state.groups.push({ id: targetGroupId, tabIds: [], activeTabId: null });
        }
        state.tabs.push({
          id,
          path: id,
          label,
          isDirty: false,
          isPinned: false,
          groupId: targetGroupId,
          kind: 'webview',
          webviewPanelId: input.panelId,
        });
        const group = state.groups.find((item) => item.id === targetGroupId)!;
        group.tabIds.push(id);
        group.activeTabId = id;
        state.activeGroupId = targetGroupId;
        syncActiveGroup(state);
        return state;
      });
    },

    updateWebviewTabTitle: (panelId: string, title: string) => {
      update((state) => {
        let changed = false;
        for (const tab of state.tabs) {
          if (tab.kind === 'webview' && tab.webviewPanelId === panelId && tab.label !== title) {
            tab.label = title;
            changed = true;
          }
        }
        return changed ? state : state;
      });
    },

    removeWebviewTab: (panelId: string) => {
      update((state) => {
        const id = `webview-tab:${panelId}`;
        const index = state.tabs.findIndex((t) => t.id === id);
        if (index === -1) return state;
        const tab = state.tabs[index];
        state.tabs.splice(index, 1);
        const group = state.groups.find((item) => item.id === tab.groupId);
        if (group) {
          const groupIndex = group.tabIds.indexOf(id);
          if (groupIndex !== -1) group.tabIds.splice(groupIndex, 1);
          if (group.activeTabId === id) {
            group.activeTabId = group.tabIds[Math.max(0, groupIndex - 1)] ?? null;
          }
        }
        syncActiveGroup(state);
        return state;
      });
    },

    renamePath: (oldPath: string, newPath: string) => {
      if (oldPath === newPath) return;
      update((state) => {
        const separator = oldPath.includes('\\') && !oldPath.includes('/') ? '\\' : '/';
        const matches = (path: string) =>
          path === oldPath ||
          path.startsWith(`${oldPath}${separator}`) ||
          path.startsWith(`${oldPath}/`) ||
          path.startsWith(`${oldPath}\\`);
        const remap = (path: string) => {
          if (path === oldPath) return newPath;
          if (path.startsWith(oldPath)) return `${newPath}${path.slice(oldPath.length)}`;
          return path;
        };

        let changed = false;
        const nextOpenFiles = new Map<string, OpenFile>();
        for (const [path, file] of state.openFiles.entries()) {
          if (matches(path)) {
            const target = remap(path);
            nextOpenFiles.set(target, { ...file, path: target });
            changed = true;
          } else {
            nextOpenFiles.set(path, file);
          }
        }
        if (!changed) return state;

        state.openFiles = nextOpenFiles;
        const idMap = new Map<string, string>();
        for (const tab of state.tabs) {
          if (!matches(tab.path) && !matches(tab.id)) continue;
          const target = remap(tab.path);
          idMap.set(tab.id, target);
          tab.id = target;
          tab.path = target;
          tab.label = target.split(/[\\/]/).pop() || target;
        }
        for (const group of state.groups) {
          group.tabIds = group.tabIds.map((id) => idMap.get(id) ?? id);
          if (group.activeTabId && idMap.has(group.activeTabId)) {
            group.activeTabId = idMap.get(group.activeTabId)!;
          }
        }
        if (state.activeTabId && idMap.has(state.activeTabId)) {
          state.activeTabId = idMap.get(state.activeTabId)!;
        }
        return state;
      });
    },

    markDirty: (path: string) => {
      update((state) => {
        const file = state.openFiles.get(path);
        if (file && (file.state === 'Open' || file.state === 'Saving')) {
          state.openFiles.set(path, { ...file, state: 'Dirty' });
        }

        state.tabs = deriveTabDirty(state.tabs, path, 'Dirty');

        return state;
      });
    },

    markClean: (path: string) => {
      update((state) => {
        const file = state.openFiles.get(path);
        if (file && (file.state === 'Dirty' || file.state === 'Saving')) {
          state.openFiles.set(path, { ...file, state: 'Open', savedContent: file.content });
        } else if (file && file.savedContent !== file.content) {
          state.openFiles.set(path, { ...file, savedContent: file.content });
        }

        state.tabs = deriveTabDirty(state.tabs, path, 'Open');

        return state;
      });
    },

    applyEditorChange: (path: string, content: string) => {
      update((state) => {
        const file = state.openFiles.get(path);
        if (!file || file.content === content) return state;
        const saved = file.savedContent;
        if (saved !== undefined && content === saved) {
          state.openFiles.set(path, {
            ...file,
            content,
            state: file.state === 'Dirty' || file.state === 'Saving' ? 'Open' : file.state,
          });
          state.tabs = deriveTabDirty(state.tabs, path, 'Open');
          return state;
        }
        state.openFiles.set(path, {
          ...file,
          content,
          state: file.state === 'Open' || file.state === 'Saving' ? 'Dirty' : file.state,
        });
        state.tabs = deriveTabDirty(state.tabs, path, 'Dirty');
        return state;
      });
    },

    markSaving: (path: string) => {
      update((state) => {
        const file = state.openFiles.get(path);
        if (file && file.state === 'Dirty') {
          state.openFiles.set(path, { ...file, state: 'Saving' });
        }

        state.tabs = deriveTabDirty(state.tabs, path, 'Saving');

        return state;
      });
    },

    updateContent: (path: string, content: string) => {
      update((state) => {
        const file = state.openFiles.get(path);
        if (file) {
          state.openFiles.set(path, { ...file, content });
        }
        for (const tab of state.tabs) {
          if (tab.path === path && tab.isPreview) tab.isPreview = false;
        }
        return state;
      });
    },

    setLanguage: (path: string, language: string, options?: { manual?: boolean }) => {
      const monaco = getLoadedMonaco();
      if (monaco) {
        const uri = monaco.Uri.parse(editorPathToUri(path));
        const model = monaco.editor.getModel(uri);
        if (model && model.getLanguageId() !== language) {
          monaco.editor.setModelLanguage(model, language);
        }
      }
      update((state) => {
        const file = state.openFiles.get(path);
        if (file) {
          state.openFiles.set(path, {
            ...file,
            language,
            languageAuto: options?.manual ? false : file.languageAuto,
          });
        }
        return state;
      });
    },

    setAutoSave: (enabled: boolean) => {
      update((state) => {
        state.autoSaveEnabled = enabled;
        return state;
      });
    },

    setAutoSaveDelay: (delay: number) => {
      update((state) => {
        state.autoSaveDelay = delay;
        return state;
      });
    },

    saveAll: async (saveFn: (path: string, content: string) => Promise<void>) => {
      let state: EditorState;
      const unsubscribe = subscribe((s) => {
        state = s;
      });

      const dirtyFiles = Array.from(state!.openFiles.entries()).filter(
        ([path, file]) => isDocumentDirty(file.state) && !path.startsWith('untitled:')
      );

      for (const [path, file] of dirtyFiles) {
        try {
          // Transition to Saving
          update((s) => {
            const f = s.openFiles.get(path);
            if (f && f.state === 'Dirty') s.openFiles.set(path, { ...f, state: 'Saving' });
            s.tabs = deriveTabDirty(s.tabs, path, 'Saving');
            return s;
          });

          await saveFn(path, file.content);

          // Transition to Open on success
          update((s) => {
            const f = s.openFiles.get(path);
            if (f) s.openFiles.set(path, { ...f, state: 'Open' });
            s.tabs = deriveTabDirty(s.tabs, path, 'Open');
            return s;
          });
        } catch (error) {
          // Transition back to Dirty on failure
          update((s) => {
            const f = s.openFiles.get(path);
            if (f && f.state === 'Saving') s.openFiles.set(path, { ...f, state: 'Dirty' });
            s.tabs = deriveTabDirty(s.tabs, path, 'Dirty');
            return s;
          });
          console.error(`Failed to save ${path}:`, error);
        }
      }

      unsubscribe();
    },

    navigateToLine: (line: number, column: number = 1, endColumn?: number) => {
      const monacoInstance = getMonacoInstance();
      if (!monacoInstance) return false;
      const model = monacoInstance.getModel();
      if (!model || line < 1 || line > model.getLineCount()) return false;
      const lineMaxColumn = model.getLineMaxColumn(line);
      const startColumn = Math.min(Math.max(1, column), lineMaxColumn);
      const selectionEnd = Math.min(
        Math.max(startColumn, endColumn ?? startColumn),
        lineMaxColumn
      );

      monacoInstance.revealLineInCenter(line);
      monacoInstance.setSelection({
        startLineNumber: line,
        startColumn,
        endLineNumber: line,
        endColumn: selectionEnd,
      });
      monacoInstance.focus();
      return true;
    },
  };
}

export const editorStore = createEditorStore();
