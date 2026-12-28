import { writable } from '../lib/store';

export type PanelPosition = 'bottom' | 'top' | 'left' | 'right';
export type PanelAlignment = 'center' | 'justify' | 'left' | 'right';
export type LayoutDensity = 'default' | 'compact';
export type ViewContainer = 'primary' | 'secondary' | 'panel';

export interface ViewLocation {
  container: ViewContainer;
  order: number;
}

export interface WorkbenchLayoutState {
  primarySidebarVisible: boolean;
  panelVisible: boolean;
  panelPosition: PanelPosition;
  panelAlignment: PanelAlignment;
  panelSize: number;
  panelMaximized: boolean;
  secondarySidebarVisible: boolean;
  secondarySidebarWidth: number;
  zenMode: boolean;
  centeredLayout: boolean;
  density: LayoutDensity;
  viewLocations: Record<string, ViewContainer>;
}

const STORAGE_KEY = 'mrcode-workbench-layout-v1';

const MIN_PANEL_SIZE = 80;
const MAX_PANEL_SIZE = 900;

export const BUILTIN_SIDEBAR_VIEWS = ['explorer', 'search', 'scm', 'debug'] as const;

function defaultState(): WorkbenchLayoutState {
  return {
    primarySidebarVisible: true,
    panelVisible: true,
    panelPosition: 'bottom',
    panelAlignment: 'center',
    panelSize: 240,
    panelMaximized: false,
    secondarySidebarVisible: false,
    secondarySidebarWidth: 300,
    zenMode: false,
    centeredLayout: false,
    density: 'default',
    viewLocations: {},
  };
}

function sanitize(input: unknown): WorkbenchLayoutState {
  const base = defaultState();
  if (!input || typeof input !== 'object') return base;
  const raw = input as Record<string, unknown>;
  if (raw.panelPosition === 'bottom' || raw.panelPosition === 'top' || raw.panelPosition === 'left' || raw.panelPosition === 'right') {
    base.panelPosition = raw.panelPosition;
  }
  if (raw.panelAlignment === 'center' || raw.panelAlignment === 'justify' || raw.panelAlignment === 'left' || raw.panelAlignment === 'right') {
    base.panelAlignment = raw.panelAlignment;
  }
  if (typeof raw.primarySidebarVisible === 'boolean') {
    base.primarySidebarVisible = raw.primarySidebarVisible;
  }
  if (typeof raw.panelVisible === 'boolean') base.panelVisible = raw.panelVisible;
  if (typeof raw.panelMaximized === 'boolean') base.panelMaximized = raw.panelMaximized;
  if (typeof raw.panelSize === 'number' && Number.isFinite(raw.panelSize)) {
    base.panelSize = Math.min(MAX_PANEL_SIZE, Math.max(MIN_PANEL_SIZE, raw.panelSize));
  }
  if (typeof raw.secondarySidebarVisible === 'boolean') {
    base.secondarySidebarVisible = raw.secondarySidebarVisible;
  }
  if (typeof raw.secondarySidebarWidth === 'number' && Number.isFinite(raw.secondarySidebarWidth)) {
    base.secondarySidebarWidth = Math.min(600, Math.max(150, raw.secondarySidebarWidth));
  }
  if (typeof raw.centeredLayout === 'boolean') base.centeredLayout = raw.centeredLayout;
  if (raw.density === 'compact' || raw.density === 'default') base.density = raw.density;
  if (raw.viewLocations && typeof raw.viewLocations === 'object') {
    for (const [id, value] of Object.entries(raw.viewLocations as Record<string, unknown>)) {
      if (value === 'primary' || value === 'secondary' || value === 'panel') {
        base.viewLocations[id] = value;
      }
    }
  }
  base.zenMode = false;
  return base;
}

function loadState(): WorkbenchLayoutState {
  if (typeof localStorage === 'undefined') return defaultState();
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    return sanitize(JSON.parse(raw));
  } catch {
    return defaultState();
  }
}

function saveState(state: WorkbenchLayoutState): void {
  if (typeof localStorage === 'undefined') return;
  try {
    const { zenMode: _zenMode, ...persisted } = state;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted));
  } catch {
    // ignore persistence failure
  }
}

function createWorkbenchLayoutStore() {
  const { subscribe, update, getState } = writable<WorkbenchLayoutState>(loadState());

  const mutate = (updater: (state: WorkbenchLayoutState) => WorkbenchLayoutState) => {
    update((current) => {
      const next = updater(current);
      saveState(next);
      return next;
    });
  };

  return {
    subscribe,
    getState,
    setPrimarySidebarVisible: (visible: boolean) =>
      mutate((state) => ({ ...state, primarySidebarVisible: visible })),
    togglePrimarySidebar: () =>
      mutate((state) => ({ ...state, primarySidebarVisible: !state.primarySidebarVisible })),
    setPanelVisible: (visible: boolean) => mutate((state) => ({ ...state, panelVisible: visible })),
    togglePanel: () => mutate((state) => ({ ...state, panelVisible: !state.panelVisible })),
    setPanelPosition: (position: PanelPosition) =>
      mutate((state) => ({
        ...state,
        panelPosition: position,
        panelMaximized: position === 'left' || position === 'right' ? false : state.panelMaximized,
      })),
    setPanelAlignment: (alignment: PanelAlignment) =>
      mutate((state) => ({ ...state, panelAlignment: alignment })),
    setPanelSize: (size: number) =>
      mutate((state) => ({
        ...state,
        panelSize: Math.min(MAX_PANEL_SIZE, Math.max(MIN_PANEL_SIZE, size)),
      })),
    togglePanelMaximized: () =>
      mutate((state) => ({ ...state, panelMaximized: !state.panelMaximized })),
    setSecondarySidebarVisible: (visible: boolean) =>
      mutate((state) => ({ ...state, secondarySidebarVisible: visible })),
    toggleSecondarySidebar: () =>
      mutate((state) => ({ ...state, secondarySidebarVisible: !state.secondarySidebarVisible })),
    setSecondarySidebarWidth: (width: number) =>
      mutate((state) => ({
        ...state,
        secondarySidebarWidth: Math.min(600, Math.max(150, width)),
      })),
    setZenMode: (enabled: boolean) => {
      update((state) => ({ ...state, zenMode: enabled }));
    },
    toggleZenMode: () => {
      update((state) => ({ ...state, zenMode: !state.zenMode }));
    },
    toggleCenteredLayout: () =>
      mutate((state) => ({ ...state, centeredLayout: !state.centeredLayout })),
    setDensity: (density: LayoutDensity) => mutate((state) => ({ ...state, density })),
    setViewLocation: (viewId: string, container: ViewContainer) =>
      mutate((state) => ({
        ...state,
        viewLocations: { ...state.viewLocations, [viewId]: container },
      })),
    resetViewLocations: () => mutate((state) => ({ ...state, viewLocations: {} })),
    getViewLocation: (viewId: string): ViewContainer =>
      getState().viewLocations[viewId] ?? 'primary',
    restoreDefaults: () =>
      mutate((state) => ({
        ...defaultState(),
        zenMode: state.zenMode,
        viewLocations: {},
      })),
  };
}

export const workbenchLayoutStore = createWorkbenchLayoutStore();
