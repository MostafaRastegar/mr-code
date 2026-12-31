import { invoke } from '../lib/tauri';
import { writable } from '../lib/store';

export interface GitChange {
  path: string;
  status: string;
  staged: boolean;
}

export interface GitStatus {
  branch: string;
  changes: GitChange[];
  ahead: number;
  behind: number;
  has_upstream: boolean;
}

interface GitStatusState {
  status: GitStatus | null;
  loading: boolean;
  error: string | null;
}

const store = writable<GitStatusState>({
  status: null,
  loading: false,
  error: null,
});

let latestRequest = 0;

export const gitStatusStore = {
  subscribe: store.subscribe,
  getState: store.getState,
};

export async function refreshGitStatus(repoPath: string | null): Promise<void> {
  if (!repoPath) {
    latestRequest += 1;
    store.update((state) => ({
      ...state,
      status: null,
      loading: false,
      error: 'No workspace folder opened',
    }));
    return;
  }

  const requestId = ++latestRequest;
  store.update((state) => ({ ...state, loading: true, error: null }));

  try {
    const status = await invoke<GitStatus>('git_status', { repoPath });
    if (requestId !== latestRequest) return;
    store.update((state) => ({ ...state, status, loading: false, error: null }));
  } catch (e) {
    if (requestId !== latestRequest) return;
    store.update((state) => ({
      ...state,
      status: null,
      loading: false,
      error: String(e),
    }));
  }
}
