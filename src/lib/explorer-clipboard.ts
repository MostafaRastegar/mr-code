import { get, writable } from './store';

export interface ExplorerClipboardItem {
  path: string;
  resourceType: 'file' | 'directory';
}

export const explorerClipboardStore = writable<ExplorerClipboardItem[]>([]);

export function setExplorerClipboard(items: ExplorerClipboardItem[]): void {
  explorerClipboardStore.set(items.map((item) => ({ ...item })));
}

export function getExplorerClipboard(): ExplorerClipboardItem[] {
  return get(explorerClipboardStore);
}
