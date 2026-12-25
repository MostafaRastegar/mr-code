import { useEffect, useMemo, useRef, useState } from 'react';
import type { JsonValue, QueryColumn } from '../../../shared/types';
import { formatCellValue } from '../lib/format';
import { copyText } from '../lib/transfer';
import { IconCopy } from './Icons';

interface ResultGridProps {
  columns: QueryColumn[];
  rows: JsonValue[][];
}

const ROW_HEIGHT = 26;
const ROW_NUMBER_WIDTH = 44;
const MAX_COLUMN_WIDTH = 340;

function cellText(value: JsonValue): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'string') return value.replace(/\r?\n/g, ' ↵ ');
  return String(value);
}

export function ResultGrid({ columns, rows }: ResultGridProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(420);
  const [selected, setSelected] = useState<{ row: number; col: number } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setViewportHeight(element.clientHeight || 420);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    setSelected(null);
    setScrollTop(0);
    if (containerRef.current) containerRef.current.scrollTop = 0;
  }, [columns, rows]);

  const columnWidths = useMemo(() => {
    const sample = rows.slice(0, 60);
    return columns.map((column, columnIndex) => {
      let widest = column.name.length + 2;
      for (const row of sample) {
        const text = cellText(row[columnIndex] ?? null);
        widest = Math.max(widest, Math.min(text.length, 60));
      }
      const width = widest * 7.2 + 22;
      return Math.max(92, Math.min(MAX_COLUMN_WIDTH, Math.floor(width)));
    });
  }, [columns, rows]);

  const totalWidth = ROW_NUMBER_WIDTH + columnWidths.reduce((sum, width) => sum + width, 0);
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 6);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + 12;
  const endIndex = Math.min(rows.length, startIndex + visibleCount);
  const visibleRows = rows.slice(startIndex, endIndex);

  const selectedValue = selected ? rows[selected.row]?.[selected.col] ?? null : null;
  const selectedColumn = selected ? columns[selected.col]?.name : '';

  const handleCopySelected = async () => {
    if (!selected) return;
    const ok = await copyText(selectedValue === null ? 'NULL' : formatCellValue(selectedValue));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
  };

  return (
    <div className="result-grid-wrap">
      <div
        className="result-grid"
        ref={containerRef}
        onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
      >
        <div className="grid-header" style={{ width: totalWidth, minWidth: '100%' }}>
          <div className="grid-cell grid-row-number grid-header-cell">#</div>
          {columns.map((column, index) => (
            <div
              className="grid-cell grid-header-cell"
              style={{ width: columnWidths[index] }}
              key={`${column.name}-${index}`}
              title={`${column.name}${column.dataType ? ` · ${column.dataType}` : ''}${column.isPrimaryKey ? ' · PK' : ''}`}
            >
              <span className="grid-header-name">{column.name}</span>
              {column.isPrimaryKey ? <span className="grid-pk" title="Primary key">PK</span> : null}
            </div>
          ))}
        </div>
        {rows.length === 0 ? (
          <div className="grid-empty">No rows</div>
        ) : (
          <div className="grid-body" style={{ height: rows.length * ROW_HEIGHT, width: totalWidth, minWidth: '100%' }}>
            <div style={{ position: 'absolute', top: startIndex * ROW_HEIGHT, left: 0, right: 0 }}>
              {visibleRows.map((row, offset) => {
                const rowIndex = startIndex + offset;
                return (
                  <div className="grid-row" style={{ height: ROW_HEIGHT, width: totalWidth, minWidth: '100%' }} key={rowIndex}>
                    <div className="grid-cell grid-row-number">{rowIndex + 1}</div>
                    {columns.map((_column, columnIndex) => {
                      const value = row[columnIndex] ?? null;
                      const isSelected = selected?.row === rowIndex && selected?.col === columnIndex;
                      return (
                        <div
                          className={`grid-cell${isSelected ? ' selected' : ''}${value === null ? ' db-null' : ''}`}
                          style={{ width: columnWidths[columnIndex] }}
                          key={columnIndex}
                          title={cellText(value).slice(0, 300)}
                          onClick={() => setSelected({ row: rowIndex, col: columnIndex })}
                        >
                          {value === null ? 'NULL' : cellText(value)}
                        </div>
                      );
                    })}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
      {selected ? (
        <div className="grid-inspector">
          <div className="grid-inspector-head">
            <span className="grid-inspector-label">
              {selectedColumn} · row {selected.row + 1}
            </span>
            <button className="db-btn small secondary" onClick={handleCopySelected}>
              <IconCopy size={11} /> {copied ? 'Copied' : 'Copy'}
            </button>
          </div>
          <pre className="grid-inspector-value">{selectedValue === null ? 'NULL' : truncateValue(formatCellValue(selectedValue))}</pre>
        </div>
      ) : null}
    </div>
  );
}

function truncateValue(text: string): string {
  if (text.length <= 4000) return text;
  return `${text.slice(0, 4000)}… (${text.length} chars)`;
}
