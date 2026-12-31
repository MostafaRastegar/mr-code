export const TauriEventName = {
  session: 'session-event',
} as const;

export const WindowEventName = {
  focusExplorer: 'focusExplorer',
  focusSearch: 'focusSearch',
  focusGit: 'focusGit',
  closeAllEditors: 'closeAllEditors',
  toggleSidebar: 'toggleSidebar',
  showSidebar: 'showSidebar',
  openRecent: 'openRecent',
  togglePanel: 'togglePanel',
  toggleSecondarySideBar: 'toggleSecondarySideBar',
  toggleZenMode: 'toggleZenMode',
  toggleCenteredLayout: 'toggleCenteredLayout',
  togglePanelMaximized: 'togglePanelMaximized',
  resetViewLocations: 'resetViewLocations',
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
  themeApplied: 'themeApplied',
  closeMobileOverlays: 'closeMobileOverlays',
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
