import { get, writable } from './store';

export interface ExplorerClipboardItem {
  path: string;
  resourceType: 'file' | 'directory';
}

export type ExplorerClipboardMode = 'copy' | 'cut';

export const explorerClipboardStore = writable<ExplorerClipboardItem[]>([]);
export const explorerClipboardModeStore = writable<ExplorerClipboardMode>('copy');

export function setExplorerClipboard(
  items: ExplorerClipboardItem[],
  mode: ExplorerClipboardMode = 'copy'
): void {
  explorerClipboardStore.set(items.map((item) => ({ ...item })));
  explorerClipboardModeStore.set(mode);
}

export function getExplorerClipboard(): ExplorerClipboardItem[] {
  return get(explorerClipboardStore);
}

export function getExplorerClipboardMode(): ExplorerClipboardMode {
  return get(explorerClipboardModeStore);
}
