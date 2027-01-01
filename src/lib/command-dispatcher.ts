import { get } from './store';
import { getCurrentWindow, invoke, isTauriRuntime } from './tauri';
import { pushExplorerHistory, redoExplorer, undoExplorer } from './explorer-history';
import { getMonacoInstance } from './monaco-instance';
import { getLoadedMonaco } from './monaco-loader';
import { layoutStore, getLayout } from '../stores/layout';
import { saveAllTabs, saveTabFile } from './editor-save';
import { formatEditorDocument } from './formatters';
import { toggleTerminalPanel } from './panel-actions';
import { getTerminalContent, listTerminals } from './terminal-registry';
import { activeActivity, secondaryActivity, requestExplorerFocus, requestSearchMode } from './activity-store';
import { settingsStore } from './settings-store';
import { workbenchLayoutStore, type PanelAlignment, type PanelPosition } from '../stores/workbench-layout';
import { loadExtensionViewLayout } from './extension-contributions';
import { setPendingSettingsQuery, setPendingSettingsTab } from './settings-navigation';
import { resetZoom, zoomIn, zoomOut } from './zoom';
import { resetAllToolbarMenus } from './toolbar-actions';
import { editorStore } from '../stores/editor';
import { workspaceStore } from '../stores/workspace';
import { openFileForEditor } from './file-open';
import { showAlertPrompt, showConfirmPrompt, showLocalInputBox } from '../stores/windowPrompt';
import { toastStore } from './error-handler';
import {
  getExplorerClipboard,
  getExplorerClipboardMode,
  setExplorerClipboard,
  type ExplorerClipboardItem,
} from './explorer-clipboard';
import { extensionCommands, systemCommands } from './contracts/commands';
import {
  WindowEventName,
  dispatchWindowEvent,
} from './contracts/events';
import { openRecentProjectsMenu } from '../stores/recentProjectsMenu';
import { reopenLastClosedEditor } from './recent-closed-editors';

type CommandHandler = (args?: any[]) => any | Promise<any>;
type ExplorerResourceType = 'file' | 'directory';

const tabHistory: string[] = [];
let tabHistoryIndex = -1;
let lastTabId: string | null = null;

editorStore.subscribe((state) => {
  const active = state.activeTabId;
  if (!active) {
    lastTabId = null;
    return;
  }
  if (active === lastTabId) return;
  if (tabHistory[tabHistoryIndex] !== active) {
    tabHistory.splice(tabHistoryIndex + 1);
    tabHistory.push(active);
    tabHistoryIndex = tabHistory.length - 1;
  }
  lastTabId = active;
});

function navigateHistory(direction: -1 | 1) {
  const state = editorStore.getState();
  if (state.tabs.length === 0) return;
  let index = tabHistoryIndex + direction;
  while (index >= 0 && index < tabHistory.length) {
    const id = tabHistory[index];
    if (state.tabs.some((tab) => tab.id === id)) {
      tabHistoryIndex = index;
      lastTabId = id;
      editorStore.switchTab(id);
      return;
    }
    index += direction;
  }
}

function activeEditorState() {
  return get(editorStore);
}

function activeWorkspaceState() {
  return get(workspaceStore);
}

function selectedExplorerTarget(): {
  path?: string;
  resourceType?: ExplorerResourceType;
} {
  const state = activeWorkspaceState();
  const path = state.selectedFile ?? undefined;
  if (!path) return {};
  const node = workspaceStore.findNode(state.fileTree, path);
  const resourceType: ExplorerResourceType | undefined =
    node?.node_type ?? (state.rootPath === path ? 'directory' : undefined);
  return { path, resourceType };
}

async function saveActiveFile() {
  await saveTabFile();
}

let untitledCounter = 0;

function createUntitledFile() {
  untitledCounter += 1;
  const path = `untitled://Untitled-${untitledCounter}`;
  editorStore.openFile(path, '', 'plaintext', undefined, { languageAuto: true });
}

async function saveAllFiles() {
  await saveAllTabs();
}

async function closeTabWithConfirmation(tabId: string): Promise<void> {
  const tab = editorStore.getState().tabs.find((item) => item.id === tabId);
  if (!tab) return;
  if (tab.isDirty) {
    const action = await showConfirmPrompt(
      `Do you want to save the changes you made to ${tab.label}?\n\nYour changes will be lost if you don't save them.`,
      { level: 'warning', confirmLabel: 'Save', cancelLabel: "Don't Save" }
    );
    if (action === undefined) return;
    if (action === true) {
      try {
        const saved = await saveTabFile(tab.id);
        if (!saved) return;
      } catch (error) {
        await showAlertPrompt(`Failed to save file: ${error}`, { level: 'error' });
        return;
      }
    }
  }
  editorStore.closeTab(tabId, true);
}

async function closeActiveFile() {
  const state = activeEditorState();
  if (state.activeTabId) {
    await closeTabWithConfirmation(state.activeTabId);
  }
}

async function closeAllFiles() {
  const tabs = [...editorStore.getState().tabs];
  for (const tab of tabs) {
    await closeTabWithConfirmation(tab.id);
  }
}

function runEditorAction(actionId: string) {
  const editor = getMonacoInstance();
  if (!editor) return;
  editor.focus();
  const action = editor.getAction(actionId);
  if (action) {
    return action.run();
  }
}

function runEditorCommand(commandId: string, args?: unknown) {
  const editor = getMonacoInstance();
  if (!editor) return;
  editor.focus();
  editor.trigger('keyboard', commandId, args);
}

function focusEditorGroup(delta: number) {
  const state = get(editorStore);
  const groupIds = state.groups.map((group) => group.id);
  const index = groupIds.indexOf(state.activeGroupId);
  const target = groupIds[index + delta];
  if (target) {
    editorStore.setActiveGroup(target);
  }
}

function moveActiveTabToGroup(delta: number) {
  const state = get(editorStore);
  const groupIds = state.groups.map((group) => group.id);
  const index = groupIds.indexOf(state.activeGroupId);
  const target = groupIds[index + delta];
  const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
  if (target && activeGroup?.activeTabId) {
    editorStore.moveTab(activeGroup.activeTabId, target);
  }
}

interface EditorPaneColumn {
  columnId: string;
  paneIds: string[];
}

function editorPaneColumns(): EditorPaneColumn[] {
  return getLayout().columns.map((column) => ({
    columnId: column.id,
    paneIds: column.panes.filter((pane) => pane.type === 'editor').map((pane) => pane.id),
  }));
}

function findActiveEditorColumn(columns: EditorPaneColumn[]): {
  columnIndex: number;
  paneIndex: number;
} | null {
  const activeGroupId = get(editorStore).activeGroupId;
  const columnIndex = columns.findIndex((column) => column.paneIds.includes(activeGroupId));
  if (columnIndex === -1) return null;
  return { columnIndex, paneIndex: columns[columnIndex].paneIds.indexOf(activeGroupId) };
}

function focusEditorGroupHorizontal(delta: number) {
  const columns = editorPaneColumns();
  const active = findActiveEditorColumn(columns);
  if (!active) {
    focusEditorGroup(delta);
    return;
  }
  const target = columns[active.columnIndex + delta];
  if (!target || target.paneIds.length === 0) return;
  const paneId = target.paneIds[Math.min(active.paneIndex, target.paneIds.length - 1)];
  editorStore.setActiveGroup(paneId);
}

function focusEditorGroupVertical(delta: number) {
  const columns = editorPaneColumns();
  const active = findActiveEditorColumn(columns);
  if (!active) return;
  const target = columns[active.columnIndex].paneIds[active.paneIndex + delta];
  if (target) editorStore.setActiveGroup(target);
}

function moveActiveTabToGroupHorizontal(delta: number) {
  const state = get(editorStore);
  const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
  if (!activeGroup?.activeTabId) return;
  const columns = editorPaneColumns();
  const active = findActiveEditorColumn(columns);
  if (!active) {
    moveActiveTabToGroup(delta);
    return;
  }
  const target = columns[active.columnIndex + delta];
  if (!target || target.paneIds.length === 0) return;
  const paneId = target.paneIds[Math.min(active.paneIndex, target.paneIds.length - 1)];
  editorStore.moveTab(activeGroup.activeTabId, paneId);
}

function moveActiveTabToGroupVertical(delta: number) {
  const state = get(editorStore);
  const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
  if (!activeGroup?.activeTabId) return;
  const columns = editorPaneColumns();
  const active = findActiveEditorColumn(columns);
  if (!active) return;
  const target = columns[active.columnIndex].paneIds[active.paneIndex + delta];
  if (target) {
    editorStore.moveTab(activeGroup.activeTabId, target);
    return;
  }
  // No adjacent group in that direction: VS Code creates one by splitting.
  if (delta < 0) {
    layoutStore.splitActiveEditorUp();
  } else {
    layoutStore.splitActiveEditorDown();
  }
}

export async function writeClipboardText(text: string): Promise<void> {
  try {
    await invoke('write_clipboard_text', { text });
    return;
  } catch {
  }
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(text);
      return;
    }
  } catch {
  }
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.style.position = 'fixed';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  textarea.focus();
  textarea.select();
  try {
    document.execCommand('copy');
  } finally {
    textarea.remove();
  }
}

export async function readClipboardText(): Promise<string> {
  try {
    const text = await invoke<string>('read_clipboard_text');
    if (typeof text === 'string' && text.length > 0) return text;
  } catch {
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    return navigator.clipboard.readText();
  }
  return '';
}

async function copyOrCutEditorSelection(cut: boolean): Promise<void> {
  const editor = getMonacoInstance();
  const monaco = getLoadedMonaco();
  if (!editor || !monaco) return;
  const model = editor.getModel();
  if (!model) return;
  editor.focus();
  const selections = editor.getSelections() ?? [];
  if (selections.length === 0) return;
  const lineCount = model.getLineCount();
  const lineRange = (lineNumber: number) => {
    if (lineNumber < lineCount) {
      return new monaco.Range(lineNumber, 1, lineNumber + 1, 1);
    }
    if (lineNumber > 1) {
      return new monaco.Range(
        lineNumber - 1,
        model.getLineMaxColumn(lineNumber - 1),
        lineNumber,
        model.getLineMaxColumn(lineNumber)
      );
    }
    return new monaco.Range(lineNumber, 1, lineNumber, model.getLineMaxColumn(lineNumber));
  };
  const parts: string[] = [];
  const deleteRanges: any[] = [];
  for (const selection of selections) {
    if (selection.isEmpty()) {
      const lineNumber = selection.positionLineNumber;
      const content = model.getLineContent(lineNumber);
      parts.push(lineNumber < lineCount ? `${content}\n` : content);
      if (cut) deleteRanges.push(lineRange(lineNumber));
    } else {
      parts.push(model.getValueInRange(selection));
      if (cut) deleteRanges.push(selection);
    }
  }
  try {
    await writeClipboardText(parts.join('\n'));
  } catch (error) {
    console.error('Failed to copy selection:', error);
    return;
  }
  if (cut && deleteRanges.length > 0) {
    editor.executeEdits('cut', deleteRanges.map((range) => ({ range, text: '' })));
    editor.pushUndoStop();
  }
  editor.focus();
}

async function pasteIntoEditor(): Promise<void> {
  const editor = getMonacoInstance();
  if (!editor) return;
  editor.focus();
  let text = '';
  try {
    text = await readClipboardText();
  } catch (error) {
    console.error('Failed to read clipboard:', error);
    toastStore.show({ type: 'error', message: 'Failed to read clipboard', duration: 3000 });
    return;
  }
  if (!text) return;
  const model = editor.getModel();
  if (!model) return;
  const selections = editor.getSelections() ?? [];
  if (selections.length === 0) return;
  editor.executeEdits(
    'paste',
    selections.map((selection) => ({ range: selection, text }))
  );
  editor.pushUndoStop();
  editor.focus();
}

function selectAllInEditor(): void {
  const editor = getMonacoInstance();
  if (!editor) return;
  const model = editor.getModel();
  if (!model) return;
  editor.focus();
  editor.setSelection(model.getFullModelRange());
}

function focusActivity(activity: 'explorer' | 'search' | 'scm') {
  activeActivity.set(activity);

  if (activity === 'explorer') {
    requestExplorerFocus();
    dispatchWindowEvent(WindowEventName.focusExplorer);
    return;
  }

  if (activity === 'search') {
    dispatchWindowEvent(WindowEventName.focusSearch);
    return;
  }

  dispatchWindowEvent(WindowEventName.focusGit);
}

interface ExplorerResourceItem extends ExplorerClipboardItem {}

function getResourceTarget(args: any[] = []): {
  path?: string;
  resourceType?: ExplorerResourceType;
  items: ExplorerResourceItem[];
} {
  const [path, details] = args;
  const detailRecord =
    details && typeof details === 'object' ? (details as Record<string, unknown>) : null;
  const resourceType =
    detailRecord && typeof detailRecord.resourceType === 'string'
      ? (detailRecord.resourceType as ExplorerResourceType)
      : undefined;
  const rawItems = detailRecord?.selectedItems;
  const items: ExplorerResourceItem[] = [];
  if (Array.isArray(rawItems)) {
    for (const entry of rawItems) {
      if (!entry || typeof entry !== 'object') continue;
      const record = entry as Record<string, unknown>;
      const entryPath = record.path ?? record.resourcePath;
      if (typeof entryPath !== 'string' || !entryPath) continue;
      const entryType =
        record.resourceType === 'directory' || record.type === 'directory'
          ? 'directory'
          : 'file';
      items.push({ path: entryPath, resourceType: entryType });
    }
  }
  if (items.length === 0 && typeof path === 'string' && path) {
    const node = workspaceStore.findNode(activeWorkspaceState().fileTree, path);
    const inferred = resourceType ?? node?.node_type ?? 'file';
    items.push({ path, resourceType: inferred });
  }

  return {
    path: typeof path === 'string' ? path : undefined,
    resourceType,
    items,
  };
}

function resourceItemsFromArgs(args: any[] = []): ExplorerResourceItem[] {
  const { path, resourceType, items } = getResourceTarget(args);
  if (items.length > 0) return items;
  if (path) {
    return [{ path, resourceType: resourceType ?? 'file' }];
  }
  return [];
}

function resolveDirectoryTarget(path: string, resourceType?: ExplorerResourceType) {
  if (resourceType === 'directory') {
    return path;
  }

  const lastSlash = path.lastIndexOf('/');
  return lastSlash >= 0 ? path.slice(0, lastSlash) : path;
}

function joinPath(parent: string, name: string) {
  return parent.endsWith('/') ? `${parent}${name}` : `${parent}/${name}`;
}

function basename(path: string) {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash >= 0 ? path.slice(lastSlash + 1) : path;
}

function parentDirectory(path: string) {
  const lastSlash = path.lastIndexOf('/');
  return lastSlash >= 0 ? path.slice(0, lastSlash) : path;
}

function refreshWorkspace() {
  dispatchWindowEvent(WindowEventName.refreshWorkspace);
}

type ExplorerHistoryStep = {
  undo: () => Promise<void>;
  redo: () => Promise<void>;
};

function closeTabsUnderPath(path: string) {
  const tabs = get(editorStore).tabs;
  for (const tab of tabs) {
    if (
      tab.path === path ||
      tab.path.startsWith(`${path}/`) ||
      tab.path.startsWith(`${path}\\`)
    ) {
      editorStore.closeTab(tab.id, true);
    }
  }
}

function pushGroupedExplorerHistory(label: string, steps: ExplorerHistoryStep[]) {
  if (steps.length === 0) return;
  pushExplorerHistory({
    label,
    undo: async () => {
      for (let index = steps.length - 1; index >= 0; index -= 1) {
        await steps[index].undo();
      }
    },
    redo: async () => {
      for (const step of steps) {
        await step.redo();
      }
    },
  });
}

async function copyWithHistory(
  sourcePath: string,
  destinationDirectory: string,
  resourceType: ExplorerResourceType,
  steps: ExplorerHistoryStep[]
): Promise<string> {
  let destination = await systemCommands.copyPath(sourcePath, destinationDirectory);
  steps.push({
    undo: async () => {
      closeTabsUnderPath(destination);
      if (resourceType === 'directory') {
        await systemCommands.deleteFolder(destination);
      } else {
        await systemCommands.deleteFile(destination);
      }
    },
    redo: async () => {
      destination = await systemCommands.copyPath(sourcePath, destinationDirectory);
    },
  });
  return destination;
}

async function moveWithHistory(
  sourcePath: string,
  destinationDirectory: string,
  overwrite: boolean,
  steps: ExplorerHistoryStep[]
): Promise<string> {
  let currentPath = await systemCommands.movePath(sourcePath, destinationDirectory, overwrite);
  const originalParent = parentDirectory(sourcePath);
  editorStore.renamePath(sourcePath, currentPath);
  steps.push({
    undo: async () => {
      const restored = await systemCommands.movePath(currentPath, originalParent, false);
      editorStore.renamePath(currentPath, restored);
      currentPath = restored;
    },
    redo: async () => {
      const moved = await systemCommands.movePath(currentPath, destinationDirectory, false);
      editorStore.renamePath(currentPath, moved);
      currentPath = moved;
    },
  });
  return currentPath;
}

async function openWorkspaceFile(path: string) {
  try {
    workspaceStore.selectFile(path);
    await openFileForEditor(path);
  } catch (error) {
    console.error('Failed to open created file:', error);
  }
}

async function createExplorerFile(args: any[] = []) {
  const target = getResourceTarget(args);
  const targetItem = target.items[0];
  const fallback = target.path || targetItem ? null : selectedExplorerTarget();
  const rootPath = activeWorkspaceState().rootPath;
  const basePath = target.path || targetItem?.path || fallback?.path || rootPath;
  if (!basePath) {
    return;
  }
  const baseType =
    target.resourceType ??
    targetItem?.resourceType ??
    fallback?.resourceType ??
    (rootPath && basePath === rootPath ? 'directory' : undefined);

  const fileName = await showLocalInputBox('Enter file name:', { placeholder: 'filename.ts' });
  if (!fileName?.trim()) {
    return;
  }

  const directory = resolveDirectoryTarget(basePath, baseType);
  const newPath = joinPath(directory, fileName.trim());
  await systemCommands.createFile(newPath);
  pushExplorerHistory({
    label: `New File ${basename(newPath)}`,
    undo: async () => {
      closeTabsUnderPath(newPath);
      await systemCommands.deleteFile(newPath);
    },
    redo: async () => {
      await systemCommands.createFile(newPath);
    },
  });
  refreshWorkspace();
  await openWorkspaceFile(newPath);
}

async function createExplorerFolder(args: any[] = []) {
  const target = getResourceTarget(args);
  const targetItem = target.items[0];
  const fallback = target.path || targetItem ? null : selectedExplorerTarget();
  const rootPath = activeWorkspaceState().rootPath;
  const basePath = target.path || targetItem?.path || fallback?.path || rootPath;
  if (!basePath) {
    return;
  }
  const baseType =
    target.resourceType ??
    targetItem?.resourceType ??
    fallback?.resourceType ??
    (rootPath && basePath === rootPath ? 'directory' : undefined);

  const folderName = await showLocalInputBox('Enter folder name:', { placeholder: 'folder-name' });
  if (!folderName?.trim()) {
    return;
  }

  const directory = resolveDirectoryTarget(basePath, baseType);
  const newPath = joinPath(directory, folderName.trim());
  await systemCommands.createFolder(newPath);
  pushExplorerHistory({
    label: `New Folder ${basename(newPath)}`,
    undo: async () => {
      await systemCommands.deleteFolder(newPath);
    },
    redo: async () => {
      await systemCommands.createFolder(newPath);
    },
  });
  refreshWorkspace();
}

async function renameExplorerPath(args: any[] = []) {
  let { path, resourceType } = getResourceTarget(args);
  const items = resourceItemsFromArgs(args);
  if (items.length > 1 && path && !args?.[1]?.selectedItems) {
    path = items[0].path;
    resourceType = items[0].resourceType;
  }
  if (!path) {
    const selection = selectedExplorerTarget();
    if (selection.path) {
      path = selection.path;
      resourceType = selection.resourceType;
    }
  }
  if (!path) {
    const entered = await showLocalInputBox('Enter file path to rename:', {
      placeholder: 'path/to/file',
    });
    if (!entered?.trim()) return;
    path = entered.trim();
  }

  const currentName = basename(path);
  const nextName = await showLocalInputBox('Enter new name:', { value: currentName });
  if (!nextName?.trim() || nextName.trim() === currentName) {
    return;
  }

  const oldPath = path;
  const parent = parentDirectory(oldPath);
  const newPath = parent ? joinPath(parent, nextName.trim()) : nextName.trim();

  await systemCommands.renamePath(oldPath, newPath);
  editorStore.renamePath(oldPath, newPath);
  if (
    editorStore.getState().tabs.some((tab) => tab.path === newPath)
  ) {
    workspaceStore.selectFile(newPath);
  }
  pushExplorerHistory({
    label: `Rename ${basename(oldPath)}`,
    undo: async () => {
      await systemCommands.renamePath(newPath, oldPath);
      editorStore.renamePath(newPath, oldPath);
    },
    redo: async () => {
      await systemCommands.renamePath(oldPath, newPath);
      editorStore.renamePath(oldPath, newPath);
    },
  });
  refreshWorkspace();
}

async function deleteExplorerPath(args: any[] = []) {
  let items = resourceItemsFromArgs(args);
  if (items.length === 0) {
    const entered = await showLocalInputBox('Enter path to delete:', {
      placeholder: 'path/to/file',
    });
    if (!entered?.trim()) return;
    items = [{ path: entered.trim(), resourceType: 'file' }];
  }

  const message =
    items.length === 1
      ? items[0].resourceType === 'directory'
        ? `Delete folder "${basename(items[0].path)}" and all its contents?`
        : `Delete file "${basename(items[0].path)}"?`
      : `Delete ${items.length} selected items?`;

  if (
    !(await showConfirmPrompt(message, {
      level: 'warning',
      confirmLabel: 'Delete',
      cancelLabel: 'Cancel',
    }))
  ) {
    return;
  }

  const steps: ExplorerHistoryStep[] = [];
  for (const item of items) {
    const originalPath = item.path;
    if (isTauriRuntime()) {
      let backupPath = await systemCommands.trashPath(originalPath);
      steps.push({
        undo: async () => {
          await systemCommands.restoreTrash(backupPath, originalPath);
        },
        redo: async () => {
          backupPath = await systemCommands.trashPath(originalPath);
          closeTabsUnderPath(originalPath);
        },
      });
    } else if (item.resourceType === 'directory') {
      await systemCommands.deleteFolder(originalPath);
    } else {
      await systemCommands.deleteFile(originalPath);
    }
    closeTabsUnderPath(originalPath);
  }
  pushGroupedExplorerHistory(
    items.length > 1 ? `Delete ${items.length} items` : `Delete ${basename(items[0].path)}`,
    steps
  );
  refreshWorkspace();
}

async function copyFilePath(args: any[] = []) {
  const items = resourceItemsFromArgs(args);
  let path = items[0]?.path ?? getResourceTarget(args).path;
  if (!path) {
    const entered = await showLocalInputBox('Enter file path to copy:', {
      placeholder: 'path/to/file',
    });
    if (!entered?.trim()) return;
    path = entered.trim();
  }

  await writeClipboardText(path);
}

async function copyRelativeFilePath(args: any[] = []) {
  const items = resourceItemsFromArgs(args);
  let path = items[0]?.path ?? getResourceTarget(args).path;
  if (!path) {
    const entered = await showLocalInputBox('Enter file path to copy:', {
      placeholder: 'path/to/file',
    });
    if (!entered?.trim()) return;
    path = entered.trim();
  }

  const workspace = activeWorkspaceState();
  const rootPath = workspace.rootPath;
  const relativePath =
    rootPath && path.startsWith(`${rootPath}/`) ? path.slice(rootPath.length + 1) : basename(path);

  await writeClipboardText(relativePath);
}

async function revealInFileManager(args: any[] = []) {
  const { path: resourcePath } = getResourceTarget(args);
  let path = resourcePath;
  if (!path) {
    const state = activeEditorState();
    const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
    const tab = state.tabs.find((item) => item.id === activeGroup?.activeTabId);
    if (tab && !tab.path.startsWith('untitled:')) {
      path = tab.path;
    }
  }
  if (!path) {
    const workspace = activeWorkspaceState();
    path = workspace.selectedFile ?? workspace.rootPath ?? undefined;
  }
  if (!path) {
    await showAlertPrompt('No file or folder is available to reveal in the file manager.', {
      level: 'warning',
    });
    return;
  }
  await systemCommands.revealInFileManager(path);
}

async function copyExplorerItems(args: any[] = []) {
  const items = resourceItemsFromArgs(args);
  if (items.length === 0) return;
  setExplorerClipboard(items, 'copy');
  toastStore.show({
    type: 'info',
    message: `Copied ${items.length} item${items.length > 1 ? 's' : ''}`,
    duration: 1500,
  });
}

async function cutExplorerItems(args: any[] = []) {
  const items = resourceItemsFromArgs(args);
  if (items.length === 0) return;
  setExplorerClipboard(items, 'cut');
  toastStore.show({
    type: 'info',
    message: `Cut ${items.length} item${items.length > 1 ? 's' : ''}`,
    duration: 1500,
  });
}

function resolvePasteDirectory(args: any[] = []): string | undefined {
  const resolved = getResourceTarget(args);
  const item = resolved.items[0];
  const selection = resolved.path || item?.path;
  if (selection) {
    if (resolved.resourceType === 'directory') return selection;
    if (resolved.resourceType === 'file') return parentDirectory(selection);
    if (item?.resourceType === 'directory') return selection;
    return parentDirectory(selection);
  }
  const workspace = activeWorkspaceState();
  const selected = workspace.selectedFile;
  if (selected) return parentDirectory(selected);
  return workspace.rootPath ?? undefined;
}

async function pasteExplorerItems(args: any[] = []) {
  const items = getExplorerClipboard();
  if (items.length === 0) return;
  const targetDir = resolvePasteDirectory(args);
  if (!targetDir) return;
  if (getExplorerClipboardMode() === 'cut') {
    const { completed } = await performExplorerTransfer(items, targetDir, false);
    if (completed > 0) {
      setExplorerClipboard([], 'copy');
      toastStore.show({
        type: 'success',
        message: `Moved ${completed} item${completed > 1 ? 's' : ''}`,
        duration: 1500,
      });
      refreshWorkspace();
    }
    return;
  }
  let copied = 0;
  const steps: ExplorerHistoryStep[] = [];
  for (const item of items) {
    try {
      await copyWithHistory(item.path, targetDir, item.resourceType, steps);
      copied += 1;
    } catch (error) {
      toastStore.show({
        type: 'error',
        message: `Failed to paste ${basename(item.path)}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        duration: 4000,
      });
    }
  }
  if (copied > 0) {
    pushGroupedExplorerHistory(
      copied > 1 ? `Paste ${copied} items` : `Paste ${basename(items[0].path)}`,
      steps
    );
    toastStore.show({
      type: 'success',
      message: `Pasted ${copied} item${copied > 1 ? 's' : ''}`,
      duration: 1500,
    });
    refreshWorkspace();
  }
}

function isSameOrNestedPath(path: string, ancestor: string): boolean {
  return (
    path === ancestor ||
    path.startsWith(`${ancestor}/`) ||
    path.startsWith(`${ancestor}\\`)
  );
}

function normalizeTransferItems(
  items: ExplorerClipboardItem[],
  targetDirectory: string,
  copy: boolean
): ExplorerClipboardItem[] {
  const seen = new Set<string>();
  const unique = items.filter((item) => {
    if (!item?.path || seen.has(item.path)) return false;
    seen.add(item.path);
    return true;
  });
  const typed = unique.map((item) => ({
    path: item.path,
    resourceType:
      item.resourceType === 'directory' || item.resourceType === 'file'
        ? item.resourceType
        : ('file' as const),
  }));
  return typed.filter((item) => {
    if (item.resourceType === 'directory' && isSameOrNestedPath(targetDirectory, item.path)) {
      return false;
    }
    if (!copy && parentDirectory(item.path) === targetDirectory) {
      return false;
    }
    return !typed.some(
      (other) =>
        other !== item &&
        other.resourceType === 'directory' &&
        other.path !== item.path &&
        isSameOrNestedPath(item.path, other.path)
    );
  });
}

async function performExplorerTransfer(
  rawItems: ExplorerClipboardItem[],
  targetDirectory: string,
  copy: boolean
): Promise<{ completed: number }> {
  const items = normalizeTransferItems(rawItems, targetDirectory, copy);
  if (items.length === 0) return { completed: 0 };

  let existingNames = new Set<string>();
  if (!copy) {
    try {
      const entries = await invoke<Array<{ name: string }>>('read_directory', {
        path: targetDirectory,
      });
      existingNames = new Set(entries.map((entry) => entry.name));
    } catch {
    }
  }
  const conflicts = copy
    ? []
    : items.filter((item) => existingNames.has(basename(item.path)));
  let overwrite = false;
  if (conflicts.length > 0) {
    const targetName = basename(targetDirectory) || targetDirectory;
    const message =
      conflicts.length === 1
        ? `"${basename(conflicts[0].path)}" already exists in "${targetName}". Replace it?`
        : `${conflicts.length} items already exist in "${targetName}". Replace them?`;
    overwrite = await showConfirmPrompt(message, {
      level: 'warning',
      confirmLabel: 'Replace',
      cancelLabel: 'Cancel',
    });
  }

  const conflictPaths = new Set(conflicts.map((item) => item.path));
  let completed = 0;
  const steps: ExplorerHistoryStep[] = [];
  for (const item of items) {
    if (!copy && conflictPaths.has(item.path) && !overwrite) continue;
    try {
      if (copy) {
        await copyWithHistory(item.path, targetDirectory, item.resourceType, steps);
      } else {
        await moveWithHistory(
          item.path,
          targetDirectory,
          overwrite && conflictPaths.has(item.path),
          steps
        );
      }
      completed += 1;
    } catch (error) {
      toastStore.show({
        type: 'error',
        message: `Failed to ${copy ? 'copy' : 'move'} ${basename(item.path)}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        duration: 4000,
      });
    }
  }

  if (completed > 0) {
    pushGroupedExplorerHistory(
      `${copy ? 'Copy' : 'Move'} ${completed} item${completed > 1 ? 's' : ''}`,
      steps
    );
  }
  return { completed };
}

async function transferExplorerItems(args: any[] = []) {
  const rawItems: ExplorerClipboardItem[] = Array.isArray(args[0])
    ? args[0]
    : resourceItemsFromArgs(args);
  const targetDirectory =
    typeof args[1] === 'string' && args[1] ? args[1] : resolvePasteDirectory(args);
  const copy = Boolean(args[2]);
  if (!targetDirectory || rawItems.length === 0) return;

  const { completed } = await performExplorerTransfer(rawItems, targetDirectory, copy);
  if (completed > 0) {
    toastStore.show({
      type: 'success',
      message: `${copy ? 'Copied' : 'Moved'} ${completed} item${completed > 1 ? 's' : ''}`,
      duration: 1500,
    });
    refreshWorkspace();
  }
}

async function duplicateExplorerItems(args: any[] = []) {
  const items = resourceItemsFromArgs(args);
  if (items.length === 0) return;
  const steps: ExplorerHistoryStep[] = [];
  for (const item of items) {
    await copyWithHistory(item.path, parentDirectory(item.path), item.resourceType, steps);
  }
  pushGroupedExplorerHistory(
    items.length > 1 ? `Duplicate ${items.length} items` : `Duplicate ${basename(items[0].path)}`,
    steps
  );
  toastStore.show({
    type: 'success',
    message: `Duplicated ${items.length} item${items.length > 1 ? 's' : ''}`,
    duration: 1500,
  });
  refreshWorkspace();
}

async function focusContributedView(viewId: string): Promise<boolean> {
  try {
    const layout = await loadExtensionViewLayout();
    const container = layout.containers.find((item) =>
      item.views.some((view) => view.id === viewId)
    );
    if (!container) {
      return false;
    }
    activeActivity.set(container.key);
    dispatchWindowEvent(WindowEventName.showSidebar);
    return true;
  } catch (error) {
    console.error(`[CommandDispatcher] Failed to resolve view container for ${viewId}:`, error);
    return false;
  }
}

function toggleSideBarLocation() {
  settingsStore.update((current) => ({
    ...current,
    workbench: {
      ...current.workbench,
      sideBarLocation: current.workbench.sideBarLocation === 'left' ? 'right' : 'left',
    },
  }));
}

function setPanelPosition(position: PanelPosition) {
  workbenchLayoutStore.setPanelVisible(true);
  workbenchLayoutStore.setPanelPosition(position);
}

function setPanelAlignment(alignment: PanelAlignment) {
  workbenchLayoutStore.setPanelVisible(true);
  workbenchLayoutStore.setPanelAlignment(alignment);
}

function toggleFullScreenWindow() {
  const win = (typeof window !== 'undefined' ? getCurrentWindow() : null) as unknown as {
    setFullscreen?: (value: boolean) => Promise<void>;
    isFullscreen?: () => Promise<boolean>;
  } | null;
  if (win?.setFullscreen && win?.isFullscreen) {
    void win
      .isFullscreen()
      .then((value) => win.setFullscreen!(!value))
      .catch(() => {});
    return;
  }
  if (document.fullscreenElement) {
    void document.exitFullscreen?.().catch(() => {});
  } else {
    void document.documentElement.requestFullscreen?.().catch(() => {});
  }
}

function toggleSettingExtraFlag(key: string, defaultValue: boolean) {
  settingsStore.update((current) => {
    const currentValue = current.extra[key];
    const value = typeof currentValue === 'boolean' ? currentValue : defaultValue;
    return {
      ...current,
      extra: { ...current.extra, [key]: !value },
    };
  });
}

function toggleMinimapSetting() {
  settingsStore.update((current) => ({
    ...current,
    editor: { ...current.editor, minimap: !current.editor.minimap },
  }));
}

function toggleStickyScrollSetting() {
  toggleSettingExtraFlag('editor.stickyScroll.enabled', false);
}

function toggleBreadcrumbsSetting() {
  toggleSettingExtraFlag('breadcrumbs.enabled', true);
}

function moveCurrentView() {
  const locations = workbenchLayoutStore.getState().viewLocations;
  const candidates = ['search', 'scm', 'debug', 'panel:problems', 'panel:output', 'panel:debug', 'panel:git-history'];
  const active =
    secondaryActivity.getState() ??
    (candidates.includes(activeActivity.getState()) ? activeActivity.getState() : null);
  if (!active) return;
  const current = locations[active];
  const next = current === 'secondary' ? (active.startsWith('panel:') ? 'panel' : 'primary') : 'secondary';
  workbenchLayoutStore.setViewLocation(active, next as 'primary' | 'secondary' | 'panel');
  if (next === 'secondary') {
    secondaryActivity.set(active);
    workbenchLayoutStore.setSecondarySidebarVisible(true);
  }
}

const builtinCommandHandlers: Record<string, CommandHandler> = {
  'explorer.newFile': (args) => createExplorerFile(args),
  'explorer.newFolder': (args) => createExplorerFolder(args),
  'file.save': () => saveActiveFile(),
  'workbench.action.files.newUntitledFile': () => createUntitledFile(),
  'workbench.action.newWindow': () => invoke('create_new_window'),
  'workbench.action.splitEditorRight': () => layoutStore.splitActiveEditor(),
  'workbench.action.splitEditorDown': () => layoutStore.splitActiveEditorDown(),
  'workbench.action.toggleSidebarPosition': () => toggleSideBarLocation(),
  'workbench.action.toggleSecondarySideBarVisibility': () =>
    dispatchWindowEvent(WindowEventName.toggleSecondarySideBar),
  'workbench.action.positionPanelLeft': () => setPanelPosition('left'),
  'workbench.action.positionPanelRight': () => setPanelPosition('right'),
  'workbench.action.positionPanelTop': () => setPanelPosition('top'),
  'workbench.action.positionPanelBottom': () => setPanelPosition('bottom'),
  'workbench.action.alignPanelCenter': () => setPanelAlignment('center'),
  'workbench.action.alignPanelJustify': () => setPanelAlignment('justify'),
  'workbench.action.alignPanelLeft': () => setPanelAlignment('left'),
  'workbench.action.alignPanelRight': () => setPanelAlignment('right'),
  'workbench.action.toggleMaximizedPanel': () =>
    dispatchWindowEvent(WindowEventName.togglePanelMaximized),
  'workbench.action.toggleZenMode': () => dispatchWindowEvent(WindowEventName.toggleZenMode),
  'workbench.action.toggleCenteredLayout': () =>
    dispatchWindowEvent(WindowEventName.toggleCenteredLayout),
  'workbench.action.toggleFullScreen': () => toggleFullScreenWindow(),
  'workbench.action.resetViewLocations': () => {
    dispatchWindowEvent(WindowEventName.resetViewLocations);
    secondaryActivity.set(null);
  },
  'workbench.action.moveView': () => moveCurrentView(),
  'view.moveView': () => moveCurrentView(),
  'view.moveFocusedView': () => moveCurrentView(),
  'workbench.action.moveFocusedView': () => moveCurrentView(),
  'workbench.action.resetEditorGroupSizes': () => layoutStore.resetGroupSizes(),
  'workbench.action.toggleMaximizeEditorGroup': () => layoutStore.toggleMaximizeEditorGroup(),
  'workbench.action.editorLayoutSingle': () => layoutStore.applyEditorLayout('single'),
  'workbench.action.editorLayoutTwoColumns': () => layoutStore.applyEditorLayout('twoColumns'),
  'workbench.action.editorLayoutThreeColumns': () => layoutStore.applyEditorLayout('threeColumns'),
  'workbench.action.editorLayoutTwoRows': () => layoutStore.applyEditorLayout('twoRows'),
  'workbench.action.editorLayoutThreeRows': () => layoutStore.applyEditorLayout('threeRows'),
  'workbench.action.editorLayoutGrid2x2': () => layoutStore.applyEditorLayout('grid2x2'),
  'workbench.action.pinEditor': () => editorStore.setTabPinned(editorStore.getState().activeTabId ?? '', true),
  'workbench.action.unpinEditor': () => editorStore.setTabPinned(editorStore.getState().activeTabId ?? '', false),
  'workbench.action.togglePinnedEditor': () => editorStore.togglePinTab(),
  'workbench.action.lockEditorGroup': () => editorStore.setGroupLocked(editorStore.getState().activeGroupId, true),
  'workbench.action.unlockEditorGroup': () => editorStore.setGroupLocked(editorStore.getState().activeGroupId, false),
  'workbench.action.toggleEditorGroupLock': () => editorStore.toggleGroupLock(),
  'editor.action.toggleMinimap': () => toggleMinimapSetting(),
  'workbench.action.toggleBreadcrumbs': () => toggleBreadcrumbsSetting(),
  'editor.toggleStickyScroll': () => toggleStickyScrollSetting(),
  'workbench.action.resetAllMenus': () => resetAllToolbarMenus(),
  'mrcode.layout.single': () => layoutStore.applyPreset('single'),
  'mrcode.layout.two': () => layoutStore.applyPreset('two'),
  'mrcode.layout.three': () => layoutStore.applyPreset('three'),
  'mrcode.layout.reset': () => layoutStore.applyPreset('reset'),
  'file.saveAll': () => saveAllFiles(),
  'file.rename': (args) => renameExplorerPath(args),
  'file.delete': (args) => deleteExplorerPath(args),
  'explorer.copy': (args) => copyExplorerItems(args),
  'explorer.cut': (args) => cutExplorerItems(args),
  'explorer.paste': (args) => pasteExplorerItems(args),
  'explorer.duplicate': (args) => duplicateExplorerItems(args),
  'explorer.transfer': (args) => transferExplorerItems(args),
  'explorer.undo': async () => {
    await undoExplorer();
  },
  'explorer.redo': async () => {
    await redoExplorer();
  },
  'explorer.refresh': () => refreshWorkspace(),
  'explorer.collapseAll': () => dispatchWindowEvent(WindowEventName.collapseAllExplorer),
  'file.close': () => closeActiveFile(),
  'file.closeAll': () => closeAllFiles(),
  copyFilePath: (args) => copyFilePath(args),
  copyRelativeFilePath: (args) => copyRelativeFilePath(args),
  revealFileInOS: (args) => revealInFileManager(args),
  'view.toggleSidebar': () => dispatchWindowEvent(WindowEventName.toggleSidebar),
  'workbench.action.toggleSidebarVisibility': () =>
    dispatchWindowEvent(WindowEventName.toggleSidebar),
  'workbench.action.openRecent': () => {
    activeActivity.set('explorer');
    dispatchWindowEvent(WindowEventName.showSidebar);
    openRecentProjectsMenu();
    dispatchWindowEvent(WindowEventName.openRecent);
  },
  'workbench.action.reopenClosedEditor': () => {
    void reopenLastClosedEditor();
  },
  'view.togglePanel': () => dispatchWindowEvent(WindowEventName.togglePanel),
  cursorMove: (args) => runEditorCommand('cursorMove', args?.[0] ?? args),
  'editor.action.copyLinesDownAction': () =>
    runEditorAction('editor.action.copyLinesDownAction'),
  'editor.action.fontZoomReset': () => resetZoom(),
  renameFile: (args) => renameExplorerPath(args),
  'workbench.action.focusLeftGroup': () => focusEditorGroupHorizontal(-1),
  'workbench.action.focusRightGroup': () => focusEditorGroupHorizontal(1),
  'workbench.action.focusAboveGroup': () => focusEditorGroupVertical(-1),
  'workbench.action.focusBelowGroup': () => focusEditorGroupVertical(1),
  'workbench.action.moveEditorToNextGroup': () => moveActiveTabToGroupHorizontal(1),
  'workbench.action.moveEditorToPreviousGroup': () => moveActiveTabToGroupHorizontal(-1),
  'workbench.action.moveEditorToAboveGroup': () => moveActiveTabToGroupVertical(-1),
  'workbench.action.moveEditorToBelowGroup': () => moveActiveTabToGroupVertical(1),
  'editor.action.goToImplementation': () => runEditorAction('editor.action.goToImplementation'),
  'workbench.action.splitEditorToNextGroup': () => layoutStore.splitActiveEditor(),
  'workbench.action.splitEditorToPreviousGroup': () => layoutStore.splitActiveEditorLeft(),
  'workbench.action.splitEditor': () => layoutStore.splitActiveEditor(),
  'workbench.action.splitEditorOrthogonal': () => layoutStore.splitActiveEditorDown(),
  'workbench.action.splitEditorLeft': () => layoutStore.splitActiveEditorLeft(),
  'workbench.action.splitEditorUp': () => layoutStore.splitActiveEditorUp(),
  'workbench.files.action.showActiveFileInExplorer': () => {
    const state = get(editorStore);
    const activeGroup = state.groups.find((group) => group.id === state.activeGroupId);
    const tab = state.tabs.find((item) => item.id === activeGroup?.activeTabId);
    if (tab) {
      workspaceStore.selectFile(tab.path);
      focusActivity('explorer');
    }
  },
  'editor.action.formatDocument': async () => {
    await formatEditorDocument();
  },
  'editor.action.commentLine': () => runEditorAction('editor.action.commentLine'),
  'editor.action.clipboardCutAction': () => copyOrCutEditorSelection(true),
  'editor.action.clipboardCopyAction': () => copyOrCutEditorSelection(false),
  'editor.action.clipboardPasteAction': () => pasteIntoEditor(),
  'editor.action.selectAll': () => selectAllInEditor(),
  'editor.action.startFindReplaceAction': () =>
    runEditorAction('editor.action.startFindReplaceAction'),
  'markdown.togglePreview': () => {
    const state = get(editorStore);
    if (!state.activeTabId) return;
    editorStore.toggleMarkdownPreview(state.activeTabId);
  },
  'html.togglePreview': () => {
    const state = get(editorStore);
    if (!state.activeTabId) return;
    editorStore.toggleHtmlPreview(state.activeTabId);
  },
  'svg.togglePreview': () => {
    const state = get(editorStore);
    if (!state.activeTabId) return;
    editorStore.toggleSvgPreview(state.activeTabId);
  },
  'csv.togglePreview': () => {
    const state = get(editorStore);
    if (!state.activeTabId) return;
    editorStore.toggleCsvPreview(state.activeTabId);
  },
  'actions.find': () => runEditorAction('actions.find'),
  'workbench.action.showCommands': () => dispatchWindowEvent(WindowEventName.showCommandPalette),
  'workbench.action.quickOpen': () => dispatchWindowEvent(WindowEventName.showQuickOpen),
  'workbench.action.showAllSymbols': () => dispatchWindowEvent(WindowEventName.showSymbolSearch),
  'workbench.view.explorer': () => focusActivity('explorer'),
  'workbench.action.findInFiles': () => {
    requestSearchMode('find');
    focusActivity('search');
  },
  'workbench.action.replaceInFiles': () => {
    requestSearchMode('replace');
    focusActivity('search');
  },
  'workbench.view.scm': () => focusActivity('scm'),
  'workbench.view.extensions': () => dispatchWindowEvent(WindowEventName.openExtensions),
  'workbench.action.openSettings': (args) => {
    const first = args?.[0];
    const query =
      typeof first === 'string'
        ? first
        : first && typeof first === 'object' && typeof first.query === 'string'
          ? first.query
          : undefined;
    setPendingSettingsQuery(query);
    dispatchWindowEvent(WindowEventName.openSettings);
  },
  'workbench.action.openKeyboardShortcuts': () => {
    setPendingSettingsTab('keybindings');
    dispatchWindowEvent(WindowEventName.openSettings);
  },
  'workbench.action.openGlobalKeybindings': () => {
    setPendingSettingsTab('keybindings');
    dispatchWindowEvent(WindowEventName.openSettings);
  },
  'workbench.action.reloadWindow': () => window.location.reload(),
  'workbench.action.nextEditor': () => editorStore.cycleTab(1),
  'workbench.action.previousEditor': () => editorStore.cycleTab(-1),
  'workbench.action.navigateBack': () => navigateHistory(-1),
  'workbench.action.navigateForward': () => navigateHistory(1),
  'workbench.action.terminal.toggleTerminal': () => toggleTerminalPanel({ focusFirst: true }),
  'mrcode.terminal.getContent': (args) => {
    const first = args?.[0];
    const request =
      first && typeof first === 'object' && !Array.isArray(first)
        ? (first as Record<string, unknown>)
        : {};
    return getTerminalContent(request);
  },
  'mrcode.terminal.list': () => listTerminals(),
  'mrcode.toggleResourceMetrics': () => dispatchWindowEvent(WindowEventName.toggleResourceMetrics),
  'workbench.action.zoomIn': () => zoomIn(),
  'workbench.action.zoomOut': () => zoomOut(),
  'workbench.action.zoomReset': () => resetZoom(),
};

export async function executeCommand(
  commandId: string,
  args: any[] = [],
  rethrow = false
): Promise<any> {
  try {
    const handler = builtinCommandHandlers[commandId];
    if (handler) {
      return await handler(args);
    }

    if (commandId.endsWith('.focus')) {
      const viewId = commandId.slice(0, -'.focus'.length);
      if (viewId && (await focusContributedView(viewId))) {
        return true;
      }
    }

    return await extensionCommands.executeCommand(commandId, args);
  } catch (error) {
    console.error(`[CommandDispatcher] Failed to execute command ${commandId}:`, error);
    const message = error instanceof Error ? error.message : String(error);
    toastStore.show({
      type: 'error',
      message: `Command failed: ${message}`,
      duration: 4000,
    });
    if (rethrow) {
      throw error;
    }
    return undefined;
  }
}
