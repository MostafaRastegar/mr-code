'use client';

import { useEffect, useRef, useState } from 'react';
import { IconCheck, IconCopy, IconFilePlus, IconFolder, IconLayout, IconMinus, IconSquare, IconWindowMaximize, IconX } from '@tabler/icons-react';
import { getCurrentWindow, isTauriRuntime } from '../lib/tauri';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { layoutStore } from '../stores/layout';
import { workbenchLayoutStore } from '../stores/workbench-layout';
import { settingsStore } from '../lib/settings-store';
import { executeCommand } from '../lib/command-dispatcher';
import './TitleBar.css';

const RESIZE_DIRECTIONS: Array<[string, string]> = [
  ['n', 'North'],
  ['s', 'South'],
  ['e', 'East'],
  ['w', 'West'],
  ['ne', 'NorthEast'],
  ['nw', 'NorthWest'],
  ['se', 'SouthEast'],
  ['sw', 'SouthWest'],
];

export default function TitleBar() {
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const wb = useStoreValue(workbenchLayoutStore);
  const sideBarLocation = useStoreSelector(settingsStore, (s) => s.workbench.sideBarLocation);
  const activityBarLocation = useStoreSelector(
    settingsStore,
    (s) => s.workbench.activityBarLocation
  );
  const activityBarCompact = useStoreSelector(
    settingsStore,
    (s) => s.workbench.activityBarCompact
  );
  const density = useStoreSelector(settingsStore, (s) => s.window.density);
  const [maximized, setMaximized] = useState(false);
  const [tauriRuntime, setTauriRuntime] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const projectName = rootPath ? rootPath.split(/[\\/]/).filter(Boolean).pop() || rootPath : 'No Project';

  useEffect(() => {
    setTauriRuntime(isTauriRuntime());
    if (!isTauriRuntime()) return;
    const win = getCurrentWindow();
    let disposed = false;
    let unlisten: (() => void) | null = null;
    void win.isMaximized().then((value) => {
      if (!disposed) setMaximized(value);
    }).catch(() => {});
    void win.onResized(() => {
      void win.isMaximized().then((value) => {
        if (!disposed) setMaximized(value);
      }).catch(() => {});
    }).then((fn) => {
      if (disposed) fn();
      else unlisten = fn;
    }).catch(() => {});
    return () => {
      disposed = true;
      unlisten?.();
    };
  }, []);

  useEffect(() => {
    const win = getCurrentWindow() as unknown as {
      isFullscreen?: () => Promise<boolean>;
    };
    let disposed = false;
    if (win.isFullscreen) {
      void win
        .isFullscreen()
        .then((value) => {
          if (!disposed) setFullscreen(value);
        })
        .catch(() => {});
    }
    const handleFullscreenChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', handleFullscreenChange);
    return () => {
      disposed = true;
      document.removeEventListener('fullscreenchange', handleFullscreenChange);
    };
  }, [tauriRuntime]);

  useEffect(() => {
    if (!menuOpen) return;
    const handlePointerDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (menuRef.current && target && !menuRef.current.contains(target)) {
        setMenuOpen(false);
      }
    };
    const handleKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setMenuOpen(false);
    };
    window.addEventListener('mousedown', handlePointerDown);
    window.addEventListener('keydown', handleKey);
    return () => {
      window.removeEventListener('mousedown', handlePointerDown);
      window.removeEventListener('keydown', handleKey);
    };
  }, [menuOpen]);

  function updateWorkbench(
    key: 'sideBarLocation' | 'activityBarLocation' | 'activityBarCompact',
    value: 'left' | 'right' | 'default' | 'top' | 'bottom' | 'hidden' | boolean
  ) {
    settingsStore.update((current) => ({
      ...current,
      workbench: { ...current.workbench, [key]: value },
    }));
  }

  function updateDensity(value: 'default' | 'compact') {
    settingsStore.update((current) => ({
      ...current,
      window: { ...current.window, density: value },
    }));
  }

  function toggleFullScreen() {
    const win = getCurrentWindow() as unknown as {
      setFullscreen?: (value: boolean) => Promise<void>;
      isFullscreen?: () => Promise<boolean>;
    };
    const next = !fullscreen;
    if (!win.setFullscreen) {
      setFullscreen(next);
      if (next) {
        void document.documentElement.requestFullscreen?.().catch(() => {});
      } else {
        void document.exitFullscreen?.().catch(() => {});
      }
      return;
    }
    void win
      .setFullscreen(next)
      .then(() => setFullscreen(next))
      .catch(() => {
        setFullscreen(next);
      });
  }

  function restoreDefaults() {
    workbenchLayoutStore.restoreDefaults();
    settingsStore.update((current) => ({
      ...current,
      window: { ...current.window, density: 'default' },
      workbench: {
        ...current.workbench,
        sideBarLocation: 'left',
        activityBarLocation: 'default',
        activityBarCompact: false,
      },
    }));
    setMenuOpen(false);
  }

  const handleMouseDown = (event: React.MouseEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !isTauriRuntime()) return;
    if (event.detail === 2) {
      void getCurrentWindow().toggleMaximize();
      return;
    }
    void getCurrentWindow().startDragging();
  };

  const handleResize = (direction: string) => (event: React.MouseEvent) => {
    if (event.button !== 0 || !isTauriRuntime()) return;
    event.preventDefault();
    event.stopPropagation();
    void getCurrentWindow().startResizeDragging(
      direction as Parameters<ReturnType<typeof getCurrentWindow>['startResizeDragging']>[0]
    );
  };

  return (
    <>
      <div className="titlebar">
        <div className="titlebar-drag" onMouseDown={handleMouseDown}>
          <span className="titlebar-project" title={rootPath || 'No Project'}>
            <IconFolder size={13} />
            <span>{projectName}</span>
          </span>
        </div>
        <div className="titlebar-actions">
          <button
            title="New Text File (Ctrl+N)"
            aria-label="New Text File"
            onClick={() => void executeCommand('workbench.action.files.newUntitledFile')}
          >
            <IconFilePlus size={14} />
          </button>
          <button
            title="New Window (Ctrl+Shift+N)"
            aria-label="New Window"
            onClick={() => void executeCommand('workbench.action.newWindow')}
          >
            <IconWindowMaximize size={14} />
          </button>
        </div>
        <div className="titlebar-layouts">
          <button title="Single column layout" onClick={() => layoutStore.applyPreset('single')}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="2" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.1" /></svg>
          </button>
          <button title="Two columns layout" onClick={() => layoutStore.applyPreset('two')}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="2" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.1" /><line x1="7" y1="2" x2="7" y2="12" stroke="currentColor" strokeWidth="1.1" /></svg>
          </button>
          <button title="Three columns layout" onClick={() => layoutStore.applyPreset('three')}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="2" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.1" /><line x1="5.2" y1="2" x2="5.2" y2="12" stroke="currentColor" strokeWidth="1.1" /><line x1="8.8" y1="2" x2="8.8" y2="12" stroke="currentColor" strokeWidth="1.1" /></svg>
          </button>
          <button title="Split editor right" onClick={() => layoutStore.splitActiveEditor()}>
            <svg width="14" height="14" viewBox="0 0 14 14" fill="none"><rect x="1.5" y="2" width="11" height="10" rx="1.5" stroke="currentColor" strokeWidth="1.1" /><line x1="7" y1="2" x2="7" y2="12" stroke="currentColor" strokeWidth="1.1" strokeDasharray="1.6 1.4" /></svg>
          </button>
          <div className="titlebar-customize" ref={menuRef}>
            <button
              title="Customize Layout"
              aria-label="Customize Layout"
              aria-expanded={menuOpen}
              aria-haspopup="menu"
              onClick={() => setMenuOpen((open) => !open)}
            >
              <IconLayout size={14} />
            </button>
            {menuOpen && (
              <div className="customize-layout-menu" role="menu" aria-label="Customize Layout">
                <div className="customize-layout-section">
                  <div className="customize-layout-title">Visibility</div>
                  <button
                    className={`customize-layout-item${wb.primarySidebarVisible ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={wb.primarySidebarVisible}
                    onClick={() => workbenchLayoutStore.togglePrimarySidebar()}
                  >
                    <span className="customize-layout-check">
                      {wb.primarySidebarVisible && <IconCheck size={13} />}
                    </span>
                    Primary Side Bar
                  </button>
                  <button
                    className={`customize-layout-item${wb.secondarySidebarVisible ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={wb.secondarySidebarVisible}
                    onClick={() => workbenchLayoutStore.toggleSecondarySidebar()}
                  >
                    <span className="customize-layout-check">
                      {wb.secondarySidebarVisible && <IconCheck size={13} />}
                    </span>
                    Secondary Side Bar
                  </button>
                  <button
                    className={`customize-layout-item${wb.panelVisible ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={wb.panelVisible}
                    onClick={() => workbenchLayoutStore.togglePanel()}
                  >
                    <span className="customize-layout-check">
                      {wb.panelVisible && <IconCheck size={13} />}
                    </span>
                    Panel
                  </button>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Panel Position</div>
                  <div className="customize-layout-options" role="group" aria-label="Panel Position">
                    {(['bottom', 'top', 'left', 'right'] as const).map((position) => (
                      <button
                        key={position}
                        className={`customize-layout-option${
                          wb.panelPosition === position && wb.panelVisible ? ' active' : ''
                        }`}
                        onClick={() => {
                          workbenchLayoutStore.setPanelVisible(true);
                          workbenchLayoutStore.setPanelPosition(position);
                        }}
                      >
                        {position[0].toUpperCase() + position.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Panel Alignment</div>
                  <div className="customize-layout-options" role="group" aria-label="Panel Alignment">
                    {(['center', 'justify', 'left', 'right'] as const).map((alignment) => (
                      <button
                        key={alignment}
                        className={`customize-layout-option${
                          wb.panelAlignment === alignment ? ' active' : ''
                        }`}
                        onClick={() => workbenchLayoutStore.setPanelAlignment(alignment)}
                      >
                        {alignment[0].toUpperCase() + alignment.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Primary Side Bar Position</div>
                  <div className="customize-layout-options" role="group" aria-label="Primary Side Bar Position">
                    {(['left', 'right'] as const).map((position) => (
                      <button
                        key={position}
                        className={`customize-layout-option${
                          sideBarLocation === position ? ' active' : ''
                        }`}
                        onClick={() => updateWorkbench('sideBarLocation', position)}
                      >
                        {position[0].toUpperCase() + position.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Activity Bar Position</div>
                  <div className="customize-layout-options" role="group" aria-label="Activity Bar Position">
                    {(['default', 'top', 'bottom', 'hidden'] as const).map((position) => (
                      <button
                        key={position}
                        className={`customize-layout-option${
                          activityBarLocation === position ? ' active' : ''
                        }`}
                        onClick={() => updateWorkbench('activityBarLocation', position)}
                      >
                        {position[0].toUpperCase() + position.slice(1)}
                      </button>
                    ))}
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Activity Bar Size</div>
                  <div className="customize-layout-options" role="group" aria-label="Activity Bar Size">
                    <button
                      className={`customize-layout-option${!activityBarCompact ? ' active' : ''}`}
                      disabled={activityBarLocation === 'top' || activityBarLocation === 'bottom'}
                      onClick={() => updateWorkbench('activityBarCompact', false)}
                    >
                      Default
                    </button>
                    <button
                      className={`customize-layout-option${activityBarCompact ? ' active' : ''}`}
                      disabled={activityBarLocation === 'top' || activityBarLocation === 'bottom'}
                      onClick={() => updateWorkbench('activityBarCompact', true)}
                    >
                      Compact
                    </button>
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Layout Density</div>
                  <div className="customize-layout-options" role="group" aria-label="Layout Density">
                    <button
                      className={`customize-layout-option${density === 'default' ? ' active' : ''}`}
                      onClick={() => updateDensity('default')}
                    >
                      Default
                    </button>
                    <button
                      className={`customize-layout-option${density === 'compact' ? ' active' : ''}`}
                      onClick={() => updateDensity('compact')}
                    >
                      Compact
                    </button>
                  </div>
                </div>

                <div className="customize-layout-section">
                  <div className="customize-layout-title">Layout Modes</div>
                  <button
                    className={`customize-layout-item${fullscreen ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={fullscreen}
                    onClick={toggleFullScreen}
                  >
                    <span className="customize-layout-check">
                      {fullscreen && <IconCheck size={13} />}
                    </span>
                    Full Screen
                  </button>
                  <button
                    className={`customize-layout-item${wb.zenMode ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={wb.zenMode}
                    onClick={() => workbenchLayoutStore.toggleZenMode()}
                  >
                    <span className="customize-layout-check">
                      {wb.zenMode && <IconCheck size={13} />}
                    </span>
                    Zen Mode
                  </button>
                  <button
                    className={`customize-layout-item${wb.centeredLayout ? ' checked' : ''}`}
                    role="menuitemcheckbox"
                    aria-checked={wb.centeredLayout}
                    onClick={() => workbenchLayoutStore.toggleCenteredLayout()}
                  >
                    <span className="customize-layout-check">
                      {wb.centeredLayout && <IconCheck size={13} />}
                    </span>
                    Centered Layout
                  </button>
                </div>

                <div className="customize-layout-footer">
                  <button className="customize-layout-reset" onClick={restoreDefaults}>
                    Restore Defaults
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
        {tauriRuntime && (
        <div className="titlebar-controls">
          <button title="Minimize" onClick={() => void getCurrentWindow().minimize()}>
            <IconMinus size={14} />
          </button>
          <button title={maximized ? 'Restore' : 'Maximize'} onClick={() => void getCurrentWindow().toggleMaximize()}>
            {maximized ? <IconCopy size={12} /> : <IconSquare size={11} />}
          </button>
          <button className="titlebar-close" title="Close" onClick={() => void getCurrentWindow().close()}>
            <IconX size={14} />
          </button>
        </div>
        )}
      </div>
      {tauriRuntime && RESIZE_DIRECTIONS.map(([suffix, direction]) => (
        <div
          key={suffix}
          className={`window-resize-handle resize-${suffix}`}
          onMouseDown={handleResize(direction)}
        />
      ))}
    </>
  );
}
