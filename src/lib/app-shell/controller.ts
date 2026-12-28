import {
  restoreWorkspaceState,
  cacheWorkspaceState,
} from '../preload';
import { enableWindowPersistence } from '../window-persistence';
import { WindowEventName } from '../contracts/events';
import { workbenchLayoutStore } from '../../stores/workbench-layout';

export interface AppShellState {
  sidebarVisible: boolean;
  panelVisible: boolean;
  commandPaletteVisible: boolean;
  quickOpenVisible: boolean;
  symbolSearchVisible: boolean;
  metricsVisible: boolean;
  galleryVisible: boolean;
  settingsVisible: boolean;
  sidebarWidth: number;
  panelHeight: number;
}

type ShellStateGetter = () => AppShellState;
type ShellStateSetter = (nextState: AppShellState) => void;
type OverlayVisibilityKey =
  | 'commandPaletteVisible'
  | 'quickOpenVisible'
  | 'symbolSearchVisible'
  | 'metricsVisible'
  | 'galleryVisible'
  | 'settingsVisible';

interface AppShellControllerOptions {
  getState: ShellStateGetter;
  setState: ShellStateSetter;
}

const MIN_SIDEBAR_WIDTH = 150;
const MAX_SIDEBAR_WIDTH = 600;
const MIN_PANEL_HEIGHT = 100;
const MAX_PANEL_HEIGHT = 600;

export function createDefaultAppShellState(): AppShellState {
  return {
    sidebarVisible: true,
    panelVisible: true,
    commandPaletteVisible: false,
    quickOpenVisible: false,
    symbolSearchVisible: false,
    metricsVisible: false,
    galleryVisible: false,
    settingsVisible: false,
    sidebarWidth: 250,
    panelHeight: 200,
  };
}

export function createAppShellController({
  getState,
  setState,
}: AppShellControllerOptions) {
  let cacheInterval: number | null = null;
  let persistTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingDimensions: { sidebarWidth: number; panelHeight: number } | null = null;

  const updateState = (updater: (current: AppShellState) => AppShellState) => {
    setState(updater(getState()));
  };

  const setOverlayVisibility = (key: OverlayVisibilityKey, visible: boolean) => {
    updateState((state) => ({ ...state, [key]: visible }));
  };

  const clampSidebarWidth = (width: number) =>
    Math.max(MIN_SIDEBAR_WIDTH, Math.min(MAX_SIDEBAR_WIDTH, width));

  const clampPanelHeight = (height: number) =>
    Math.max(MIN_PANEL_HEIGHT, Math.min(MAX_PANEL_HEIGHT, height));

  const writePendingDimensions = () => {
    if (persistTimer !== null) {
      clearTimeout(persistTimer);
      persistTimer = null;
    }
    const dimensions = pendingDimensions;
    pendingDimensions = null;
    if (!dimensions || typeof localStorage === 'undefined') {
      return;
    }
    localStorage.setItem('sidebarWidth', dimensions.sidebarWidth.toString());
    localStorage.setItem('panelHeight', dimensions.panelHeight.toString());
    const state = getState();
    cacheWorkspaceState({
      sidebarWidth: dimensions.sidebarWidth,
      panelHeight: dimensions.panelHeight,
      sidebarVisible: state.sidebarVisible,
      panelVisible: state.panelVisible,
    });
  };

  const persistDimensions = (state: AppShellState) => {
    pendingDimensions = {
      sidebarWidth: state.sidebarWidth,
      panelHeight: state.panelHeight,
    };
    if (persistTimer !== null) {
      return;
    }
    persistTimer = setTimeout(() => {
      persistTimer = null;
      writePendingDimensions();
    }, 200);
  };

  const loadPersistedDimensions = () => {
    if (typeof localStorage === 'undefined') {
      return;
    }

    const savedSidebarWidth = localStorage.getItem('sidebarWidth');
    const savedPanelHeight = localStorage.getItem('panelHeight');

    updateState((state) => ({
      ...state,
      sidebarWidth: savedSidebarWidth
        ? clampSidebarWidth(parseInt(savedSidebarWidth, 10))
        : state.sidebarWidth,
      panelHeight: savedPanelHeight
        ? clampPanelHeight(parseInt(savedPanelHeight, 10))
        : state.panelHeight,
    }));
  };

  const applyCachedWorkspaceState = () => {
    const cachedState = restoreWorkspaceState();
    if (!cachedState) {
      return;
    }

    if (typeof cachedState.sidebarVisible === 'boolean') {
      workbenchLayoutStore.setPrimarySidebarVisible(cachedState.sidebarVisible);
    }
    updateState((state) => ({
      ...state,
      sidebarWidth: clampSidebarWidth(cachedState.sidebarWidth || state.sidebarWidth),
      panelHeight: clampPanelHeight(cachedState.panelHeight || state.panelHeight),
      sidebarVisible: cachedState.sidebarVisible ?? state.sidebarVisible,
      panelVisible: cachedState.panelVisible ?? state.panelVisible,
    }));
  };

  const cacheCurrentWorkspaceState = () => {
    const state = getState();
    cacheWorkspaceState({
      sidebarWidth: state.sidebarWidth,
      panelHeight: state.panelHeight,
      sidebarVisible: state.sidebarVisible,
      panelVisible: state.panelVisible,
    });
  };

  function showCommandPalette() {
    updateState((state) => ({
      ...state,
      commandPaletteVisible: true,
      quickOpenVisible: false,
      symbolSearchVisible: false,
    }));
  }

  function showQuickOpen() {
    updateState((state) => ({
      ...state,
      quickOpenVisible: true,
      commandPaletteVisible: false,
      symbolSearchVisible: false,
    }));
  }

  function showSymbolSearch() {
    updateState((state) => ({
      ...state,
      symbolSearchVisible: true,
      commandPaletteVisible: false,
      quickOpenVisible: false,
    }));
  }

  function toggleMetrics() {
    updateState((state) => ({
      ...state,
      metricsVisible: !state.metricsVisible,
    }));
  }

  function openExtensions() {
    updateState((state) => ({ ...state, galleryVisible: true }));
  }

  function openSettings() {
    updateState((state) => ({ ...state, settingsVisible: true }));
  }

  function toggleSidebar() {
    workbenchLayoutStore.togglePrimarySidebar();
    updateState((state) => ({
      ...state,
      sidebarVisible: workbenchLayoutStore.getState().primarySidebarVisible,
    }));
  }

  function togglePanel() {
    workbenchLayoutStore.togglePanel();
  }

  function toggleSecondarySideBar() {
    workbenchLayoutStore.toggleSecondarySidebar();
  }

  function toggleZenMode() {
    workbenchLayoutStore.toggleZenMode();
  }

  function toggleCenteredLayout() {
    workbenchLayoutStore.toggleCenteredLayout();
  }

  function togglePanelMaximized() {
    workbenchLayoutStore.togglePanelMaximized();
  }

  function resetViewLocations() {
    workbenchLayoutStore.resetViewLocations();
  }

  function handleSidebarEvent() {
    toggleSidebar();
  }

  function handlePanelEvent() {
    togglePanel();
  }

  function revealSidebar() {
    workbenchLayoutStore.setPrimarySidebarVisible(true);
    updateState((state) => ({ ...state, sidebarVisible: true }));
  }

  function handleShowSidebar() {
    revealSidebar();
  }

  function resizeSidebar(delta: number) {
    updateState((state) => {
      const nextState = {
        ...state,
        sidebarWidth: clampSidebarWidth(state.sidebarWidth + delta),
      };
      persistDimensions(nextState);
      return nextState;
    });
  }

  function initialize() {
    if (typeof window !== 'undefined') {
      window.addEventListener('beforeunload', writePendingDimensions);
    }
    window.addEventListener(WindowEventName.toggleSidebar, handleSidebarEvent);
    window.addEventListener(WindowEventName.togglePanel, handlePanelEvent);
    window.addEventListener(WindowEventName.toggleSecondarySideBar, toggleSecondarySideBar);
    window.addEventListener(WindowEventName.toggleZenMode, toggleZenMode);
    window.addEventListener(WindowEventName.toggleCenteredLayout, toggleCenteredLayout);
    window.addEventListener(WindowEventName.togglePanelMaximized, togglePanelMaximized);
    window.addEventListener(WindowEventName.resetViewLocations, resetViewLocations);
    window.addEventListener(WindowEventName.showCommandPalette, showCommandPalette);
    window.addEventListener(WindowEventName.showQuickOpen, showQuickOpen);
    window.addEventListener(WindowEventName.showSymbolSearch, showSymbolSearch);
    window.addEventListener(WindowEventName.toggleResourceMetrics, toggleMetrics);
    window.addEventListener(WindowEventName.openExtensions, openExtensions);
    window.addEventListener(WindowEventName.openSettings, openSettings);
    window.addEventListener(WindowEventName.focusExplorer, revealSidebar);
    window.addEventListener(WindowEventName.showSidebar, handleShowSidebar);
    window.addEventListener(WindowEventName.focusSearch, revealSidebar);
    window.addEventListener(WindowEventName.focusGit, revealSidebar);

    enableWindowPersistence().catch((error) => {
      console.error('Failed to enable window persistence:', error);
    });

    loadPersistedDimensions();
    applyCachedWorkspaceState();

    cacheInterval = window.setInterval(cacheCurrentWorkspaceState, 5000);
  }

  function destroy() {
    window.removeEventListener(WindowEventName.toggleSidebar, handleSidebarEvent);
    window.removeEventListener(WindowEventName.togglePanel, handlePanelEvent);
    window.removeEventListener(WindowEventName.toggleSecondarySideBar, toggleSecondarySideBar);
    window.removeEventListener(WindowEventName.toggleZenMode, toggleZenMode);
    window.removeEventListener(WindowEventName.toggleCenteredLayout, toggleCenteredLayout);
    window.removeEventListener(WindowEventName.togglePanelMaximized, togglePanelMaximized);
    window.removeEventListener(WindowEventName.resetViewLocations, resetViewLocations);
    window.removeEventListener(WindowEventName.showCommandPalette, showCommandPalette);
    window.removeEventListener(WindowEventName.showQuickOpen, showQuickOpen);
    window.removeEventListener(WindowEventName.showSymbolSearch, showSymbolSearch);
    window.removeEventListener(WindowEventName.toggleResourceMetrics, toggleMetrics);
    window.removeEventListener(WindowEventName.openExtensions, openExtensions);
    window.removeEventListener(WindowEventName.openSettings, openSettings);
    window.removeEventListener(WindowEventName.focusExplorer, revealSidebar);
    window.removeEventListener(WindowEventName.showSidebar, handleShowSidebar);
    window.removeEventListener(WindowEventName.focusSearch, revealSidebar);
    window.removeEventListener(WindowEventName.focusGit, revealSidebar);

    if (cacheInterval) {
      window.clearInterval(cacheInterval);
      cacheInterval = null;
    }
    if (typeof window !== 'undefined') {
      window.removeEventListener('beforeunload', writePendingDimensions);
    }
    writePendingDimensions();
  }

  return {
    initialize,
    destroy,
    resizeSidebar,
    setOverlayVisibility,
  };
}
