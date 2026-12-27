import { invoke } from './tauri';
import { editorStore, isDocumentDirty } from '../stores/editor';

interface SyncedDocument {
  content: string;
  dirty: boolean;
  language: string;
  version: number;
}

export function initializeExtensionEditorSync(): () => void {
  let previousDocuments = new Map<string, SyncedDocument>();
  let previousActive: string | null = null;
  let queue: Promise<void> = Promise.resolve();

  const enqueue = (command: string, args: Record<string, unknown>) => {
    queue = queue
      .then(() => invoke<void>(command, args))
      .catch((error) => {
        console.warn(`[EditorSync] Failed to send ${command}:`, error);
      });
  };

  const sync = () => {
    const state = editorStore.getState();
    const nextDocuments = new Map<string, SyncedDocument>();
    const opened: string[] = [];
    const changed: string[] = [];
    const saved: string[] = [];

    for (const [path, file] of state.openFiles.entries()) {
      if (
        /^[A-Za-z][A-Za-z0-9+.-]*:/.test(path) &&
        !path.startsWith('untitled:') &&
        !path.startsWith('file:')
      ) {
        continue;
      }
      const dirty = isDocumentDirty(file.state);
      const next: SyncedDocument = {
        content: file.content,
        dirty,
        language: file.language,
        version: previousDocuments.get(path)?.version ?? 1,
      };
      nextDocuments.set(path, next);
      const previous = previousDocuments.get(path);
      if (!previous) {
        opened.push(path);
        continue;
      }
      if (previous.content !== next.content) {
        next.version = previous.version + 1;
      }
      if (
        previous.content !== next.content ||
        previous.language !== next.language ||
        previous.dirty !== next.dirty
      ) {
        changed.push(path);
      }
      if (previous.dirty && !next.dirty) {
        saved.push(path);
      }
    }

    const removed: string[] = [];
    for (const path of previousDocuments.keys()) {
      if (!nextDocuments.has(path)) {
        removed.push(path);
      }
    }

    const activeTab = state.tabs.find((tab) => tab.id === state.activeTabId);
    const nextActive =
      activeTab && activeTab.kind !== 'webview' && nextDocuments.has(activeTab.path)
        ? activeTab.path
        : null;

    for (const path of removed) {
      enqueue('editor_document_closed', { path });
    }

    for (const path of opened) {
      const document = nextDocuments.get(path)!;
      enqueue('editor_document_opened', {
        path,
        content: document.content,
        languageId: document.language,
        version: document.version,
        isDirty: document.dirty,
      });
    }

    for (const path of changed) {
      const document = nextDocuments.get(path)!;
      const previous = previousDocuments.get(path)!;
      if (previous.content !== document.content || previous.language !== document.language) {
        enqueue('editor_document_changed', {
          path,
          content: document.content,
          languageId: document.language,
          version: document.version,
          isDirty: document.dirty,
        });
      }
      if (saved.includes(path)) {
        enqueue('editor_document_saved', {
          path,
          content: document.content,
          languageId: document.language,
          version: document.version,
        });
      }
    }

    if (nextActive !== previousActive) {
      enqueue('editor_active_editor_changed', { path: nextActive });
    }

    previousDocuments = nextDocuments;
    previousActive = nextActive;
  };

  const unsubscribe = editorStore.subscribe(sync);
  sync();
  return () => {
    unsubscribe();
    queue = Promise.resolve();
    previousDocuments = new Map();
    previousActive = null;
  };
}
