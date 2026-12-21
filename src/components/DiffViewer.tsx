'use client';

import { useEffect, useRef } from 'react';
import type { editor } from 'monaco-editor';
import { settingsStore } from '../lib/settings-store';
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
      const monaco = await import('monaco-editor');
      if (cancelled || !containerRef.current) return;

      monacoRef.current = monaco;

      const diffEditor = monaco.editor.createDiffEditor(containerRef.current, {
        enableSplitViewResizing: true,
        renderSideBySide: true,
        readOnly: true,
        automaticLayout: true,
        theme: getMonacoTheme(get(settingsStore).theme.colorTheme),
        minimap: { enabled: true },
        scrollBeyondLastLine: false,
      });
      diffEditorRef.current = diffEditor;

      settingsUnsubscribe = settingsStore.subscribe((settings) => {
        if (diffEditorRef.current) {
          monaco.editor.setTheme(getMonacoTheme(settings.theme.colorTheme));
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
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1.5 1.75V13.5h13.75a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75V1.75a.75.75 0 0 1 1.5 0zm14.28 2.53-5.25 5.25a.75.75 0 0 1-1.06 0L7 7.06 4.28 9.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.25-3.25a.75.75 0 0 1 1.06 0L10 7.94l4.72-4.72a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042z" />
          </svg>
          <span>{filePath}</span>
        </div>
      </div>
      <div className="diff-container" ref={containerRef}></div>
    </div>
  );
}
