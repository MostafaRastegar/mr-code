'use client';

import { useMemo } from 'react';
import { csvColumnCount, detectCsvDelimiter, parseDelimitedText } from '../lib/csv';
import './CsvPreview.css';

interface CsvPreviewProps {
  path: string;
  content: string;
}

const MAX_PREVIEW_ROWS = 2000;

function delimiterLabel(delimiter: string): string {
  if (delimiter === '\t') return 'Tab';
  if (delimiter === ';') return 'Semicolon';
  return 'Comma';
}

export default function CsvPreview({ path, content }: CsvPreviewProps) {
  const parsed = useMemo(() => {
    const delimiter = detectCsvDelimiter(content, path);
    const rows = parseDelimitedText(content, delimiter);
    return {
      delimiter,
      rows,
      columns: csvColumnCount(rows),
    };
  }, [path, content]);

  const header = parsed.rows[0] ?? [];
  const bodyRows = parsed.rows.slice(1, MAX_PREVIEW_ROWS + 1);
  const truncated = parsed.rows.length > MAX_PREVIEW_ROWS + 1;

  return (
    <div className="csv-preview" role="document" aria-label="CSV preview">
      <div className="csv-preview-toolbar">
        <span className="csv-preview-summary">
          {parsed.rows.length} rows × {parsed.columns} columns
        </span>
        <span className="csv-preview-meta">Delimiter: {delimiterLabel(parsed.delimiter)}</span>
      </div>
      <div className="csv-preview-scroll">
        {parsed.rows.length === 0 ? (
          <div className="csv-preview-empty">This file has no rows to preview.</div>
        ) : (
          <table className="csv-preview-table" dir="auto">
            <thead>
              <tr>
                <th className="csv-preview-row-number">#</th>
                {Array.from({ length: parsed.columns }, (_, index) => (
                  <th key={`header-${index}`}>{header[index] ?? ''}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {bodyRows.map((row, rowIndex) => (
                <tr key={`row-${rowIndex}`}>
                  <td className="csv-preview-row-number">{rowIndex + 2}</td>
                  {Array.from({ length: parsed.columns }, (_, columnIndex) => {
                    const value = row[columnIndex] ?? '';
                    return (
                      <td key={`cell-${rowIndex}-${columnIndex}`} className="csv-preview-cell">
                        {value}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {truncated && (
        <div className="csv-preview-truncated">
          Showing the first {MAX_PREVIEW_ROWS} data rows of {parsed.rows.length - 1}. Switch to
          Source to inspect the full file.
        </div>
      )}
    </div>
  );
}
