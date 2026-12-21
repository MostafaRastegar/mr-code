'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { useMonacoInstance, useStoreSelector, useStoreValue } from '../lib/hooks';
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
  IconGitBranch,
  IconMessage,
} from '@tabler/icons-react';
import './StatusBar.css';

export default function StatusBar() {
  const monacoInstance = useMonacoInstance();
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const dynamicLeft = useStoreValue(leftStatusBarStore);
  const dynamicRight = useStoreValue(rightStatusBarStore);
  const transientMessage = useStoreValue(statusBarMessageStore);

  const [branch, setBranch] = useState('main');
  const [line, setLine] = useState(1);
  const [column, setColumn] = useState(1);
  const [encoding] = useState('UTF-8');
  const [language, setLanguage] = useState('Plain Text');
  const [errorCount, setErrorCount] = useState(0);
  const [warningCount, setWarningCount] = useState(0);

  const monacoInstanceRef = useRef(monacoInstance);
  monacoInstanceRef.current = monacoInstance;
  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;
  const cachedMonacoRef = useRef<typeof import('monaco-editor') | null>(null);
  const markersListenerRef = useRef<{ dispose: () => void } | null>(null);
  const cursorUpdateUnsubscribeRef = useRef<{ dispose: () => void } | null>(null);

  const itemKey = (item: StatusBarItemState) => `${item.owner}:${item.id}`;

  async function ensureMonaco() {
    if (!cachedMonacoRef.current) {
      cachedMonacoRef.current = await import('monaco-editor');
    }
    return cachedMonacoRef.current;
  }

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
      const monaco = await ensureMonaco();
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
      }
    } catch {
      setBranch('');
    }
  }, []);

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
      setLanguage(languageId.charAt(0).toUpperCase() + languageId.slice(1));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    (async () => {
      const monaco = await ensureMonaco();
      if (cancelled) return;

      void updateProblemCounts();
      markersListenerRef.current = monaco.editor.onDidChangeMarkers(() => {
        void updateProblemCounts();
      });
      void loadGitBranch();
    })();

    return () => {
      cancelled = true;
      if (markersListenerRef.current) {
        markersListenerRef.current.dispose();
        markersListenerRef.current = null;
      }
      if (cursorUpdateUnsubscribeRef.current) {
        cursorUpdateUnsubscribeRef.current.dispose();
        cursorUpdateUnsubscribeRef.current = null;
      }
    };
  }, [updateProblemCounts, loadGitBranch]);

  useEffect(() => {
    if (!monacoInstance) return;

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

  return (
    <div className="status-bar" role="status" aria-label="Status bar" aria-live="polite">
      <div className="status-left">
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
            title={item.tooltip ?? item.text}
            style={{
              color: item.color ?? 'inherit',
              backgroundColor: item.background_color ?? 'transparent',
            }}
            onClick={() => handleStatusBarCommand(item)}
          >
            {item.text}
          </button>
        ))}

        {branch && (
          <button className="status-item" title="Source Control">
            <IconGitBranch size={13} stroke={1.75} />
            {branch}
          </button>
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
        {dynamicRight.map((item) => (
          <button
            key={itemKey(item)}
            className={`status-item${item.owner !== '__core__' ? ' extension' : ''}${
              item.command ? ' has-command' : ''
            }`}
            title={item.tooltip ?? item.text}
            style={{
              color: item.color ?? 'inherit',
              backgroundColor: item.background_color ?? 'transparent',
            }}
            onClick={() => handleStatusBarCommand(item)}
          >
            {item.text}
          </button>
        ))}

        <button className="status-item" title="Go to Line/Column">
          Ln {line}, Col {column}
        </button>

        <button className="status-item" title="Select Encoding">
          {encoding}
        </button>

        <button className="status-item" title="Select Language Mode">
          {language}
        </button>

        <button className="status-item" title="Feedback">
          <IconMessage size={13} stroke={1.75} />
        </button>
      </div>
    </div>
  );
}
