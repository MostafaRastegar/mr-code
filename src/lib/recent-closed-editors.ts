import { invoke } from './tauri';
import { get } from './store';
import {
  editorStore,
  isDocumentDirty,
  type EditorTab,
  type OpenFile,
} from '../stores/editor';
import { workspaceStore } from '../stores/workspace';
import { isImageFile, languageFromPath } from './languages';
import { resolveLanguageForFile } from './language-resolver';
import { toastStore } from './error-handler';
import { workspaceSessionKey } from './workspace-session-key';

export interface ClosedEditorEntry {
  path: string;
  label: string;
  content: string;
  language: string;
  languageAuto?: boolean;
  dirty: boolean;
  groupId?: string;
  markdownPreview?: boolean;
  htmlPreview?: boolean;
  svgPreview?: boolean;
  csvPreview?: boolean;
  closedAt: number;
}

const CLOSED_EDITORS_KEY_PREFIX = 'mrcode-recent-closed:v1:';
const MAX_CLOSED_EDITORS = 50;

let initialized = false;
let recordingSuppressed = false;

function storageKey(): string {
  return `${CLOSED_EDITORS_KEY_PREFIX}${workspaceSessionKey(get(workspaceStore).rootPath)}`;
}

function readClosedEditors(): ClosedEditorEntry[] {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(storageKey());
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item): ClosedEditorEntry | null => {
        if (!item || typeof item !== 'object' || Array.isArray(item)) return null;
        const record = item as Record<string, unknown>;
        if (typeof record.path !== 'string' || !record.path) return null;
        return {
          path: record.path,
          label: typeof record.label === 'string' ? record.label : record.path,
          content: typeof record.content === 'string' ? record.content : '',
          language:
            typeof record.language === 'string' ? record.language : languageFromPath(record.path),
          languageAuto:
            typeof record.languageAuto === 'boolean' ? record.languageAuto : undefined,
          dirty: record.dirty === true,
          groupId: typeof record.groupId === 'string' ? record.groupId : undefined,
          markdownPreview: record.markdownPreview === true,
          htmlPreview: record.htmlPreview === true,
          svgPreview: record.svgPreview === true,
          csvPreview: record.csvPreview === true,
          closedAt: typeof record.closedAt === 'number' ? record.closedAt : Date.now(),
        };
      })
      .filter((entry): entry is ClosedEditorEntry => Boolean(entry))
      .slice(-MAX_CLOSED_EDITORS);
  } catch {
    return [];
  }
}

function writeClosedEditors(entries: ClosedEditorEntry[]): void {
  if (typeof localStorage === 'undefined') return;
  try {
    if (entries.length === 0) {
      localStorage.removeItem(storageKey());
    } else {
      localStorage.setItem(
        storageKey(),
        JSON.stringify(entries.slice(-MAX_CLOSED_EDITORS))
      );
    }
  } catch (error) {
    console.warn('[RecentClosedEditors] Failed to persist history:', error);
  }
}

function recordRemovedTabs(
  previousTabs: EditorTab[],
  previousOpenFiles: Map<string, OpenFile>,
  nextTabs: EditorTab[]
): void {
  const nextIds = new Set(nextTabs.map((tab) => tab.id));
  const removed = previousTabs.filter((tab) => !nextIds.has(tab.id));
  if (removed.length === 0) return;
  const stack = readClosedEditors();
  let changed = false;
  for (const tab of removed) {
    if (tab.kind === 'webview') continue;
    const file = previousOpenFiles.get(tab.path);
    if (!file) continue;
    const imageFile = isImageFile(tab.path);
    stack.push({
      path: tab.path,
      label: tab.label,
      content: imageFile ? '' : file.content ?? '',
      language: imageFile ? 'image' : file.language || languageFromPath(tab.path),
      languageAuto: file.languageAuto,
      dirty: isDocumentDirty(file.state),
      groupId: tab.groupId,
      markdownPreview: tab.markdownPreview,
      htmlPreview: tab.htmlPreview,
      svgPreview: tab.svgPreview,
      csvPreview: tab.csvPreview,
      closedAt: Date.now(),
    });
    changed = true;
  }
  if (changed) {
    writeClosedEditors(stack.slice(-MAX_CLOSED_EDITORS));
  }
}

export function setClosedHistoryRecordingSuppressed(value: boolean): void {
  recordingSuppressed = value;
}

function cloneEditorTab(tab: EditorTab): EditorTab {
  return { ...tab };
}

function cloneOpenFile(file: OpenFile): OpenFile {
  return { ...file };
}

export function initializeRecentClosedEditors(): () => void {
  if (initialized || typeof window === 'undefined') return () => {};
  initialized = true;
  const initialState = editorStore.getState();
  let previousTabs = initialState.tabs.map(cloneEditorTab);
  let previousOpenFiles = new Map(
    Array.from(initialState.openFiles.entries()).map(([path, file]) => [
      path,
      cloneOpenFile(file),
    ])
  );
  const unsubscribe = editorStore.subscribe((state) => {
    const nextTabsSnapshot = state.tabs.map(cloneEditorTab);
    const nextOpenFilesSnapshot = new Map(
      Array.from(state.openFiles.entries()).map(([path, file]) => [
        path,
        cloneOpenFile(file),
      ])
    );
    if (!recordingSuppressed) {
      recordRemovedTabs(previousTabs, previousOpenFiles, state.tabs);
    }
    previousTabs = nextTabsSnapshot;
    previousOpenFiles = nextOpenFilesSnapshot;
  });
  return () => {
    unsubscribe();
    initialized = false;
  };
}

function popClosedEditor(): ClosedEditorEntry | null {
  const stack = readClosedEditors();
  const entry = stack.pop() ?? null;
  if (entry) writeClosedEditors(stack);
  return entry;
}

export async function reopenLastClosedEditor(): Promise<boolean> {
  const entry = popClosedEditor();
  if (!entry) {
    toastStore.show({
      type: 'info',
      message: 'No recently closed editors',
      duration: 2000,
    });
    return false;
  }
  const state = get(editorStore);
  const existing = state.tabs.find((tab) => tab.path === entry.path);
  if (existing) {
    editorStore.switchTab(existing.id);
    if (entry.path && !/^[A-Za-z][A-Za-z0-9+.-]*:/.test(entry.path)) {
      workspaceStore.selectFile(entry.path);
    }
    return true;
  }
  const isVirtual =
    entry.path.startsWith('untitled:') ||
    (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(entry.path) && !entry.path.startsWith('file:'));
  let content = entry.content;
  const imageFile = isImageFile(entry.path);
  if (!entry.dirty && !isVirtual) {
    try {
      content = imageFile
        ? await invoke<string>('read_file_data_url', { path: entry.path })
        : await invoke<string>('read_file', { path: entry.path });
    } catch {
      content = entry.content;
    }
  }
  const groupId =
    entry.groupId && state.groups.some((group) => group.id === entry.groupId)
      ? entry.groupId
      : undefined;
  const language = imageFile
    ? 'image'
    : resolveLanguageForFile(entry.path, entry.language || languageFromPath(entry.path));
  editorStore.openFile(
    entry.path,
    content,
    language,
    groupId,
    entry.languageAuto !== undefined ? { languageAuto: entry.languageAuto } : undefined
  );
  if (entry.dirty) {
    editorStore.markDirty(entry.path);
  }
  if (entry.markdownPreview) {
    editorStore.toggleMarkdownPreview(entry.path);
  }
  if (entry.htmlPreview) {
    editorStore.toggleHtmlPreview(entry.path);
  }
  if (entry.svgPreview) {
    editorStore.toggleSvgPreview(entry.path);
  }
  if (entry.csvPreview) {
    editorStore.toggleCsvPreview(entry.path);
  }
  if (!isVirtual) {
    workspaceStore.selectFile(entry.path);
  }
  return true;
}
