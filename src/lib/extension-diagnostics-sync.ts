import { invoke } from './tauri';
import { getLoadedMonaco } from './monaco-loader';
import {
  collectWorkspaceDiagnostics,
  diagnosticsSignature,
  diffWorkspaceDiagnostics,
  type MonacoMarkerLike,
} from './extension-diagnostics-sync-core';

export * from './extension-diagnostics-sync-core';

const MARKER_DEBOUNCE_MS = 75;
const MONACO_ATTACH_RETRY_MS = 250;

export function initializeExtensionDiagnosticsSync(): () => void {
  if (typeof window === 'undefined') return () => {};
  let disposed = false;
  let markerDisposable: { dispose(): void } | null = null;
  let attachTimer: ReturnType<typeof setTimeout> | null = null;
  let syncTimer: ReturnType<typeof setTimeout> | null = null;
  let queue: Promise<void> = Promise.resolve();
  const previous = new Map<string, string>();

  const syncNow = () => {
    if (disposed) return;
    const monaco = getLoadedMonaco();
    if (!monaco) return;
    let markers: MonacoMarkerLike[] = [];
    try {
      markers = monaco.editor.getModelMarkers({}) as unknown as MonacoMarkerLike[];
    } catch {
      return;
    }
    const next = collectWorkspaceDiagnostics(markers);
    const updates = diffWorkspaceDiagnostics(previous, next);
    if (updates.length === 0) return;
    for (const update of updates) {
      previous.set(update.uri, diagnosticsSignature(update.diagnostics));
      queue = queue
        .then(() =>
          invoke<void>('editor_diagnostics_changed', {
            uri: update.uri,
            diagnostics: update.diagnostics,
          })
        )
        .catch((error) => {
          console.warn('[ExtensionDiagnostics] Failed to sync diagnostics:', error);
        });
    }
  };

  const scheduleSync = () => {
    if (disposed) return;
    if (syncTimer) clearTimeout(syncTimer);
    syncTimer = setTimeout(() => {
      syncTimer = null;
      syncNow();
    }, MARKER_DEBOUNCE_MS);
  };

  const attach = () => {
    if (disposed) return;
    const monaco = getLoadedMonaco();
    if (!monaco) {
      attachTimer = setTimeout(attach, MONACO_ATTACH_RETRY_MS);
      return;
    }
    markerDisposable = monaco.editor.onDidChangeMarkers(() => {
      scheduleSync();
    });
    syncNow();
  };

  attach();

  return () => {
    disposed = true;
    if (attachTimer) clearTimeout(attachTimer);
    if (syncTimer) clearTimeout(syncTimer);
    markerDisposable?.dispose();
    markerDisposable = null;
    queue = Promise.resolve();
  };
}
