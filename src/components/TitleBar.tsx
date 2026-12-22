'use client';

import { useEffect, useState } from 'react';
import { IconCopy, IconFilePlus, IconFolder, IconMinus, IconSquare, IconWindowMaximize, IconX } from '@tabler/icons-react';
import { getCurrentWindow, isTauriRuntime } from '../lib/tauri';
import { useStoreSelector } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { layoutStore } from '../stores/layout';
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
  const [maximized, setMaximized] = useState(false);
  const [tauriRuntime, setTauriRuntime] = useState(false);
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
