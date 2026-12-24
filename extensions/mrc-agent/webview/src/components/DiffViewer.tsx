'use client';

import { useMemo } from 'react';
import { IconFileDiff } from '@tabler/icons-react';
import './DiffViewer.css';

export interface DiffViewerProps {
  originalContent?: string;
  modifiedContent?: string;
  filePath?: string;
  language?: string;
}

interface DiffLine {
  kind: 'same' | 'added' | 'removed';
  original?: string;
  modified?: string;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  return text.replace(/\r\n/g, '\n').split('\n');
}

function computeLines(original: string, modified: string): DiffLine[] {
  const left = splitLines(original);
  const right = splitLines(modified);
  const max = Math.max(left.length, right.length);
  const lines: DiffLine[] = [];
  for (let index = 0; index < max; index += 1) {
    const a = left[index];
    const b = right[index];
    if (a === b) {
      lines.push({ kind: 'same', original: a ?? '', modified: b ?? '' });
    } else {
      if (a !== undefined) lines.push({ kind: 'removed', original: a });
      if (b !== undefined) lines.push({ kind: 'added', modified: b });
    }
  }
  return lines;
}

export default function DiffViewer({
  originalContent = '',
  modifiedContent = '',
  filePath = '',
}: DiffViewerProps) {
  const lines = useMemo(
    () => computeLines(originalContent, modifiedContent),
    [originalContent, modifiedContent]
  );

  return (
    <div className="diff-viewer">
      <div className="diff-header">
        <div className="file-path">
          <IconFileDiff size={14} />
          <span>{filePath}</span>
        </div>
      </div>
      <div className="diff-lines">
        {lines.map((line, index) => (
          <div key={index} className={`diff-line ${line.kind}`}>
            <span className="diff-sign">
              {line.kind === 'added' ? '+' : line.kind === 'removed' ? '-' : ' '}
            </span>
            <span className="diff-text">{line.kind === 'removed' ? line.original : line.modified}</span>
          </div>
        ))}
      </div>
    </div>
  );
}
