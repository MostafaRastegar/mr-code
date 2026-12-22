import { postHostCommand } from '../../vscode';

export const TauriEventName = {
  session: 'session-event',
} as const;

export const WindowEventName = {
  focusExplorer: 'focusExplorer',
  focusSearch: 'focusSearch',
  focusGit: 'focusGit',
  focusAgent: 'focusAgent',
  closeAllEditors: 'closeAllEditors',
  toggleSidebar: 'toggleSidebar',
  togglePanel: 'togglePanel',
  showCommandPalette: 'showCommandPalette',
  showQuickOpen: 'showQuickOpen',
  showSymbolSearch: 'showSymbolSearch',
  toggleResourceMetrics: 'toggleResourceMetrics',
  openExtensions: 'openExtensions',
  openSettings: 'openSettings',
  refreshWorkspace: 'refreshWorkspace',
  collapseAllExplorer: 'collapseAllExplorer',
  refreshOpenEditors: 'refreshOpenEditors',
  extensionTreeReveal: 'extensionTreeReveal',
  editorDecorations: 'editor-decorations',
  openDiff: 'openDiff',
  openOpenCodeCenter: 'openOpenCodeCenter',
} as const;

type WindowEvent = (typeof WindowEventName)[keyof typeof WindowEventName];

export function dispatchWindowEvent(name: WindowEvent): void {
  if (name === WindowEventName.openSettings) {
    postHostCommand('open_settings');
  } else if (name === WindowEventName.openOpenCodeCenter) {
    postHostCommand('open_center', { tab: 'overview' });
  }
  window.dispatchEvent(new CustomEvent(name));
}

export function dispatchWindowDetailEvent<T>(name: WindowEvent, detail: T): void {
  if (name === WindowEventName.openOpenCodeCenter) {
    const tab =
      detail && typeof detail === 'object' && 'tab' in detail
        ? String((detail as { tab?: unknown }).tab ?? 'overview')
        : 'overview';
    postHostCommand('open_center', { tab });
  } else if (name === WindowEventName.openSettings) {
    postHostCommand('open_settings');
  }
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
