'use client';
import { getCurrentWindow, invoke } from '../lib/tauri';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { IconX } from '@tabler/icons-react';
import ActivityBar from './ActivityBar';
import Sidebar from './Sidebar';
import SecondarySidebar, { VIEW_DRAG_MIME } from './SecondarySidebar';
import StatusBar from './StatusBar';
import ResizeHandle from './ResizeHandle';
import TitleBar from './TitleBar';
import LayoutGrid from './LayoutGrid';
import PanelArea from './PanelArea';
import ToastContainer from './ToastContainer';
import RemoteDialog from './RemoteDialog';
import { settingsStore } from '../lib/settings-store';
import { initializeSettingsSync, disposeSettingsSync } from '../lib/settings-sync';
import '../lib/keybinding-manager';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { useIsMobileViewport } from '../lib/use-viewport';
import { WindowEventName } from '../lib/contracts/events';
import {
  windowPromptStore,
  localInputBoxStore,
} from '../stores/windowPrompt';
import { diffStore } from '../stores/diffViewer';
import { quickPickStore } from '../stores/quickPick';
import { inputBoxStore } from '../stores/inputBox';
import { appErrorStore, setAppError } from '../stores/appError';
import {
  createAppShellController,
  createDefaultAppShellState,
  type AppShellState,
} from '../lib/app-shell/controller';
import { workspaceStore } from '../stores/workspace';
import { initializeEditorFileSync } from '../lib/editor-file-sync';
import { initializeExtensionEditorSync } from '../lib/extension-editor-sync';
import { initializeExtensionDiagnosticsSync } from '../lib/extension-diagnostics-sync';
import { initializeEditorSessionPersistence } from '../lib/editor-session-persistence';
import { workbenchLayoutStore } from '../stores/workbench-layout';
import { viewDescriptor } from '../lib/view-locations';

import { startupPhase } from '../stores/startup';
import { startupController } from '../lib/startup/controller';
import { updateSplashVisibility } from '../lib/startup/splash';
import { initializeZoom } from '../lib/zoom';
import './AppShell.css';

const CommandPalette = lazy(() => import('./CommandPalette'));
const QuickOpen = lazy(() => import('./QuickOpen'));
const SymbolSearch = lazy(() => import('./SymbolSearch'));
const ResourceMetrics = lazy(() => import('./ResourceMetrics'));
const ExtensionGallery = lazy(() => import('./ExtensionGallery'));
const SettingsModal = lazy(() => import('./SettingsModal'));
const WindowPromptModal = lazy(() => import('./WindowPromptModal'));
const QuickPickModal = lazy(() => import('./QuickPickModal'));
const InputBoxModal = lazy(() => import('./InputBoxModal'));
const LocalInputBoxModal = lazy(() => import('./LocalInputBoxModal'));
const DiffViewerOverlay = lazy(() => import('./DiffViewerOverlay'));
const ErrorOverlay = lazy(() => import('./ErrorOverlay'));
const ExtensionWebviewPanels = lazy(() => import('./ExtensionWebviewPanels'));
const ProgressOverlay = lazy(() => import('./ProgressOverlay'));

export default function AppShell() {
  const theme = useStoreSelector(settingsStore, (s) => s.theme.colorTheme);
  const colorCustomizations = useStoreSelector(
    settingsStore,
    (s) => s.workbench.colorCustomizations
  );
  const sideBarLocation = useStoreSelector(settingsStore, (s) => s.workbench.sideBarLocation);
  const activityBarLocation = useStoreSelector(
    settingsStore,
    (s) => s.workbench.activityBarLocation
  );
  const density = useStoreSelector(settingsStore, (s) => s.window.density);
  const secondaryDefaultVisibility = useStoreSelector(
    settingsStore,
    (s) => s.workbench.secondarySideBarDefaultVisibility
  );
  const centeredLayoutFixedWidth = useStoreSelector(
    settingsStore,
    (s) => s.workbench.centeredLayoutFixedWidth
  );
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const windowPrompt = useStoreValue(windowPromptStore);
  const localInputBox = useStoreValue(localInputBoxStore);
  const diff = useStoreValue(diffStore);
  const quickPick = useStoreValue(quickPickStore);
  const inputBox = useStoreValue(inputBoxStore);
  const appError = useStoreValue(appErrorStore);
  const phase = useStoreValue(startupPhase);
  const wb = useStoreValue(workbenchLayoutStore);
  const isMobile = useIsMobileViewport();

  const [shellState, setShellState] = useState<AppShellState>(createDefaultAppShellState);
  const shellStateRef = useRef(shellState);
  shellStateRef.current = shellState;

  const controllerRef = useRef<ReturnType<typeof createAppShellController> | null>(null);
  if (!controllerRef.current) {
    controllerRef.current = createAppShellController({
      getState: () => shellStateRef.current,
      setState: (nextState) => {
        shellStateRef.current = nextState;
        setShellState(nextState);
      },
    });
  }
  const appShellController = controllerRef.current;

  useEffect(() => {
    updateSplashVisibility(phase);
  }, [phase]);

  useEffect(() => {
    if (rootPath) {
      const folderName = rootPath.split('/').pop() || rootPath.split('\\').pop() || rootPath;
      const title = `${folderName} - MRCode`;
      document.title = title;
      try {
        getCurrentWindow().setTitle(title).catch(() => {});
      } catch {
        // Not running in Tauri context (e.g. browser dev, webview race)
      }
    } else {
      document.title = 'MRCode';
      try {
        getCurrentWindow().setTitle('MRCode').catch(() => {});
      } catch {
        // Not running in Tauri context
      }
    }
  }, [rootPath]);

  useEffect(() => {
    if (secondaryDefaultVisibility === 'visible') {
      workbenchLayoutStore.setSecondarySidebarVisible(true);
    }
  }, [secondaryDefaultVisibility]);

  useEffect(() => {
    if (!wb.zenMode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        workbenchLayoutStore.setZenMode(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [wb.zenMode]);

  useEffect(() => {
    const disposeZoom = initializeZoom();
    return disposeZoom;
  }, []);

  useEffect(() => {
    void import('../lib/extension-contributions').then(({ initializeExtensionLanguages }) =>
      initializeExtensionLanguages()
    );
  }, []);

  useEffect(() => {
    const dispose = initializeEditorFileSync();
    return () => dispose();
  }, []);

  useEffect(() => {
    const dispose = initializeExtensionEditorSync();
    return () => dispose();
  }, []);

  useEffect(() => {
    const dispose = initializeExtensionDiagnosticsSync();
    return () => dispose();
  }, []);

  useEffect(() => {
    let dispose: (() => void) | undefined;
    void import('../lib/debug-events').then(({ initializeDebugEvents }) =>
      initializeDebugEvents().then((disposer) => {
        dispose = disposer;
      })
    );
    return () => dispose?.();
  }, []);

  useEffect(() => {
    void import('../lib/theme').then(({ applyColorThemeSelection }) =>
      applyColorThemeSelection(theme, colorCustomizations)
    );
  }, [theme, colorCustomizations]);

  useEffect(() => {
    void initializeSettingsSync();
    return () => disposeSettingsSync();
  }, []);

  useEffect(() => {
    if (!isMobile) return;
    const handleCloseMobileOverlays = () => {
      if (workbenchLayoutStore.getState().primarySidebarVisible) {
        workbenchLayoutStore.setPrimarySidebarVisible(false);
      }
      if (workbenchLayoutStore.getState().secondarySidebarVisible) {
        workbenchLayoutStore.setSecondarySidebarVisible(false);
      }
    };
    window.addEventListener(WindowEventName.closeMobileOverlays, handleCloseMobileOverlays);
    return () =>
      window.removeEventListener(WindowEventName.closeMobileOverlays, handleCloseMobileOverlays);
  }, [isMobile]);

  useEffect(() => {
    const disposeEditorSession = initializeEditorSessionPersistence();
    const phase = startupPhase.getState();
    if (phase === 'Booting' || phase === 'Mounted' || phase === 'ShellReady') {
      startupController.markMounted();
      startupController.markShellReady();
      startupController.initializeSession();
    }
    appShellController.initialize();

    const isIgnorableError = (error: unknown): boolean => {
      const candidate = error as { name?: unknown; message?: unknown } | null;
      const name = typeof candidate?.name === 'string' ? candidate.name : '';
      const message =
        typeof candidate?.message === 'string'
          ? candidate.message
          : typeof error === 'string'
            ? error
            : '';
      if (name === 'Canceled' || name === 'CancellationError') return true;
      if (message === 'Canceled' || message.startsWith('Canceled\n')) return true;
      if (
        message.includes('ResizeObserver loop completed with undelivered notifications') ||
        message.includes('ResizeObserver loop limit exceeded')
      ) {
        return true;
      }
      return false;
    };

    const handleWindowError = (event: ErrorEvent) => {
      if (isIgnorableError(event.error) || isIgnorableError(event.message)) {
        event.preventDefault();
        return;
      }
      setAppError(event.error ?? new Error(event.message));
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      if (isIgnorableError(event.reason)) {
        event.preventDefault();
        return;
      }
      setAppError(event.reason);
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      disposeEditorSession();
      appShellController.destroy();
    };
  }, [appShellController]);

  const handleSidebarResize = useCallback(
    (delta: number) => appShellController.resizeSidebar(delta),
    [appShellController]
  );

  const zen = wb.zenMode;
  const showActivityBar = !zen && (isMobile || activityBarLocation !== 'hidden');
  const activityBarPosition = isMobile
    ? 'bottom'
    : activityBarLocation === 'top' || activityBarLocation === 'bottom'
      ? activityBarLocation
      : sideBarLocation === 'right'
        ? 'right'
        : 'left';
  const activityBarOrientation = isMobile
    ? 'horizontal'
    : activityBarPosition === 'top' || activityBarPosition === 'bottom'
      ? 'horizontal'
      : 'vertical';
  const activityBar = showActivityBar ? (
    <ActivityBar
      sidebarVisible={wb.primarySidebarVisible}
      onSidebarVisibleChange={(visible) =>
        workbenchLayoutStore.setPrimarySidebarVisible(visible)
      }
      orientation={activityBarOrientation}
      position={activityBarPosition}
    />
  ) : null;

  const primaryVisible = !zen && wb.primarySidebarVisible;
  const secondaryVisible = !zen && wb.secondarySidebarVisible;
  const panelVisible = !zen && wb.panelVisible;
  const panelHorizontal = wb.panelPosition === 'left' || wb.panelPosition === 'right';
  const panelMaximized = panelVisible && wb.panelMaximized;

  type GridColKey = 'activity' | 'primary' | 'editor' | 'secondary' | 'panel';
  const columns: Array<{ key: GridColKey; width: string }> = [];
  if (secondaryVisible && sideBarLocation === 'right') {
    columns.push({ key: 'secondary', width: `${wb.secondarySidebarWidth}px` });
  }
  if (showActivityBar && activityBarPosition === 'left') {
    columns.push({ key: 'activity', width: 'auto' });
  }
  if (primaryVisible && sideBarLocation === 'left') {
    columns.push({ key: 'primary', width: `${shellState.sidebarWidth}px` });
  }
  if (panelVisible && panelHorizontal && wb.panelPosition === 'left') {
    columns.push({ key: 'panel', width: panelMaximized ? '1fr' : `${wb.panelSize}px` });
  }
  if (!(panelMaximized && panelHorizontal)) {
    columns.push({ key: 'editor', width: '1fr' });
  }
  if (panelVisible && panelHorizontal && wb.panelPosition === 'right') {
    columns.push({ key: 'panel', width: panelMaximized ? '1fr' : `${wb.panelSize}px` });
  }
  if (primaryVisible && sideBarLocation === 'right') {
    columns.push({ key: 'primary', width: `${shellState.sidebarWidth}px` });
  }
  if (secondaryVisible && sideBarLocation === 'left') {
    columns.push({ key: 'secondary', width: `${wb.secondarySidebarWidth}px` });
  }
  if (showActivityBar && activityBarPosition === 'right') {
    columns.push({ key: 'activity', width: 'auto' });
  }

  const panelVertical = panelVisible && !panelHorizontal;
  const effectiveAlignment = panelMaximized ? 'center' : wb.panelAlignment;
  const verticalPanelTop = panelVertical && wb.panelPosition === 'top';
  let rowTemplate = '1fr';
  let panelRow = 1;
  let editorRow = 1;
  if (panelVertical && !panelMaximized) {
    if (verticalPanelTop) {
      rowTemplate = `${wb.panelSize}px 1fr`;
      panelRow = 1;
      editorRow = 2;
    } else {
      rowTemplate = `1fr ${wb.panelSize}px`;
      panelRow = 2;
      editorRow = 1;
    }
  }

  const colTemplate = columns.map((column) => column.width).join(' ');
  const colIndex = (key: GridColKey): number =>
    columns.findIndex((column) => column.key === key) + 1;
  const editorCol = colIndex('editor');
  const panelCol = colIndex('panel');
  const totalCols = columns.length;

  const gridStyle = {
    gridTemplateColumns: colTemplate,
    gridTemplateRows: rowTemplate,
  } as React.CSSProperties;

  let panelSpanStart = editorCol > 0 ? editorCol : panelCol;
  let panelSpanEnd = panelSpanStart;
  let panelGridRow: string | number = 1;
  if (panelVisible && !panelHorizontal) {
    panelGridRow = panelMaximized ? '1 / -1' : panelRow;
    if (effectiveAlignment === 'justify') {
      panelSpanStart = 1;
      panelSpanEnd = totalCols;
    } else if (effectiveAlignment === 'left') {
      panelSpanStart = 1;
      panelSpanEnd = editorCol;
    } else if (effectiveAlignment === 'right') {
      panelSpanStart = editorCol;
      panelSpanEnd = totalCols;
    } else {
      panelSpanStart = editorCol;
      panelSpanEnd = editorCol;
    }
  } else if (panelVisible && panelHorizontal) {
    panelSpanStart = panelCol;
    panelSpanEnd = panelCol;
    panelGridRow = '1 / -1';
  }

  const isColumnCoveredByPanel = (columnIndex: number, key: GridColKey): boolean => {
    if (!panelVisible) return false;
    if (panelHorizontal) return key === 'panel';
    if (panelMaximized) return key === 'editor';
    return columnIndex >= panelSpanStart && columnIndex <= panelSpanEnd;
  };

  const cellRow = (columnIndex: number, key: GridColKey): string | number => {
    if (key === 'panel') return panelGridRow;
    if (isColumnCoveredByPanel(columnIndex, key)) return editorRow;
    if (panelVertical && !panelMaximized) return '1 / -1';
    return 1;
  };

  const panelHandleClass = panelHorizontal
    ? wb.panelPosition === 'left'
      ? 'region-resize-right'
      : 'region-resize-left'
    : wb.panelPosition === 'bottom'
      ? 'region-resize-top'
      : 'region-resize-bottom';

  const renderPanelRegion = (style: React.CSSProperties) => (
    <div
      className={`grid-cell panel-region panel-position-${wb.panelPosition}${
        panelMaximized ? ' panel-maximized' : ''
      }`}
      style={panelVisible ? style : { display: 'none' }}
    >
      {panelVisible && !panelMaximized && (
        <div className={`region-resize ${panelHandleClass}`}>
          <ResizeHandle
            direction={panelHorizontal ? 'horizontal' : 'vertical'}
            onResize={panelResize}
          />
        </div>
      )}
      <PanelArea />
    </div>
  );

  const panelResize = (delta: number) => {
    const current = workbenchLayoutStore.getState().panelSize;
    if (wb.panelPosition === 'bottom') workbenchLayoutStore.setPanelSize(current - delta);
    else if (wb.panelPosition === 'top') workbenchLayoutStore.setPanelSize(current + delta);
    else if (wb.panelPosition === 'left') workbenchLayoutStore.setPanelSize(current + delta);
    else workbenchLayoutStore.setPanelSize(current - delta);
  };

  const handlePrimaryDrop = (event: React.DragEvent) => {
    const viewId = event.dataTransfer.getData(VIEW_DRAG_MIME);
    if (!viewId) return;
    const descriptor = viewDescriptor(viewId);
    if (!descriptor || descriptor.kind !== 'sidebar') return;
    event.preventDefault();
    workbenchLayoutStore.setViewLocation(viewId, 'primary');
  };

  const overlays = (
    <>
      <ToastContainer />
      <RemoteDialog />

      <Suspense fallback={null}>
        {windowPrompt && <WindowPromptModal prompt={windowPrompt} />}
        {quickPick && <QuickPickModal request={quickPick} />}
        {inputBox && <InputBoxModal request={inputBox} />}
        {localInputBox && <LocalInputBoxModal request={localInputBox} />}
        {diff && <DiffViewerOverlay />}
        {appError && <ErrorOverlay error={appError} />}

        {shellState.commandPaletteVisible && (
          <CommandPalette
            visible
            onClose={() =>
              appShellController.setOverlayVisibility('commandPaletteVisible', false)
            }
          />
        )}
        {shellState.quickOpenVisible && (
          <QuickOpen
            visible
            onClose={() => appShellController.setOverlayVisibility('quickOpenVisible', false)}
          />
        )}
        {shellState.symbolSearchVisible && (
          <SymbolSearch
            visible
            onClose={() => appShellController.setOverlayVisibility('symbolSearchVisible', false)}
          />
        )}
        {shellState.galleryVisible && (
          <ExtensionGallery
            visible
            onClose={() => appShellController.setOverlayVisibility('galleryVisible', false)}
          />
        )}
        {shellState.settingsVisible && (
          <SettingsModal
            visible
            onClose={() => appShellController.setOverlayVisibility('settingsVisible', false)}
          />
        )}
        {shellState.metricsVisible && (
          <ResourceMetrics
            visible
            onVisibleChange={(visible) =>
              appShellController.setOverlayVisibility('metricsVisible', visible)
            }
          />
        )}
        <ExtensionWebviewPanels />
        <ProgressOverlay />
      </Suspense>
    </>
  );

  if (isMobile) {
    const closeMobileDrawers = () => {
      if (workbenchLayoutStore.getState().primarySidebarVisible) {
        workbenchLayoutStore.setPrimarySidebarVisible(false);
      }
      if (workbenchLayoutStore.getState().secondarySidebarVisible) {
        workbenchLayoutStore.setSecondarySidebarVisible(false);
      }
    };
    const editorHiddenByPanel = panelVisible && panelMaximized;
    return (
      <main
        className={`app theme-${theme} mobile-mode${
          density === 'compact' ? ' density-compact' : ''
        }${zen ? ' zen-mode' : ''}`}
      >
        {!zen && <TitleBar />}
        <div className="mobile-workbench">
          <div
            className="mobile-editor-region"
            style={editorHiddenByPanel ? { display: 'none' } : undefined}
          >
            <div className="editor-container" data-command-focus="editor">
              <LayoutGrid />
            </div>
          </div>

          <div
            className={`mobile-panel-region${panelMaximized ? ' panel-maximized' : ''}`}
            style={
              !panelVisible
                ? { display: 'none' }
                : panelMaximized
                  ? undefined
                  : { height: `min(${wb.panelSize}px, 38dvh)` }
            }
          >
            <PanelArea />
          </div>

          {(primaryVisible || secondaryVisible) && (
            <div className="mobile-drawer-backdrop" onClick={closeMobileDrawers} />
          )}

          {primaryVisible && (
            <aside
              className={`mobile-drawer mobile-primary-drawer ${
                sideBarLocation === 'right' ? 'right' : 'left'
              }`}
              aria-label="Primary sidebar"
            >
              <div
                className={`sidebar-container${sideBarLocation === 'right' ? ' sidebar-right' : ''}`}
                data-command-focus="sidebar"
              >
                <Sidebar />
              </div>
            </aside>
          )}

          {secondaryVisible && (
            <aside
              className={`mobile-drawer mobile-secondary-drawer ${
                sideBarLocation === 'right' ? 'left' : 'right'
              }`}
              aria-label="Secondary sidebar"
            >
              <button
                type="button"
                className="mobile-drawer-close"
                aria-label="Close secondary sidebar"
                onClick={closeMobileDrawers}
              >
                <IconX size={16} />
              </button>
              <SecondarySidebar />
            </aside>
          )}
        </div>
        {!zen && <StatusBar />}
        {showActivityBar && activityBar}
        {overlays}
      </main>
    );
  }

  return (
    <main
      className={`app theme-${theme}${density === 'compact' ? ' density-compact' : ''}${
        zen ? ' zen-mode' : ''
      }`}
    >
      {!zen && <TitleBar />}
      {activityBarPosition === 'top' && activityBar}
      <div className="layout workbench-grid" style={gridStyle}>
        {showActivityBar && activityBarPosition === 'left' && (
          <div
            className="grid-cell grid-activity"
            style={{ gridColumn: colIndex('activity'), gridRow: cellRow(colIndex('activity'), 'activity') }}
          >
            {activityBar}
          </div>
        )}

        {primaryVisible && sideBarLocation === 'left' && (
          <div
            className="grid-cell grid-primary"
            style={{ gridColumn: colIndex('primary'), gridRow: cellRow(colIndex('primary'), 'primary') }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(VIEW_DRAG_MIME)) event.preventDefault();
            }}
            onDrop={handlePrimaryDrop}
          >
            <div className="sidebar-container" data-command-focus="sidebar">
              <Sidebar />
            </div>
            <div className="region-resize region-resize-right">
              <ResizeHandle direction="horizontal" onResize={handleSidebarResize} />
            </div>
          </div>
        )}

        {!panelMaximized && editorCol > 0 && (
          <div
            className={`grid-cell editor-container${
              wb.centeredLayout ? ' centered-layout' : ''
            }${wb.centeredLayout && centeredLayoutFixedWidth ? ' centered-layout-fixed' : ''}`}
            data-command-focus="editor"
            style={{ gridColumn: editorCol, gridRow: editorRow }}
          >
            <LayoutGrid />
          </div>
        )}

        {renderPanelRegion({
          gridColumn: `${panelSpanStart} / ${panelSpanEnd + 1}`,
          gridRow: panelGridRow,
        })}

        {primaryVisible && sideBarLocation === 'right' && (
          <div
            className="grid-cell grid-primary"
            style={{ gridColumn: colIndex('primary'), gridRow: cellRow(colIndex('primary'), 'primary') }}
            onDragOver={(event) => {
              if (event.dataTransfer.types.includes(VIEW_DRAG_MIME)) event.preventDefault();
            }}
            onDrop={handlePrimaryDrop}
          >
            <div className="region-resize region-resize-left">
              <ResizeHandle
                direction="horizontal"
                onResize={(delta) => appShellController.resizeSidebar(-delta)}
              />
            </div>
            <div className="sidebar-container sidebar-right" data-command-focus="sidebar">
              <Sidebar />
            </div>
          </div>
        )}

        {secondaryVisible && sideBarLocation === 'left' && (
          <div
            className="grid-cell grid-secondary"
            style={{ gridColumn: colIndex('secondary'), gridRow: cellRow(colIndex('secondary'), 'secondary') }}
          >
            <div className="region-resize region-resize-left">
              <ResizeHandle
                direction="horizontal"
                onResize={(delta) => {
                  const current = workbenchLayoutStore.getState().secondarySidebarWidth;
                  workbenchLayoutStore.setSecondarySidebarWidth(current - delta);
                }}
              />
            </div>
            <SecondarySidebar />
          </div>
        )}
        {secondaryVisible && sideBarLocation === 'right' && (
          <div
            className="grid-cell grid-secondary"
            style={{ gridColumn: colIndex('secondary'), gridRow: cellRow(colIndex('secondary'), 'secondary') }}
          >
            <SecondarySidebar />
            <div className="region-resize region-resize-right">
              <ResizeHandle
                direction="horizontal"
                onResize={(delta) => {
                  const current = workbenchLayoutStore.getState().secondarySidebarWidth;
                  workbenchLayoutStore.setSecondarySidebarWidth(current + delta);
                }}
              />
            </div>
          </div>
        )}

        {showActivityBar && activityBarPosition === 'right' && (
          <div
            className="grid-cell grid-activity"
            style={{ gridColumn: colIndex('activity'), gridRow: cellRow(colIndex('activity'), 'activity') }}
          >
            {activityBar}
          </div>
        )}
      </div>
      {activityBarPosition === 'bottom' && activityBar}

      {!zen && <StatusBar />}
      {overlays}
    </main>
  );
}
