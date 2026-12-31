'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { get } from '../lib/store';
import { useMonacoInstance, useStoreSelector, useStoreValue } from '../lib/hooks';
import { editorStore } from '../stores/editor';
import { languageDisplayName } from '../lib/languages';
import LanguagePicker from './LanguagePicker';
import BranchSwitcher from './BranchSwitcher';
import { getLoadedMonaco } from '../lib/monaco-loader';
import { workspaceStore } from '../stores/workspace';
import {
  leftStatusBarItems as leftStatusBarStore,
  rightStatusBarItems as rightStatusBarStore,
  type StatusBarItemState,
} from '../stores/statusbar';
import statusBarMessageStore from '../stores/statusBarMessage';
import { extensionCommands, systemCommands } from '../lib/contracts/commands';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import {
  IconAlertCircle,
  IconAlertTriangle,
  IconCheck,
  IconCloudUpload,
  IconGitBranch,
  IconLoader2,
  IconMessage,
  IconMinus,
  IconPlus,
  IconTerminal2,
  IconPlugConnected,
} from '@tabler/icons-react';
import { zoomStore, zoomIn, zoomOut, resetZoom } from '../lib/zoom';
import { toggleTerminalPanel } from '../lib/panel-actions';
import { invoke } from '../lib/tauri';
import { isTauriRuntime } from '../lib/tauri';
import { remoteStore } from '../lib/browser/remote';
import { showRemoteDialog } from '../stores/remoteDialog';
import { refreshGitStatus } from '../stores/git';
import CodiconText, { stripCodiconSyntax } from './CodiconText';
import './StatusBar.css';

export default function StatusBar() {
  const monacoInstance = useMonacoInstance();
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const activeTabPath = useStoreSelector(editorStore, (state) => {
    const tab = state.tabs.find((item) => item.id === state.activeTabId);
    return tab?.path ?? null;
  });
  const activeLanguage = useStoreSelector(editorStore, (state) => {
    const tab = state.tabs.find((item) => item.id === state.activeTabId);
    if (!tab) return 'plaintext';
    return state.openFiles.get(tab.path)?.language ?? 'plaintext';
  });
  const dynamicLeft = useStoreValue(leftStatusBarStore);
  const dynamicRight = useStoreValue(rightStatusBarStore);
  const transientMessage = useStoreValue(statusBarMessageStore);
  const zoom = useStoreValue(zoomStore);
  const remote = useStoreValue(remoteStore);
  const [browserMode, setBrowserMode] = useState(false);

  useEffect(() => {
    setBrowserMode(!isTauriRuntime());
  }, []);

  const [branch, setBranch] = useState('main');
  const [branchHasUpstream, setBranchHasUpstream] = useState(true);
  const [settingUpstream, setSettingUpstream] = useState(false);
  const [branchSwitcherVisible, setBranchSwitcherVisible] = useState(false);
  const [line, setLine] = useState(1);
  const [column, setColumn] = useState(1);
  const [encoding] = useState('UTF-8');
  const [languagePickerOpen, setLanguagePickerOpen] = useState(false);
  const [errorCount, setErrorCount] = useState(0);
  const [warningCount, setWarningCount] = useState(0);

  const monacoInstanceRef = useRef(monacoInstance);
  monacoInstanceRef.current = monacoInstance;
  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const markersListenerRef = useRef<{ dispose: () => void } | null>(null);
  const cursorUpdateUnsubscribeRef = useRef<{ dispose: () => void } | null>(null);

  const itemKey = (item: StatusBarItemState) => `${item.owner}:${item.id}`;

  const updateProblemCounts = useCallback(async () => {
    const editor = monacoInstanceRef.current;
    if (!editor) {
      setErrorCount(0);
      setWarningCount(0);
      return;
    }

    const model = editor.getModel();
    if (!model) {
      setErrorCount(0);
      setWarningCount(0);
      return;
    }

    try {
      const monaco = getLoadedMonaco();
      if (!monaco) {
        setErrorCount(0);
        setWarningCount(0);
        return;
      }
      const markers = monaco.editor.getModelMarkers({ resource: model.uri });
      setErrorCount(markers.filter((m) => m.severity === monaco.MarkerSeverity.Error).length);
      setWarningCount(markers.filter((m) => m.severity === monaco.MarkerSeverity.Warning).length);
    } catch (error) {
      console.error('Failed to load monaco for status bar:', error);
    }
  }, []);

  function togglePanel() {
    dispatchWindowEvent(WindowEventName.togglePanel);
  }

  const loadGitBranch = useCallback(async () => {
    const currentRootPath = rootPathRef.current;
    if (!currentRootPath) return;

    try {
      const status = await systemCommands.getGitStatus<any>(currentRootPath);
      if (status && status.branch) {
        setBranch(status.branch);
        setBranchHasUpstream(status.has_upstream !== false);
      }
    } catch {
      setBranch('');
    }
  }, []);

  async function handleSetUpstream() {
    const currentRootPath = rootPathRef.current;
    if (!currentRootPath || !branch || settingUpstream) return;
    setSettingUpstream(true);
    try {
      await invoke('git_set_upstream', {
        repoPath: currentRootPath,
        branchName: branch,
      });
      await loadGitBranch();
      void refreshGitStatus(currentRootPath);
    } catch (error) {
      console.error('[StatusBar] Failed to set upstream:', error);
    } finally {
      setSettingUpstream(false);
    }
  }

  async function handleStatusBarCommand(item: StatusBarItemState) {
    if (!item.command?.id) {
      return;
    }

    try {
      await extensionCommands.executeCommand(item.command.id, item.command.arguments || []);
    } catch (error) {
      console.error('[StatusBar] Failed to execute status bar command:', error);
    }
  }

  const updateCursorPosition = useCallback(() => {
    const editor = monacoInstanceRef.current;
    if (!editor) return;

    const position = editor.getPosition();
    if (position) {
      setLine(position.lineNumber);
      setColumn(position.column);
    }

    const model = editor.getModel();
    if (model) {
      const languageId = model.getLanguageId();
      const tab = get(editorStore).tabs.find((item) => item.id === get(editorStore).activeTabId);
      if (tab) {
        const file = get(editorStore).openFiles.get(tab.path);
        if (file && file.language !== languageId) {
          editorStore.setLanguage(tab.path, languageId);
        }
      }
    }
  }, []);

  useEffect(() => {
    void loadGitBranch();

    return () => {
      if (markersListenerRef.current) {
        markersListenerRef.current.dispose();
        markersListenerRef.current = null;
      }
      if (cursorUpdateUnsubscribeRef.current) {
        cursorUpdateUnsubscribeRef.current.dispose();
        cursorUpdateUnsubscribeRef.current = null;
      }
    };
  }, [loadGitBranch]);

  useEffect(() => {
    if (!monacoInstance) {
      setErrorCount(0);
      setWarningCount(0);
      return;
    }

    const monaco = getLoadedMonaco();
    if (monaco) {
      markersListenerRef.current = monaco.editor.onDidChangeMarkers(() => {
        void updateProblemCounts();
      });
    }

    void updateProblemCounts();
    updateCursorPosition();

    if (cursorUpdateUnsubscribeRef.current) {
      cursorUpdateUnsubscribeRef.current.dispose();
    }
    const subscription = monacoInstance.onDidChangeCursorPosition(() => {
      updateCursorPosition();
    });
    cursorUpdateUnsubscribeRef.current = subscription;

    return () => {
      subscription.dispose();
      if (markersListenerRef.current) {
        markersListenerRef.current.dispose();
        markersListenerRef.current = null;
      }
      if (cursorUpdateUnsubscribeRef.current === subscription) {
        cursorUpdateUnsubscribeRef.current = null;
      }
    };
  }, [monacoInstance, updateProblemCounts, updateCursorPosition]);

  useEffect(() => {
    if (rootPath) {
      void loadGitBranch();
    }
  }, [rootPath, loadGitBranch]);

  const remoteActive = Boolean(remote.connected && remote.remoteWorkspaceRoot);
  const remoteLabel = remoteActive
    ? `SSH: ${remote.remoteWorkspaceRoot?.split(/[\\/]/).pop() || 'Remote'}`
    : remote.connected
      ? 'Connected'
      : 'Remote';

  return (
    <>
    <div className={`status-bar${remote.connected ? ' remote-active' : ''}`} role="status" aria-label="Status bar" aria-live="polite">
      <div className="status-left">
        <button
          className={`status-item remote-status-btn remote-indicator${remoteActive ? ' active' : remote.connected ? ' connected' : ''}`}
          title={remote.connected ? `Remote: ${remote.url}${remote.remoteWorkspaceRoot ? ` (${remote.remoteWorkspaceRoot})` : ''}` : 'Connect to Remote / SSH'}
          aria-label="Remote / SSH"
          onClick={showRemoteDialog}
        >
          <IconPlugConnected size={14} stroke={1.75} />
          <span className="remote-indicator-label">{remoteLabel}</span>
        </button>
        {transientMessage && (
          <div className="status-message" aria-live="polite" aria-atomic="true">
            {transientMessage.text}
          </div>
        )}

        {dynamicLeft.map((item) => (
          <button
            key={itemKey(item)}
            className={`status-item${item.owner !== '__core__' ? ' extension' : ''}${
              item.command ? ' has-command' : ''
            }`}
            title={stripCodiconSyntax(item.tooltip ?? item.text) || undefined}
            style={{
              color: item.color ?? 'inherit',
              backgroundColor: item.background_color ?? 'transparent',
            }}
            onClick={() => handleStatusBarCommand(item)}
          >
            <CodiconText text={item.text} />
          </button>
        ))}

        {branch && (
          <>
            <button
              className="status-item branch-item"
              title="Switch Branch"
              onClick={() => setBranchSwitcherVisible(true)}
            >
              <IconGitBranch size={13} stroke={1.75} />
              {branch}
            </button>
            {!branchHasUpstream && (
              <button
                className="status-item branch-upstream-btn"
                title="Set Upstream (push to origin)"
                aria-label={`Set upstream for ${branch}`}
                disabled={settingUpstream}
                onClick={() => void handleSetUpstream()}
              >
                {settingUpstream ? (
                  <IconLoader2 size={13} stroke={1.75} className="branch-upstream-spinner" />
                ) : (
                  <IconCloudUpload size={13} stroke={1.75} />
                )}
              </button>
            )}
          </>
        )}

        <button className="status-item" title="Toggle Problems Panel" onClick={togglePanel}>
          <span aria-live="polite" aria-atomic="true">
            {errorCount > 0 && (
              <>
                <IconAlertCircle size={13} stroke={1.75} />
                {errorCount} error{errorCount !== 1 ? 's' : ''}
              </>
            )}
            {warningCount > 0 && (
              <>
                <IconAlertTriangle size={13} stroke={1.75} />
                {warningCount} warning{warningCount !== 1 ? 's' : ''}
              </>
            )}
            {errorCount === 0 && warningCount === 0 && (
              <>
                <IconCheck size={13} stroke={1.75} />
                No problems
              </>
            )}
          </span>
        </button>
      </div>

      <div className="status-right">
        <button
          className="status-item"
          title="Toggle Terminal (Ctrl+`)"
          aria-label="Toggle Terminal"
          onClick={() => toggleTerminalPanel()}
        >
          <IconTerminal2 size={14} stroke={1.75} />
        </button>
        {dynamicRight.map((item) => (
          <button
            key={itemKey(item)}
            className={`status-item${item.owner !== '__core__' ? ' extension' : ''}${
              item.command ? ' has-command' : ''
            }`}
            title={stripCodiconSyntax(item.tooltip ?? item.text) || undefined}
            style={{
              color: item.color ?? 'inherit',
              backgroundColor: item.background_color ?? 'transparent',
            }}
            onClick={() => handleStatusBarCommand(item)}
          >
            <CodiconText text={item.text} />
          </button>
        ))}

        <div className="status-zoom" role="group" aria-label="Zoom controls">
          <button
            className="status-item zoom-btn"
            title="Zoom out (Ctrl+-)"
            aria-label="Zoom out"
            onClick={zoomOut}
          >
            <IconMinus size={12} stroke={1.9} />
          </button>
          <button
            className="status-item zoom-value"
            title="Reset zoom (Ctrl+0)"
            aria-label={`Zoom ${Math.round(zoom * 100)} percent, click to reset`}
            onClick={resetZoom}
          >
            {Math.round(zoom * 100)}%
          </button>
          <button
            className="status-item zoom-btn"
            title="Zoom in (Ctrl+=)"
            aria-label="Zoom in"
            onClick={zoomIn}
          >
            <IconPlus size={12} stroke={1.9} />
          </button>
        </div>

        <button className="status-item" title="Go to Line/Column">
          Ln {line}, Col {column}
        </button>

        <button className="status-item" title="Select Encoding">
          {encoding}
        </button>

        <button
          className="status-item"
          title="Select Language Mode"
          aria-label="Select Language Mode"
          disabled={!activeTabPath}
          onClick={() => activeTabPath && setLanguagePickerOpen(true)}
        >
          {languageDisplayName(activeLanguage)}
        </button>

        <button className="status-item" title="Feedback">
          <IconMessage size={13} stroke={1.75} />
        </button>
      </div>
    </div>
    {languagePickerOpen && activeTabPath && (
      <LanguagePicker
        currentLanguage={activeLanguage}
        onSelect={(language) => editorStore.setLanguage(activeTabPath, language, { manual: true })}
        onClose={() => setLanguagePickerOpen(false)}
      />
    )}
    <BranchSwitcher
      visible={branchSwitcherVisible}
      onClose={() => setBranchSwitcherVisible(false)}
      onVisibleChange={(visible) => {
        setBranchSwitcherVisible(visible);
        if (!visible) {
          void loadGitBranch();
        }
      }}
    />
    </>
  );
}
