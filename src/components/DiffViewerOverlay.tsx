'use client';

import { useEffect } from 'react';
import { diffStore, closeDiff } from '../stores/diffViewer';
import { useStoreValue } from '../lib/hooks';
import { pushEscapeLayer } from '../lib/escape-stack';
import { IconX } from '@tabler/icons-react';
import DiffViewer from './DiffViewer';
import './DiffViewerOverlay.css';

export default function DiffViewerOverlay() {
  const diffState = useStoreValue(diffStore);
  const open = Boolean(diffState);

  useEffect(() => {
    if (!open) return;
    return pushEscapeLayer(() => closeDiff());
  }, [open]);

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
            <IconX size={16} />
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
