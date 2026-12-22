import { writable } from '../lib/store';

export interface WorkspaceState {
  rootPath: string | null;
  fileTree: unknown[];
  selectedFile: string | null;
}

export const workspaceStore = writable<WorkspaceState>({
  rootPath: null,
  fileTree: [],
  selectedFile: null,
});
