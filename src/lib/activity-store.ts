import { writable } from './store';

// Built-in activity IDs
export type BuiltInActivityId = 'explorer' | 'search' | 'scm' | 'debug' | 'extensions';

// Activity ID can be built-in or extension-provided (e.g., "docker-explorer")
export type ActivityId = BuiltInActivityId | string;

export const activeActivity = writable<ActivityId>('explorer');

export const secondaryActivity = writable<string | null>(null);

export const explorerFocusRequest = writable(false);

export function requestExplorerFocus() {
  explorerFocusRequest.set(true);
}

export function consumeExplorerFocus() {
  explorerFocusRequest.set(false);
}

export type SearchModeRequest = 'find' | 'replace';

export const searchModeRequest = writable<SearchModeRequest | null>(null);

export function requestSearchMode(mode: SearchModeRequest) {
  searchModeRequest.set(mode);
}

export function consumeSearchMode() {
  searchModeRequest.set(null);
}
