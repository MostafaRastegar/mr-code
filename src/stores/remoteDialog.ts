import { writable } from '../lib/store';

export const remoteDialogVisible = writable<boolean>(false);

export function showRemoteDialog(): void {
  remoteDialogVisible.set(true);
}

export function hideRemoteDialog(): void {
  remoteDialogVisible.set(false);
}
