import { writable } from '../lib/store';
import { invoke } from '../lib/tauri';

export type DocumentState = 'Closed' | 'Opening' | 'Open' | 'Dirty' | 'Saving' | 'Closing';

export function isDocumentDirty(state: DocumentState): boolean {
  return state === 'Dirty' || state === 'Saving';
}

export interface OpenFile {
  path: string;
  content: string;
  state: DocumentState;
  language: string;
  languageAuto?: boolean;
}

export interface EditorState {
  openFiles: Map<string, OpenFile>;
}

function createEditorStore() {
  const store = writable<EditorState>({ openFiles: new Map() });
  const { update, getState } = store;

  return {
    ...store,
    openFile: (
      path: string,
      content: string,
      language = 'plaintext',
      _groupId?: string,
      options?: { languageAuto?: boolean }
    ) => {
      update((state) => {
        const next = new Map(state.openFiles);
        const existing = next.get(path);
        next.set(path, {
          path,
          content: content || existing?.content || '',
          state: 'Open',
          language: language || existing?.language || 'plaintext',
          languageAuto: options?.languageAuto,
        });
        return { ...state, openFiles: next };
      });
      void invoke('host_open_text_document', { path }).catch(() => {});
    },
    syncEditors: (dirtyPaths: string[], openPaths: string[]) => {
      update((state) => {
        const openSet = new Set(openPaths);
        const dirtySet = new Set(dirtyPaths);
        const next = new Map<string, OpenFile>();
        for (const path of openPaths) {
          const existing = state.openFiles.get(path);
          const dirty = dirtySet.has(path);
          next.set(path, {
            path,
            content: existing?.content ?? '',
            language: existing?.language ?? 'plaintext',
            languageAuto: existing?.languageAuto,
            state: dirty ? 'Dirty' : existing && isDocumentDirty(existing.state) ? 'Open' : existing?.state ?? 'Open',
          });
        }
        for (const [path, file] of state.openFiles) {
          if (!openSet.has(path) && file.state !== 'Closed') {
            if (dirtySet.has(path)) {
              next.set(path, { ...file, state: 'Dirty' });
            }
          }
        }
        return { ...state, openFiles: next };
      });
    },
    getOpenFiles: () => getState().openFiles,
  };
}

export const editorStore = createEditorStore();
