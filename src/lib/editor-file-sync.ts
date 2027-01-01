import { invoke, listen } from './tauri';
import { isImageFile } from './languages';
import { get } from './store';
import { getLoadedMonaco } from './monaco-loader';
import { editorPathToUri, editorStore, isDocumentDirty } from '../stores/editor';
import { WindowEventName } from './contracts/events';
import { clearStatusBarMessage, showStatusBarMessage } from '../stores/statusBarMessage';

let startPromise: Promise<void> | null = null;
let activeCleanup: (() => void) | null = null;
let leaseCount = 0;
let watchedPaths = new Set<string>();

function isFileWatchedWorth(path: string): boolean {
  return !path.startsWith('untitled:');
}

function syncWatchedFiles(): void {
  const currentPaths = new Set<string>();
  for (const tab of get(editorStore).tabs) {
    if (isFileWatchedWorth(tab.path)) {
      currentPaths.add(tab.path);
    }
  }

  for (const path of currentPaths) {
    if (watchedPaths.has(path)) continue;
    watchedPaths.add(path);
    invoke('start_watching_file', { path }).catch(() => {});
  }

  for (const path of Array.from(watchedPaths)) {
    if (currentPaths.has(path)) continue;
    watchedPaths.delete(path);
    invoke('stop_watching_file', { path }).catch(() => {});
  }
}

async function handleFileChanged(changedPath: string): Promise<void> {
  const openFile = get(editorStore).openFiles.get(changedPath);
  if (!openFile) return;

  if (openFile.state === 'Saving') return;
  if (isDocumentDirty(openFile.state)) {
    showStatusBarMessage(
      'editor-file-change-conflict',
      `Skipped reloading ${changedPath}: unsaved changes`
    );
    setTimeout(() => clearStatusBarMessage('editor-file-change-conflict'), 5000);
    return;
  }

  try {
    const imageFile = isImageFile(changedPath);
    const content = imageFile
      ? await invoke<string>('read_file_data_url', { path: changedPath })
      : await invoke<string>('read_file', { path: changedPath });
    if (content === openFile.content) return;
    editorStore.updateContent(changedPath, content);
    editorStore.markClean(changedPath);
    if (imageFile) return;

    const monaco = getLoadedMonaco();
    if (!monaco) return;
    const uri = monaco.Uri.parse(editorPathToUri(changedPath));
    const model = monaco.editor.getModel(uri);
    if (model && !model.isDisposed?.() && model.getValue() !== content) {
      model.setValue(content);
    }
  } catch (error) {
    console.error('Failed to reload file:', error);
  }
}

async function setup(): Promise<() => void> {
  let disposed = false;
  const disposers: Array<() => void> = [];

  const fileWatchUnlisten = await listen('file-changed', (event: any) => {
    if (disposed) return;
    const path = event?.payload?.path;
    if (typeof path === 'string' && path) {
      void handleFileChanged(path);
    }
  });
  disposers.push(fileWatchUnlisten);

  const refreshEditorsListener = () => {
    if (disposed) return;
    for (const path of get(editorStore).openFiles.keys()) {
      void handleFileChanged(path);
    }
  };
  window.addEventListener(WindowEventName.refreshOpenEditors, refreshEditorsListener);
  disposers.push(() =>
    window.removeEventListener(WindowEventName.refreshOpenEditors, refreshEditorsListener)
  );

  syncWatchedFiles();
  const watchUnsubscribe = editorStore.subscribe(() => {
    if (!disposed) syncWatchedFiles();
  });
  disposers.push(watchUnsubscribe);

  return () => {
    if (disposed) return;
    disposed = true;
    for (const dispose of disposers.splice(0)) {
      try {
        dispose();
      } catch {
      }
    }
    for (const path of Array.from(watchedPaths)) {
      invoke('stop_watching_file', { path }).catch(() => {});
    }
    watchedPaths = new Set();
  };
}

async function ensureStarted(): Promise<void> {
  if (activeCleanup) return;
  if (!startPromise) {
    startPromise = setup()
      .then((cleanup) => {
        if (leaseCount <= 0) {
          cleanup();
          return;
        }
        activeCleanup = cleanup;
      })
      .catch((error) => {
        console.error('[EditorFileSync] Failed to initialize:', error);
      })
      .finally(() => {
        startPromise = null;
      });
  }
  await startPromise;
}

export function initializeEditorFileSync(): () => void {
  leaseCount += 1;
  void ensureStarted();
  let released = false;
  return () => {
    if (released) return;
    released = true;
    leaseCount = Math.max(0, leaseCount - 1);
    if (leaseCount === 0 && activeCleanup) {
      const cleanup = activeCleanup;
      activeCleanup = null;
      cleanup();
    }
  };
}
