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
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M11.5 1a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm0 1a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM4.5 8a3.5 3.5 0 1 1 0 7 3.5 3.5 0 0 1 0-7zm0 1a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5zM8 5.5a.5.5 0 0 1 .5.5v5a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5z" />
            </svg>
            {branch}
          </button>
        )}

        <button className="status-item" title="Toggle Problems Panel" onClick={togglePanel}>
          <span aria-live="polite" aria-atomic="true">
            {errorCount > 0 && (
              <>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M8 15A7 7 0 1 1 8 1a7 7 0 0 1 0 14zm0 1A8 8 0 1 0 8 0a8 8 0 0 0 0 16z" />
                  <path d="M7.002 11a1 1 0 1 1 2 0 1 1 0 0 1-2 0zM7.1 4.995a.905.905 0 1 1 1.8 0l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 4.995z" />
                </svg>
                {errorCount} error{errorCount !== 1 ? 's' : ''}
              </>
            )}
            {warningCount > 0 && (
              <>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M8.982 1.566a1.13 1.13 0 0 0-1.96 0L.165 13.233c-.457.778.091 1.767.98 1.767h13.713c.889 0 1.438-.99.98-1.767L8.982 1.566zM8 5c.535 0 .954.462.9.995l-.35 3.507a.552.552 0 0 1-1.1 0L7.1 5.995A.905.905 0 0 1 8 5zm.002 6a1 1 0 1 1 0 2 1 1 0 0 1 0-2z" />
                </svg>
                {warningCount} warning{warningCount !== 1 ? 's' : ''}
              </>
            )}
            {errorCount === 0 && warningCount === 0 && (
              <>
                <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                  <path d="M10.97 4.97a.75.75 0 0 1 1.07 1.05l-3.99 4.99a.75.75 0 0 1-1.08.02L4.324 8.384a.75.75 0 1 1 1.06-1.06l2.094 2.093 3.473-4.425a.267.267 0 0 1 .02-.022z" />
                </svg>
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
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M2 1a1 1 0 0 0-1 1v8a1 1 0 0 0 1 1h9.586a2 2 0 0 1 1.414.586l2 2V2a1 1 0 0 0-1-1H2zm12-1a2 2 0 0 1 2 2v12.793a.5.5 0 0 1-.854.353l-2.853-2.853a1 1 0 0 0-.707-.293H2a2 2 0 0 1-2-2V2a2 2 0 0 1 2-2h12z" />
          </svg>
        </button>
      </div>
    </div>
  );
}
