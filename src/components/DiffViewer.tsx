'use client';

import { useEffect, useRef } from 'react';
import type { editor } from 'monaco-editor';
import { settingsStore } from '../lib/settings-store';
import { loadMonaco } from '../lib/monaco-loader';
import { IconFileDiff } from '@tabler/icons-react';
import { get } from '../lib/store';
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

  function updateDiff() {
    const diffEditor = diffEditorRef.current;
    const monaco = monacoRef.current;
    if (!diffEditor || !monaco) return;

    // Dispose previous models to prevent memory leaks
    if (currentOriginalModelRef.current) {
      currentOriginalModelRef.current.dispose();
    }
    if (currentModifiedModelRef.current) {
      currentModifiedModelRef.current.dispose();
    }

    const { originalContent: original, modifiedContent: modified, language: lang } =
      propsRef.current;

    // Create new models and track references
    currentOriginalModelRef.current = monaco.editor.createModel(original, lang);
    currentModifiedModelRef.current = monaco.editor.createModel(modified, lang);

    diffEditor.setModel({
      original: currentOriginalModelRef.current,
      modified: currentModifiedModelRef.current,
    });
  }

  useEffect(() => {
    let cancelled = false;
    let settingsUnsubscribe: (() => void) | null = null;

    (async () => {
      const monaco = await loadMonaco();
      if (cancelled || !containerRef.current) return;

      monacoRef.current = monaco;

      const currentSettings = get(settingsStore);
      const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
        enableSplitViewResizing: true,
        renderSideBySide: true,
        readOnly: true,
        automaticLayout: true,
        theme: getMonacoTheme(currentSettings.theme.colorTheme),
        fontFamily: currentSettings.editor.fontFamily,
        fontSize: currentSettings.editor.fontSize,
        minimap: { enabled: true },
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
      if (currentOriginalModelRef.current) {
        currentOriginalModelRef.current.dispose();
        currentOriginalModelRef.current = null;
      }
      if (currentModifiedModelRef.current) {
        currentModifiedModelRef.current.dispose();
        currentModifiedModelRef.current = null;
      }
      if (diffEditorRef.current) {
        diffEditorRef.current.dispose();
        diffEditorRef.current = null;
      }
      monacoRef.current = null;
      if (settingsUnsubscribe) {
        settingsUnsubscribe();
      }
    };
  }, []);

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
