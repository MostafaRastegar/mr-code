'use client';
import { getCurrentWindow, invoke } from '../lib/tauri';

import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import ActivityBar from './ActivityBar';
import Sidebar from './Sidebar';
import StatusBar from './StatusBar';
import ResizeHandle from './ResizeHandle';
import TitleBar from './TitleBar';
import LayoutGrid from './LayoutGrid';
import ToastContainer from './ToastContainer';
import RemoteDialog from './RemoteDialog';
import { settingsStore } from '../lib/settings-store';
import type { Settings } from '../lib/settings-schema';
import { settingsToExtensionConfig } from '../lib/vscode-settings';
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
import { disposeAgentController, ensureAgent, initializeAgent } from '../lib/agent/controller';
import { initializeEditorFileSync } from '../lib/editor-file-sync';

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
const AgentCenter = lazy(() => import('./AgentCenter'));

export default function AppShell() {
  const theme = useStoreSelector(settingsStore, (s) => s.theme.colorTheme);
  const colorCustomizations = useStoreSelector(
    settingsStore,
    (s) => s.workbench.colorCustomizations
  );
  const sideBarLocation = useStoreSelector(settingsStore, (s) => s.workbench.sideBarLocation);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const windowPrompt = useStoreValue(windowPromptStore);
  const localInputBox = useStoreValue(localInputBoxStore);
  const diff = useStoreValue(diffStore);
  const quickPick = useStoreValue(quickPickStore);
  const inputBox = useStoreValue(inputBoxStore);
  const appError = useStoreValue(appErrorStore);
  const phase = useStoreValue(startupPhase);
  const agentPrewarm = useStoreSelector(settingsStore, (s) => s.agent?.prewarm ?? true);
  const agentBinaryPath = useStoreSelector(settingsStore, (s) => s.agent?.binaryPath ?? '');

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
    void import('../lib/theme').then(({ applyColorThemeSelection }) =>
      applyColorThemeSelection(theme, colorCustomizations)
    );
  }, [theme, colorCustomizations]);

  useEffect(() => {
    const syncSettings = (settings: Settings) => {
      void invoke('sync_vscode_settings', {
        settings: settingsToExtensionConfig(settings),
      }).catch(() => {});
    };
    syncSettings(settingsStore.getState());
    return settingsStore.subscribe(syncSettings);
  }, []);

  useEffect(() => {
    void initializeAgent();
    if (!agentPrewarm || !rootPath) return;
    const timer = window.setTimeout(() => {
      void ensureAgent();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [rootPath, agentPrewarm, agentBinaryPath]);

  useEffect(() => {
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
      disposeAgentController();
      appShellController.destroy();
    };
  }, [appShellController]);

  const handleSidebarResize = useCallback(
    (delta: number) => appShellController.resizeSidebar(delta),
    [appShellController]
  );
  return (
    <main className={`app theme-${theme}`}>
      <TitleBar />
      <div className="layout">
        <ActivityBar
          sidebarVisible={shellState.sidebarVisible}
          onSidebarVisibleChange={(visible) =>
            setShellState((state) => ({ ...state, sidebarVisible: visible }))
          }
        />

        {shellState.sidebarVisible && sideBarLocation === 'left' && (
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
            <LayoutGrid />
          </div>
        </div>

        {shellState.sidebarVisible && sideBarLocation === 'right' && (
          <>
            <ResizeHandle
              direction="horizontal"
              onResize={(delta) => appShellController.resizeSidebar(-delta)}
            />
            <div
              className="sidebar-container sidebar-right"
              data-command-focus="sidebar"
              style={{ width: `${shellState.sidebarWidth}px` }}
            >
              <Sidebar />
            </div>
          </>
        )}
      </div>

      <StatusBar />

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
        {shellState.opencodeCenterVisible && (
          <AgentCenter
            visible
            initialTab={shellState.opencodeCenterTab}
            onClose={() =>
              appShellController.setOverlayVisibility('opencodeCenterVisible', false)
            }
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
