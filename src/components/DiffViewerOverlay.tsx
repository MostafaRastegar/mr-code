'use client';

import { diffStore, closeDiff } from '../stores/diffViewer';
import { useStoreValue } from '../lib/hooks';
import DiffViewer from './DiffViewer';
import './DiffViewerOverlay.css';

export default function DiffViewerOverlay() {
  const diffState = useStoreValue(diffStore);

  if (!diffState) return null;

  return (
    <div
      className="diff-overlay"
      onClick={(e) => {
        if (e.target === e.currentTarget) closeDiff();
      }}
      role="presentation"
      tabIndex={-1}
    >
      <div
        className="diff-container"
        role="dialog"
        aria-modal="true"
        aria-label="File diff viewer"
      >
        <div className="diff-toolbar">
          <span className="diff-title">{diffState.filePath}</span>
          <button className="diff-close" onClick={() => closeDiff()} title="Close">
            &times;
          </button>
        </div>
        <div className="diff-content">
          <DiffViewer
            originalContent={diffState.originalContent}
            modifiedContent={diffState.modifiedContent}
            filePath={diffState.filePath}
            language={diffState.language}
          />
        </div>
      </div>
    </div>
  );
}
