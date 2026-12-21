'use client';
import { getCurrentWindow } from '../lib/tauri';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import ActivityBar from './ActivityBar';
import Sidebar from './Sidebar';
import EditorArea from './EditorArea';
import PanelArea from './PanelArea';
import StatusBar from './StatusBar';
import ResizeHandle from './ResizeHandle';
import ToastContainer from './ToastContainer';
import WindowPromptModal from './WindowPromptModal';
import QuickPickModal from './QuickPickModal';
import InputBoxModal from './InputBoxModal';
import LocalInputBoxModal from './LocalInputBoxModal';
import DiffViewerOverlay from './DiffViewerOverlay';
import ErrorOverlay from './ErrorOverlay';
import { settingsStore } from '../lib/settings-store';
import '../lib/keybinding-manager';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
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
import { disposeAgentController } from '../lib/agent/controller';

import { startupPhase } from '../stores/startup';
import { startupController } from '../lib/startup/controller';
import { updateSplashVisibility } from '../lib/startup/splash';
import './AppShell.css';

const CommandPalette = lazy(() => import('./CommandPalette'));
const QuickOpen = lazy(() => import('./QuickOpen'));
const SymbolSearch = lazy(() => import('./SymbolSearch'));
const ResourceMetrics = lazy(() => import('./ResourceMetrics'));
const ExtensionGallery = lazy(() => import('./ExtensionGallery'));
const SettingsModal = lazy(() => import('./SettingsModal'));

function prefetchOverlays() {
  void Promise.all([
    import('./CommandPalette'),
    import('./QuickOpen'),
    import('./SymbolSearch'),
    import('./ResourceMetrics'),
    import('./ExtensionGallery'),
    import('./SettingsModal'),
  ]);
}

export default function AppShell() {
  const theme = useStoreSelector(settingsStore, (s) => s.theme.colorTheme);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const windowPrompt = useStoreValue(windowPromptStore);
  const localInputBox = useStoreValue(localInputBoxStore);
  const diff = useStoreValue(diffStore);
  const quickPick = useStoreValue(quickPickStore);
  const inputBox = useStoreValue(inputBoxStore);
  const appError = useStoreValue(appErrorStore);
  const phase = useStoreValue(startupPhase);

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
    startupController.markMounted();
    startupController.markShellReady();
    startupController.initializeSession();
    appShellController.initialize();

    const idle =
      typeof requestIdleCallback !== 'undefined'
        ? requestIdleCallback
        : (cb: () => void) => setTimeout(cb, 100);
    idle(() => prefetchOverlays());

    const handleWindowError = (event: ErrorEvent) => {
      if (
        event.message?.includes('ResizeObserver loop completed with undelivered notifications') ||
        event.message?.includes('ResizeObserver loop limit exceeded')
      ) {
        return;
      }
      setAppError(event.error ?? new Error(event.message));
    };
    const handleUnhandledRejection = (event: PromiseRejectionEvent) => {
      const message = event.reason?.message ?? event.reason;
      if (
        typeof message === 'string' &&
        (message.includes('ResizeObserver loop completed with undelivered notifications') ||
          message.includes('ResizeObserver loop limit exceeded'))
      ) {
        return;
      }
      setAppError(event.reason);
    };

    window.addEventListener('error', handleWindowError);
    window.addEventListener('unhandledrejection', handleUnhandledRejection);

    return () => {
      window.removeEventListener('error', handleWindowError);
      window.removeEventListener('unhandledrejection', handleUnhandledRejection);
      disposeAgentController();
      appShellController.destroy();
    };
  }, [appShellController]);

  const handleSidebarResize = useCallback(
    (delta: number) => appShellController.resizeSidebar(delta),
    [appShellController]
  );
  const handlePanelResize = useCallback(
    (delta: number) => appShellController.resizePanel(delta),
    [appShellController]
  );

  return (
    <main className={`app theme-${theme}`}>
      <div className="layout">
        <ActivityBar
          sidebarVisible={shellState.sidebarVisible}
          onSidebarVisibleChange={(visible) =>
            setShellState((state) => ({ ...state, sidebarVisible: visible }))
          }
        />

        {shellState.sidebarVisible && (
          <>
            <div
              className="sidebar-container"
              data-command-focus="sidebar"
              style={{ width: `${shellState.sidebarWidth}px` }}
            >
              <Sidebar />
            </div>
            <ResizeHandle direction="horizontal" onResize={handleSidebarResize} />
          </>
        )}

        <div className="main-content">
          <div className="editor-container" data-command-focus="editor">
            <EditorArea />
          </div>

          {shellState.panelVisible && (
            <>
              <ResizeHandle direction="vertical" onResize={handlePanelResize} />
              <div
                className="panel-container"
                data-command-focus="panel"
                style={{ height: `${shellState.panelHeight}px` }}
              >
                <PanelArea />
              </div>
            </>
          )}
        </div>
      </div>

      <StatusBar />

      <ToastContainer />

      {windowPrompt && <WindowPromptModal prompt={windowPrompt} />}
      {quickPick && <QuickPickModal request={quickPick} />}
      {inputBox && <InputBoxModal request={inputBox} />}
      {localInputBox && <LocalInputBoxModal request={localInputBox} />}
      {diff && <DiffViewerOverlay />}
      {appError && <ErrorOverlay error={appError} />}

      <Suspense fallback={null}>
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
      </Suspense>
    </main>
  );
}
