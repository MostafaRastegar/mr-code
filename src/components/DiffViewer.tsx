'use client';

import { useEffect, useRef } from 'react';
import type { editor } from 'monaco-editor';
import { settingsStore } from '../lib/settings-store';
import { initializeMonaco } from '../lib/monaco-loader';
import { IconFileDiff } from '@tabler/icons-react';
import { get } from '../lib/store';
import { useIsMobileViewport } from '../lib/use-viewport';
import './DiffViewer.css';

export interface DiffViewerProps {
  originalContent?: string;
  modifiedContent?: string;
  filePath?: string;
  language?: string;
}

function getMonacoTheme(theme: string): string {
  switch (theme) {
    case 'light':
      return 'vs-light';
    case 'high-contrast':
      return 'hc-black';
    default:
      return 'vs-dark';
  }
}

export default function DiffViewer({
  originalContent = '',
  modifiedContent = '',
  filePath = '',
  language = 'plaintext',
}: DiffViewerProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const diffEditorRef = useRef<editor.IStandaloneDiffEditor | null>(null);
  const currentOriginalModelRef = useRef<editor.ITextModel | null>(null);
  const currentModifiedModelRef = useRef<editor.ITextModel | null>(null);
  const monacoRef = useRef<typeof import('monaco-editor') | null>(null);
  const propsRef = useRef({ originalContent, modifiedContent, language });
  propsRef.current = { originalContent, modifiedContent, language };
  const isMobile = useIsMobileViewport();
  const isMobileRef = useRef(isMobile);
  isMobileRef.current = isMobile;

  function updateDiff() {
    const diffEditor = diffEditorRef.current;
    const monaco = monacoRef.current;
    if (!diffEditor || !monaco) return;

    const previousOriginal = currentOriginalModelRef.current;
    const previousModified = currentModifiedModelRef.current;

    const { originalContent: original, modifiedContent: modified, language: lang } =
      propsRef.current;

    const nextOriginal = monaco.editor.createModel(original, lang);
    const nextModified = monaco.editor.createModel(modified, lang);
    currentOriginalModelRef.current = nextOriginal;
    currentModifiedModelRef.current = nextModified;

    diffEditor.setModel({ original: nextOriginal, modified: nextModified });

    if (previousOriginal && !previousOriginal.isDisposed?.()) {
      previousOriginal.dispose();
    }
    if (previousModified && !previousModified.isDisposed?.()) {
      previousModified.dispose();
    }
  }

  useEffect(() => {
    let cancelled = false;
    let settingsUnsubscribe: (() => void) | null = null;

    (async () => {
      let monaco: typeof import('monaco-editor');
      try {
        monaco = await initializeMonaco();
      } catch (error) {
        console.error('[DiffViewer] Failed to load Monaco Editor:', error);
        return;
      }
      if (cancelled || !containerRef.current) return;

      monacoRef.current = monaco;

      const currentSettings = get(settingsStore);
      const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
        enableSplitViewResizing: true,
        renderSideBySide: !isMobileRef.current,
        readOnly: true,
        automaticLayout: true,
        theme: getMonacoTheme(currentSettings.theme.colorTheme),
        fontFamily: currentSettings.editor.fontFamily,
        fontSize: currentSettings.editor.fontSize,
        minimap: { enabled: !isMobileRef.current },
        scrollBeyondLastLine: false,
      });
      diffEditorRef.current = diffEditor;

      settingsUnsubscribe = settingsStore.subscribe((settings) => {
        if (diffEditorRef.current) {
          monaco.editor.setTheme(getMonacoTheme(settings.theme.colorTheme));
          diffEditorRef.current.updateOptions({
            fontFamily: settings.editor.fontFamily,
            fontSize: settings.editor.fontSize,
          });
        }
      });

      updateDiff();
    })();

    return () => {
      cancelled = true;
      if (diffEditorRef.current) {
        diffEditorRef.current.setModel(null);
        diffEditorRef.current.dispose();
        diffEditorRef.current = null;
      }
      if (currentOriginalModelRef.current) {
        if (!currentOriginalModelRef.current.isDisposed?.()) {
          currentOriginalModelRef.current.dispose();
        }
        currentOriginalModelRef.current = null;
      }
      if (currentModifiedModelRef.current) {
        if (!currentModifiedModelRef.current.isDisposed?.()) {
          currentModifiedModelRef.current.dispose();
        }
        currentModifiedModelRef.current = null;
      }
      monacoRef.current = null;
      if (settingsUnsubscribe) {
        settingsUnsubscribe();
      }
    };
  }, []);

  useEffect(() => {
    const diffEditor = diffEditorRef.current;
    if (!diffEditor) return;
    diffEditor.updateOptions({
      renderSideBySide: !isMobile,
      minimap: { enabled: !isMobile },
    });
  }, [isMobile]);

  // Update when props change
  useEffect(() => {
    updateDiff();
  }, [originalContent, modifiedContent, language]);

  return (
    <div className="diff-viewer">
      <div className="diff-header">
        <div className="file-path">
          <IconFileDiff size={14} />
          <span>{filePath}</span>
        </div>
      </div>
      <div className="diff-container" ref={containerRef}></div>
    </div>
  );
}
