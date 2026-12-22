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

interface DiffRow {
  type: 'same' | 'added' | 'removed';
  originalLine?: number;
  modifiedLine?: number;
  text: string;
}

function splitLines(text: string): string[] {
  if (!text) return [];
  const lines = text.split(/\r?\n/);
  if (lines.length > 0 && lines[lines.length - 1] === '') lines.pop();
  return lines;
}

function buildDiff(originalContent: string, modifiedContent: string): DiffRow[] {
  const left = splitLines(originalContent);
  const right = splitLines(modifiedContent);
  if (left.length * right.length > 2_000_000) {
    return [
      ...left.map((text, index) => ({ type: 'removed' as const, originalLine: index + 1, text })),
      ...right.map((text, index) => ({ type: 'added' as const, modifiedLine: index + 1, text })),
    ];
  }
  const rowsCount = left.length;
  const colsCount = right.length;
  const table = new Uint32Array((rowsCount + 1) * (colsCount + 1));
  const at = (i: number, j: number) => i * (colsCount + 1) + j;
  for (let i = rowsCount - 1; i >= 0; i -= 1) {
    for (let j = colsCount - 1; j >= 0; j -= 1) {
      table[at(i, j)] =
        left[i] === right[j]
          ? table[at(i + 1, j + 1)] + 1
          : Math.max(table[at(i + 1, j)], table[at(i, j + 1)]);
    }
  }
  const rows: DiffRow[] = [];
  let i = 0;
  let j = 0;
  while (i < rowsCount && j < colsCount) {
    if (left[i] === right[j]) {
      rows.push({ type: 'same', originalLine: i + 1, modifiedLine: j + 1, text: left[i] });
      i += 1;
      j += 1;
    } else if (table[at(i + 1, j)] >= table[at(i, j + 1)]) {
      rows.push({ type: 'removed', originalLine: i + 1, text: left[i] });
      i += 1;
    } else {
      rows.push({ type: 'added', modifiedLine: j + 1, text: right[j] });
      j += 1;
    }
  }
  while (i < rowsCount) {
    rows.push({ type: 'removed', originalLine: i + 1, text: left[i] });
    i += 1;
  }
  while (j < colsCount) {
    rows.push({ type: 'added', modifiedLine: j + 1, text: right[j] });
    j += 1;
  }
  return rows;
}

export default function DiffViewer({
  originalContent = '',
  modifiedContent = '',
  filePath = '',
  language = 'plaintext',
}: DiffViewerProps) {
  const rows = useMemo(
    () => buildDiff(originalContent, modifiedContent),
    [originalContent, modifiedContent]
  );
  return (
    <div className="diff-viewer" data-language={language}>
      <div className="diff-header">
        <div className="file-path">
          <IconFileDiff size={14} />
          <span>{filePath}</span>
        </div>
      </div>
      <div className="diff-container">
        <div className="mrcode-diff" role="table" aria-label={`Diff for ${filePath}`}>
          {rows.map((row, index) => (
            <div
              key={index}
              className={`mrcode-diff-row ${row.type === 'same' ? '' : row.type}`}
              role="row"
            >
              <span className="mrcode-diff-num">{row.originalLine ?? ''}</span>
              <span className="mrcode-diff-num">{row.modifiedLine ?? ''}</span>
              <span className="mrcode-diff-sign">
                {row.type === 'added' ? '+' : row.type === 'removed' ? '-' : ' '}
              </span>
              <span className="mrcode-diff-text">{row.text || ' '}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
