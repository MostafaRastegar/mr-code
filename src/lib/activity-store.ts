import { writable } from './store';

// Built-in activity IDs
export type BuiltInActivityId = 'explorer' | 'agent' | 'search' | 'scm' | 'debug' | 'extensions';

// Activity ID can be built-in or extension-provided (e.g., "docker-explorer")
export type ActivityId = BuiltInActivityId | string;

export const activeActivity = writable<ActivityId>('explorer');

export const explorerFocusRequest = writable(false);

export function requestExplorerFocus() {
  explorerFocusRequest.set(true);
}

export function consumeExplorerFocus() {
  explorerFocusRequest.set(false);
}
