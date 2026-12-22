import { writable } from '../lib/store';

export interface HostOpenFile {
  path: string;
  state: 'Open' | 'Dirty';
}

export interface HostEditorState {
  openFiles: Map<string, HostOpenFile>;
}

export const editorStore = writable<HostEditorState>({
  openFiles: new Map(),
});

export function isDocumentDirty(state: string): boolean {
  return state === 'Dirty' || state === 'Saving';
}

export function applyEditorsState(dirtyPaths: string[], openPaths: string[]): void {
  const openFiles = new Map<string, HostOpenFile>();
  for (const path of openPaths) {
    openFiles.set(path, { path, state: 'Open' });
  }
  for (const path of dirtyPaths) {
    openFiles.set(path, { path, state: 'Dirty' });
  }
  editorStore.set({ openFiles });
}
