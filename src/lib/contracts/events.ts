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
  openRecent: 'openRecent',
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
  themeApplied: 'themeApplied',
} as const;

export function dispatchWindowEvent(name: (typeof WindowEventName)[keyof typeof WindowEventName]) {
  window.dispatchEvent(new CustomEvent(name));
}

export function dispatchWindowDetailEvent<T>(
  name: (typeof WindowEventName)[keyof typeof WindowEventName],
  detail: T
) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}
