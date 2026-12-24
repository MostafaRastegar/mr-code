import { writable } from '../lib/store';

export interface WebviewWorkspaceState {
  rootPath: string | null;
}

export const workspaceStore = writable<WebviewWorkspaceState>({
  rootPath: null,
});
