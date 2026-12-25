import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  DbProfile,
  ExtensionConfig,
  JsonValue,
  MutationOperation,
  QueryColumn,
  TableDataResponse,
  TableOrder,
  TableRowFilter,
} from '../../../shared/types';
import { rpc } from '../rpc';
import { ResultGrid } from '../components/ResultGrid';
import { Modal } from '../components/Modal';
import { IconCopy, IconDownload, IconFilter, IconPlus, IconRefresh, IconSave, IconTrash, IconUpload, IconWarning, IconX } from '../components/Icons';
import { copyText, fileBaseName, openTextFile, parseCsv, parseJsonRows, saveTextFile, toCsv, toJson, toSqlInserts } from '../lib/transfer';
import { formatBytes, formatCellValue, formatNumber } from '../lib/format';

interface TableTabProps {
  profile: DbProfile;
  config: ExtensionConfig;
  database?: string;
  schema?: string;
  table: string;
  objectType?: 'table' | 'view';
}

interface FilterRow {
  column: string;
  operator: TableRowFilter['operator'];
  value: string;
}

interface NewRow {
  tempId: number;
  values: Record<string, JsonValue>;
}

interface EditingState {
  tempId: number | null;
  rowIndex: number | null;
  column: string;
  value: string;
  isNull: boolean;
}

interface ImportPreview {
  filename: string;
  columns: string[];
  rows: JsonValue[][];
  matchedColumns: string[];
}

const OPERATORS: Array<{ value: TableRowFilter['operator']; label: string }> = [
  { value: 'contains', label: 'contains' },
  { value: 'equals', label: '=' },
  { value: 'notEquals', label: '≠' },
  { value: 'gt', label: '>' },
  { value: 'gte', label: '≥' },
  { value: 'lt', label: '<' },
  { value: 'lte', label: '≤' },
  { value: 'startsWith', label: 'starts with' },
  { value: 'endsWith', label: 'ends with' },
  { value: 'isNull', label: 'is null' },
  { value: 'isNotNull', label: 'is not null' },
];

const ROW_HEIGHT = 27;
const ROW_NUMBER_WIDTH = 44;
const ACTION_WIDTH = 32;

function isBooleanColumn(column: QueryColumn): boolean {
  return /bool|boolean/.test(column.dataType.toLowerCase());
}

function isNumericColumn(column: QueryColumn): boolean {
  return /(int|numeric|decimal|float|double|real|number|serial)/.test(column.dataType.toLowerCase());
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function editableText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (typeof value === 'object') return JSON.stringify(value);
  return String(value);
}

function cellDisplay(value: unknown): string {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'string') return value.replace(/\r?\n/g, ' ↵ ');
  return String(value);
}

export function TableTab({ profile, config, database, schema, table, objectType }: TableTabProps) {
  const [limit, setLimit] = useState(config.defaultPageSize);
  const [offset, setOffset] = useState(0);
  const [order, setOrder] = useState<TableOrder | null>(null);
  const [filterRows, setFilterRows] = useState<FilterRow[]>([]);
  const [appliedFilters, setAppliedFilters] = useState<TableRowFilter[]>([]);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [data, setData] = useState<TableDataResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [refreshTick, setRefreshTick] = useState(0);

  const [edits, setEdits] = useState<Record<number, Record<string, JsonValue>>>({});
  const [deletedRows, setDeletedRows] = useState<Set<number>>(new Set());
  const [newRows, setNewRows] = useState<NewRow[]>([]);
  const [editing, setEditing] = useState<EditingState | null>(null);
  const [selected, setSelected] = useState<{ rowKey: string; colIndex: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const tempIdRef = useRef(1);
  const [scrollTop, setScrollTop] = useState(0);
  const [viewportHeight, setViewportHeight] = useState(420);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const [importPreview, setImportPreview] = useState<ImportPreview | null>(null);
  const [importing, setImporting] = useState<{ done: number; total: number } | null>(null);
  const [importError, setImportError] = useState('');
  const [exportOpen, setExportOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState('');

  const readOnly = Boolean(profile.readOnly);

  useEffect(() => {
    const element = gridRef.current;
    if (!element) return;
    const update = () => setViewportHeight(element.clientHeight || 420);
    update();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(update);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const resetStaged = useCallback(() => {
    setEdits({});
    setDeletedRows(new Set());
    setNewRows([]);
    setEditing(null);
    setSelected(null);
  }, []);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const filters = appliedFilters.filter((filter) => filter.operator === 'isNull' || filter.operator === 'isNotNull' || filter.value !== undefined);
        const response = await rpc.request<TableDataResponse>('table.data', {
          request: {
            profileId: profile.id,
            database,
            schema,
            table,
            limit,
            offset,
            order: order ? [order] : undefined,
            filters: filters.length > 0 ? filters : undefined,
          },
        });
        if (cancelled) return;
        setData(response);
        setScrollTop(0);
        if (gridRef.current) gridRef.current.scrollTop = 0;
      } catch (loadError) {
        if (!cancelled) setError(errorText(loadError));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [profile.id, database, schema, table, limit, offset, order, appliedFilters, refreshTick]);

  const columns = data?.columns || [];
  const primaryKey = data?.primaryKey || [];
  const capabilities = data?.capabilities;
  const hasPrimaryKey = primaryKey.length > 0;
  const canEditRows = Boolean(capabilities?.rowEdit && hasPrimaryKey && !readOnly && objectType !== 'view');
  const canInsert = Boolean(capabilities?.insert && !readOnly && objectType !== 'view');
  const canDelete = Boolean(capabilities?.deleteRows && hasPrimaryKey && !readOnly && objectType !== 'view');
  const isView = objectType === 'view';

  const columnIndexByFilter = useMemo(() => {
    const map = new Map<string, number>();
    columns.forEach((column, index) => map.set(column.name, index));
    return map;
  }, [columns]);

  const stagedCount = useMemo(() => {
    let count = 0;
    for (const row of Object.values(edits)) count += Object.keys(row).length;
    count += deletedRows.size;
    count += newRows.length;
    return count;
  }, [edits, deletedRows, newRows]);

  const stagedOperations = useMemo((): MutationOperation[] => {
    if (!data) return [];
    const operations: MutationOperation[] = [];
    const pkOf = (row: JsonValue[]): Record<string, JsonValue> => {
      const pk: Record<string, JsonValue> = {};
      for (const key of primaryKey) {
        const index = columnIndexByFilter.get(key);
        if (index !== undefined) pk[key] = row[index] ?? null;
      }
      return pk;
    };
    for (const rowIndex of Array.from(deletedRows)) {
      const row = data.rows[rowIndex];
      if (!row) continue;
      operations.push({ type: 'delete', pk: pkOf(row) });
    }
    for (const [rowIndexText, changes] of Object.entries(edits)) {
      const rowIndex = Number(rowIndexText);
      if (deletedRows.has(rowIndex)) continue;
      const row = data.rows[rowIndex];
      if (!row) continue;
      const filteredChanges: Record<string, JsonValue> = {};
      for (const [column, value] of Object.entries(changes)) {
        const index = columnIndexByFilter.get(column);
        if (index === undefined) continue;
        const original = row[index] ?? null;
        if (original !== value) filteredChanges[column] = value;
      }
      if (Object.keys(filteredChanges).length > 0) {
        operations.push({ type: 'update', pk: pkOf(row), changes: filteredChanges });
      }
    }
    for (const newRow of newRows) {
      const values: Record<string, JsonValue> = {};
      for (const [column, value] of Object.entries(newRow.values)) {
        if (columnIndexByFilter.has(column)) values[column] = value;
      }
      operations.push({ type: 'insert', values });
    }
    return operations;
  }, [data, deletedRows, edits, newRows, primaryKey, columnIndexByFilter]);

  const fetchPage = () => {
    resetStaged();
    setRefreshTick((tick) => tick + 1);
  };

  const changeOffset = (next: number) => {
    setOffset(Math.max(0, next));
    resetStaged();
  };

  const changeLimit = (next: number) => {
    setLimit(next);
    setOffset(0);
    resetStaged();
  };

  const toggleSort = (column: string) => {
    setEditing(null);
    setOffset(0);
    resetStaged();
    setOrder((previous) => {
      if (!previous || previous.column !== column) return { column, direction: 'asc' };
      if (previous.direction === 'asc') return { column, direction: 'desc' };
      return null;
    });
  };

  const startEditing = (rowIndex: number | null, tempId: number | null, column: QueryColumn, columnIndex: number) => {
    if (rowIndex !== null && deletedRows.has(rowIndex)) return;
    const existingNewRow = tempId !== null ? newRows.find((row) => row.tempId === tempId) : undefined;
    if (rowIndex === null && !existingNewRow) return;
    if (rowIndex !== null && !canEditRows) return;
    if (rowIndex === null && !canInsert) return;
    let current: JsonValue | undefined;
    if (rowIndex !== null) {
      current = edits[rowIndex]?.[column.name] !== undefined ? edits[rowIndex][column.name] : data?.rows[rowIndex]?.[columnIndex] ?? null;
    } else {
      current = existingNewRow?.values[column.name];
    }
    setEditing({
      tempId,
      rowIndex,
      column: column.name,
      value: current === null || current === undefined ? '' : editableText(current),
      isNull: current === null && (rowIndex === null ? existingNewRow !== undefined && column.name in (existingNewRow.values || {}) : true),
    });
  };

  const cancelEditing = () => setEditing(null);

  const commitEditing = () => {
    if (!editing) return;
    const { column, tempId, rowIndex, value, isNull } = editing;
    let nextValue: JsonValue = isNull ? null : value;
    const columnInfo = columns.find((entry) => entry.name === column);
    if (columnInfo && isBooleanColumn(columnInfo) && !isNull) {
      const lowered = value.trim().toLowerCase();
      if (lowered === 'true' || lowered === '1') nextValue = 'true';
      else if (lowered === 'false' || lowered === '0') nextValue = 'false';
    }
    setEditing(null);
    if (rowIndex === null && tempId !== null) {
      setNewRows((previous) => previous.map((row) => (row.tempId === tempId ? { ...row, values: { ...row.values, [column]: nextValue } } : row)));
      return;
    }
    if (rowIndex !== null) {
      const columnIndex = columnIndexByFilter.get(column);
      const original = columnIndex !== undefined ? data?.rows[rowIndex]?.[columnIndex] ?? null : null;
      setEdits((previous) => {
        const rowChanges = { ...(previous[rowIndex] || {}) };
        if (original === nextValue) delete rowChanges[column];
        else rowChanges[column] = nextValue;
        const next = { ...previous };
        if (Object.keys(rowChanges).length === 0) delete next[rowIndex];
        else next[rowIndex] = rowChanges;
        return next;
      });
    }
  };

  const toggleDeleteRow = (rowIndex: number) => {
    if (!canDelete) return;
    setEditing(null);
    setDeletedRows((previous) => {
      const next = new Set(previous);
      if (next.has(rowIndex)) next.delete(rowIndex);
      else next.add(rowIndex);
      return next;
    });
  };

  const addNewRow = () => {
    if (!canInsert) return;
    const tempId = tempIdRef.current++;
    setNewRows((previous) => [...previous, { tempId, values: {} }]);
  };

  const removeNewRow = (tempId: number) => {
    setNewRows((previous) => previous.filter((row) => row.tempId !== tempId));
    if (editing?.tempId === tempId) setEditing(null);
  };

  const applyChanges = async () => {
    setApplying(true);
    setApplyError('');
    try {
      const operations = stagedOperations;
      if (operations.length === 0) {
        setReviewOpen(false);
        resetStaged();
        return;
      }
      await rpc.request('table.apply', {
        request: {
          profileId: profile.id,
          database,
          schema,
          table,
          operations,
        },
      });
      setReviewOpen(false);
      resetStaged();
      setNotice(`Applied ${operations.length} change${operations.length === 1 ? '' : 's'}`);
      setRefreshTick((tick) => tick + 1);
    } catch (failure) {
      setApplyError(errorText(failure));
    } finally {
      setApplying(false);
    }
  };

  const applyFilters = () => {
    const normalized = filterRows
      .filter((row) => row.column)
      .map<TableRowFilter>((row) => {
        if (row.operator === 'isNull' || row.operator === 'isNotNull') {
          return { column: row.column, operator: row.operator };
        }
        return { column: row.column, operator: row.operator, value: row.value };
      });
    setAppliedFilters(normalized);
    setOffset(0);
    resetStaged();
    setFiltersOpen(false);
  };

  const clearFilters = () => {
    setFilterRows([]);
    setAppliedFilters([]);
    setOffset(0);
    resetStaged();
  };

  const handleExport = async (format: 'csv' | 'json' | 'sql') => {
    if (!data) return;
    const names = data.columns.map((column) => column.name);
    const base = fileBaseName(`${table}_${offset + 1}-${offset + data.rows.length}`);
    try {
      if (format === 'csv') {
        await saveTextFile(`${base}.csv`, toCsv(names, data.rows), { title: 'Export table data as CSV' });
      } else if (format === 'json') {
        await saveTextFile(`${base}.json`, toJson(names, data.rows), { title: 'Export table data as JSON' });
      } else {
        const qualified = [database && profile.engine === 'clickhouse' ? database : null, schema, table]
          .filter(Boolean)
          .map((part) => `"${String(part).replaceAll('"', '""')}"`)
          .join('.');
        await saveTextFile(`${base}.sql`, toSqlInserts(names, data.rows, qualified || `"${table}"`), { title: 'Export table data as SQL INSERTs' });
      }
    } catch (exportError) {
      setError(errorText(exportError));
    } finally {
      setExportOpen(false);
    }
  };

  const handleFileChosen = async (file: { name: string; content: string } | null) => {
    if (!file) return;
    setImportError('');
    try {
      const lower = file.name.toLowerCase();
      let parsed: { columns: string[]; rows: JsonValue[][] };
      if (lower.endsWith('.json')) parsed = parseJsonRows(file.content);
      else parsed = parseCsv(file.content);
      if (parsed.rows.length === 0) throw new Error('The file contains no data rows');
      const columnSet = new Set(columns.map((column) => column.name));
      const matched = parsed.columns.filter((name) => columnSet.has(name));
      setImportPreview({
        filename: file.name,
        columns: parsed.columns,
        rows: parsed.rows,
        matchedColumns: matched,
      });
    } catch (parseFailure) {
      setImportError(errorText(parseFailure));
    }
  };

  const chooseImportFile = async () => {
    setImportError('');
    try {
      const file = await openTextFile({
        title: 'Import CSV or JSON',
        filters: [{ name: 'Data files', extensions: ['csv', 'tsv', 'txt', 'json'] }],
      });
      await handleFileChosen(file);
    } catch (pickError) {
      setImportError(errorText(pickError));
    }
  };

  const runImport = async () => {
    if (!importPreview) return;
    const matchedIndexes = importPreview.columns.map((name, index) => ({ name, index })).filter((entry) => importPreview.matchedColumns.includes(entry.name));
    if (matchedIndexes.length === 0) {
      setImportError('None of the file columns match the table columns');
      return;
    }
    const total = importPreview.rows.length;
    const chunkSize = 200;
    setImportError('');
    setImporting({ done: 0, total });
    try {
      const columnsToSend = matchedIndexes.map((entry) => entry.name);
      for (let start = 0; start < total; start += chunkSize) {
        const chunk = importPreview.rows.slice(start, start + chunkSize).map((row) => matchedIndexes.map((entry) => row[entry.index] ?? null));
        await rpc.request('table.import', {
          request: {
            profileId: profile.id,
            database,
            schema,
            table,
            columns: columnsToSend,
            rows: chunk,
          },
        });
        setImporting({ done: Math.min(total, start + chunk.length), total });
      }
      setImportPreview(null);
      setNotice(`Imported ${total} row${total === 1 ? '' : 's'}`);
      setRefreshTick((tick) => tick + 1);
    } catch (importFailure) {
      setImportError(errorText(importFailure));
    } finally {
      setImporting(null);
    }
  };

  const columnWidths = useMemo(() => {
    const sample = (data?.rows || []).slice(0, 60);
    return columns.map((column, columnIndex) => {
      let widest = column.name.length + 2;
      for (const row of sample) {
        widest = Math.max(widest, Math.min(cellDisplay(row[columnIndex]).length, 60));
      }
      for (const newRow of newRows) {
        const value = newRow.values[column.name];
        if (value !== undefined) widest = Math.max(widest, Math.min(cellDisplay(value).length, 60));
      }
      return Math.max(110, Math.min(360, Math.floor(widest * 7.2 + 24)));
    });
  }, [columns, data, newRows]);

  const totalWidth = ROW_NUMBER_WIDTH + columnWidths.reduce((sum, width) => sum + width, 0) + ACTION_WIDTH;
  const baseRowCount = data?.rows.length || 0;
  const totalRows = baseRowCount + newRows.length;
  const startIndex = Math.max(0, Math.floor(scrollTop / ROW_HEIGHT) - 6);
  const visibleCount = Math.ceil(viewportHeight / ROW_HEIGHT) + 12;
  const endIndex = Math.min(totalRows, startIndex + visibleCount);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const selectedValue = useMemo(() => {
    if (!selected || !data) return null;
    const [rowKind, rowIdText] = selected.rowKey.split(':');
    const column = columns[selected.colIndex];
    if (!column) return null;
    const rowIndex = Number(rowIdText);
    if (rowKind === 'r') {
      if (edits[rowIndex] && column.name in edits[rowIndex]) return edits[rowIndex][column.name];
      return data.rows[rowIndex]?.[selected.colIndex] ?? null;
    }
    if (rowKind === 'n') {
      const row = newRows.find((entry) => entry.tempId === rowIndex);
      return row?.values[column.name] ?? null;
    }
    return null;
  }, [selected, data, columns, edits, newRows]);

  const copySelected = async () => {
    const ok = await copyText(selectedValue === null ? 'NULL' : formatCellValue(selectedValue));
    if (ok) {
      setCopied(true);
      setTimeout(() => setCopied(false), 1200);
    }
  };

  const rowKeyFor = (rowIndex: number) => (rowIndex < baseRowCount ? `r:${rowIndex}` : `n:${newRows[rowIndex - baseRowCount]?.tempId ?? 0}`);

  return (
    <div className="table-tab">
      <div className="tab-toolbar">
        <div className="tab-toolbar-left">
          <span className="table-title">
            {schema ? `${schema}.` : database && profile.engine === 'clickhouse' ? `${database}.` : ''}{table}
          </span>
          {isView ? <span className="db-badge">view</span> : null}
          {data ? (
            <span className="table-meta">
              {data.estimatedRows !== null && data.estimatedRows !== undefined ? `≈ ${formatNumber(data.estimatedRows)} rows` : ''}
              {data.sizeBytes !== null && data.sizeBytes !== undefined ? ` · ${formatBytes(data.sizeBytes)}` : ''}
            </span>
          ) : null}
          {readOnly ? <span className="db-badge readonly">read-only</span> : null}
          {!isView && !hasPrimaryKey && data ? <span className="table-hint">No primary key — rows are read-only</span> : null}
          {notice ? <span className="table-notice">{notice}</span> : null}
        </div>
        <div className="tab-toolbar-right">
          <button className="db-icon-btn" title="Refresh" onClick={fetchPage} disabled={loading}>
            {loading ? <span className="db-spinner" /> : <IconRefresh size={14} />}
          </button>
          {canInsert ? (
            <button className="db-btn secondary small" onClick={addNewRow} title="Add a new row">
              <IconPlus size={12} /> Add row
            </button>
          ) : null}
          {stagedCount > 0 ? (
            <>
              <button className="db-btn secondary small" onClick={resetStaged} disabled={applying}>
                Revert
              </button>
              <button className="db-btn small" onClick={() => { setApplyError(''); setReviewOpen(true); }} disabled={applying}>
                <IconSave size={12} /> Save ({stagedCount})
              </button>
            </>
          ) : null}
          {canInsert ? (
            <>
              <button className="db-btn secondary small" onClick={() => void chooseImportFile()} title="Import CSV or JSON">
                <IconUpload size={12} /> Import
              </button>
            </>
          ) : null}
          <div className="export-wrap">
            <button className="db-btn secondary small" onClick={() => setExportOpen((open) => !open)} disabled={!data || data.rows.length === 0}>
              <IconDownload size={12} /> Export
            </button>
            {exportOpen ? (
              <div className="export-menu">
                <button onClick={() => void handleExport('csv')}>CSV (.csv)</button>
                <button onClick={() => void handleExport('json')}>JSON (.json)</button>
                <button onClick={() => void handleExport('sql')}>SQL INSERTs (.sql)</button>
              </div>
            ) : null}
          </div>
        </div>
      </div>

      <div className="grid-toolbar">
        <button className={`db-btn secondary small${appliedFilters.length > 0 ? ' active-filter' : ''}`} onClick={() => setFiltersOpen((open) => !open)}>
          <IconFilter size={12} /> Filters{appliedFilters.length > 0 ? ` (${appliedFilters.length})` : ''}
        </button>
        {order ? (
          <button className="db-btn ghost small" onClick={() => { setOrder(null); setOffset(0); resetStaged(); }} title="Clear sorting">
            Sort: {order.column} {order.direction === 'asc' ? '↑' : '↓'} <IconX size={10} />
          </button>
        ) : null}
        {appliedFilters.map((filter, index) => (
          <span className="active-filter-chip" key={`${filter.column}-${index}`}>
            {filter.column} {OPERATORS.find((entry) => entry.value === filter.operator)?.label || filter.operator}
            {filter.operator !== 'isNull' && filter.operator !== 'isNotNull' ? ` ${filter.value ?? ''}` : ''}
          </span>
        ))}
        <span style={{ flex: 1 }} />
        {capabilities && !capabilities.transactions ? <span className="table-hint">No transactions on this engine — changes apply directly</span> : null}
      </div>

      {filtersOpen ? (
        <div className="filter-panel">
          {filterRows.length === 0 ? <div className="table-hint">No filter conditions. Add one below.</div> : null}
          {filterRows.map((row, index) => {
            const isNullOp = row.operator === 'isNull' || row.operator === 'isNotNull';
            return (
              <div className="filter-row" key={index}>
                <select
                  className="db-select"
                  value={row.column}
                  onChange={(event) => setFilterRows((previous) => previous.map((entry, entryIndex) => (entryIndex === index ? { ...entry, column: event.target.value } : entry)))}
                >
                  {columns.map((column) => (
                    <option key={column.name} value={column.name}>{column.name}</option>
                  ))}
                </select>
                <select
                  className="db-select"
                  value={row.operator}
                  onChange={(event) => setFilterRows((previous) => previous.map((entry, entryIndex) => (entryIndex === index ? { ...entry, operator: event.target.value as FilterRow['operator'] } : entry)))}
                >
                  {OPERATORS.map((operator) => (
                    <option key={operator.value} value={operator.value}>{operator.label}</option>
                  ))}
                </select>
                {!isNullOp ? (
                  <input
                    className="db-input"
                    value={row.value}
                    placeholder="Value"
                    onChange={(event) => setFilterRows((previous) => previous.map((entry, entryIndex) => (entryIndex === index ? { ...entry, value: event.target.value } : entry)))}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') applyFilters();
                    }}
                  />
                ) : (
                  <span className="filter-null-spacer" />
                )}
                <button className="db-icon-btn" title="Remove filter" onClick={() => setFilterRows((previous) => previous.filter((_entry, entryIndex) => entryIndex !== index))}>
                  <IconX size={12} />
                </button>
              </div>
            );
          })}
          <div className="filter-actions">
            <button
              className="db-btn secondary small"
              disabled={columns.length === 0}
              onClick={() => {
                const firstColumn = columns[0]?.name || '';
                setFilterRows((previous) => [...previous, { column: firstColumn, operator: 'contains', value: '' }]);
              }}
            >
              <IconPlus size={11} /> Add condition
            </button>
            <span style={{ flex: 1 }} />
            <button className="db-btn secondary small" onClick={clearFilters}>Clear</button>
            <button className="db-btn small" onClick={applyFilters} disabled={loading}>Apply filters</button>
          </div>
        </div>
      ) : null}

      {error ? (
        <div className="db-error-banner">
          <IconWarning size={14} />
          <span>{error}</span>
        </div>
      ) : null}

      <div className="table-grid-wrap">
        <div
          className="table-grid"
          ref={gridRef}
          onScroll={(event) => setScrollTop(event.currentTarget.scrollTop)}
        >
          <div className="grid-header" style={{ width: Math.max(totalWidth, 600) }}>
            <div className="grid-cell grid-row-number grid-header-cell">#</div>
            {columns.map((column, index) => {
              const sorted = order?.column === column.name;
              return (
                <div
                  className="grid-cell grid-header-cell sortable"
                  style={{ width: columnWidths[index] }}
                  key={`${column.name}-${index}`}
                  title={`${column.name} · ${column.dataType || 'unknown type'}${column.isPrimaryKey ? ' · PK' : ''}`}
                  onClick={() => toggleSort(column.name)}
                >
                  <span className="grid-header-name">{column.name}</span>
                  {column.isPrimaryKey ? <span className="grid-pk">PK</span> : null}
                  <span className="grid-sort-indicator">{sorted ? (order.direction === 'asc' ? '▲' : '▼') : ''}</span>
                </div>
              );
            })}
            <div className="grid-header-cell grid-action-cell" style={{ width: ACTION_WIDTH }} />
          </div>
          {loading && !data ? (
            <div className="grid-loading"><span className="db-spinner" /> Loading rows…</div>
          ) : !data ? null : totalRows === 0 ? (
            <div className="grid-empty">No rows{appliedFilters.length > 0 ? ' match the current filters' : ''}</div>
          ) : (
            <div className="grid-body" style={{ height: totalRows * ROW_HEIGHT, width: Math.max(totalWidth, 600) }}>
              <div style={{ position: 'absolute', top: startIndex * ROW_HEIGHT, left: 0, right: 0 }}>
                {Array.from({ length: Math.max(0, endIndex - startIndex) }, (_value, offsetIndex) => {
                  const rowIndex = startIndex + offsetIndex;
                  const isNew = rowIndex >= baseRowCount;
                  const newRow = isNew ? newRows[rowIndex - baseRowCount] : undefined;
                  const row = !isNew ? data.rows[rowIndex] : [];
                  const isDeleted = !isNew && deletedRows.has(rowIndex);
                  const rowKey = rowKeyFor(rowIndex);
                  const rowEdits = !isNew ? edits[rowIndex] || {} : {};
                  return (
                    <div className={`grid-row${isDeleted ? ' row-deleted' : ''}${isNew ? ' row-new' : ''}`} style={{ height: ROW_HEIGHT, width: Math.max(totalWidth, 600) }} key={isNew ? `new-${newRow?.tempId}` : rowIndex}>
                      <div className="grid-cell grid-row-number">{isNew ? '+' : rowIndex + 1}</div>
                      {columns.map((column, columnIndex) => {
                        const hasStaged = !isNew && column.name in rowEdits;
                        const value = isNew
                          ? newRow?.values[column.name]
                          : hasStaged
                            ? rowEdits[column.name]
                            : row[columnIndex] ?? null;
                        const isUndefinedNew = isNew && !(column.name in (newRow?.values || {}));
                        const isEditingCell = editing && editing.column === column.name && (isNew ? editing.tempId === newRow?.tempId : editing.rowIndex === rowIndex);
                        const isSelected = selected?.rowKey === rowKey && selected.colIndex === columnIndex;
                        const originalValue = !isNew && hasStaged ? row[columnIndex] ?? null : undefined;
                        return (
                          <div
                            className={`grid-cell${isSelected ? ' selected' : ''}${hasStaged ? ' edited' : ''}${!isNew && value === null && !isEditingCell ? ' db-null' : ''}${isDeleted ? ' deleted-cell' : ''}`}
                            style={{ width: columnWidths[columnIndex] }}
                            key={column.name}
                            title={hasStaged ? `Original: ${formatCellValue(originalValue)}` : cellDisplay(value)}
                            onClick={() => setSelected({ rowKey, colIndex: columnIndex })}
                            onDoubleClick={() => startEditing(isNew ? null : rowIndex, isNew ? newRow?.tempId ?? null : null, column, columnIndex)}
                          >
                            {isEditingCell && editing ? (
                              isBooleanColumn(column) && !editing.isNull ? (
                                <select
                                  className="grid-cell-editor"
                                  autoFocus
                                  value={editing.value.toLowerCase() === 'true' || editing.value === '1' ? 'true' : editing.value.toLowerCase() === 'false' || editing.value === '0' ? 'false' : ''}
                                  onChange={(event) => setEditing({ ...editing, value: event.target.value })}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') commitEditing();
                                    if (event.key === 'Escape') cancelEditing();
                                  }}
                                >
                                  <option value="">(choose)</option>
                                  <option value="true">true</option>
                                  <option value="false">false</option>
                                </select>
                              ) : (
                                <input
                                  className="grid-cell-editor"
                                  autoFocus
                                  disabled={editing.isNull}
                                  placeholder={editing.isNull ? 'NULL' : column.dataType || 'value'}
                                  inputMode={isNumericColumn(column) ? 'decimal' : 'text'}
                                  value={editing.isNull ? '' : editing.value}
                                  onChange={(event) => setEditing({ ...editing, value: event.target.value })}
                                  onKeyDown={(event) => {
                                    if (event.key === 'Enter') {
                                      event.preventDefault();
                                      commitEditing();
                                    } else if (event.key === 'Escape') {
                                      event.preventDefault();
                                      cancelEditing();
                                    }
                                  }}
                                />
                              )
                            ) : isUndefinedNew ? (
                              <span className="cell-placeholder">{canInsert ? '—' : ''}</span>
                            ) : value === null || value === undefined ? (
                              'NULL'
                            ) : (
                              cellDisplay(value)
                            )}
                          </div>
                        );
                      })}
                      <div className="grid-cell grid-action-cell" style={{ width: ACTION_WIDTH }}>
                        {isNew ? (
                          <button className="row-action-btn" title="Remove new row" onClick={() => removeNewRow(newRow?.tempId ?? -1)}>
                            <IconX size={12} />
                          </button>
                        ) : isDeleted ? (
                          <button className="row-action-btn" title="Undo delete" onClick={() => toggleDeleteRow(rowIndex)}>
                            ↺
                          </button>
                        ) : canDelete ? (
                          <button className="row-action-btn danger" title="Delete row (staged)" onClick={() => toggleDeleteRow(rowIndex)}>
                            <IconTrash size={12} />
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        <div className="table-bottom-bar">
          {editing ? (
            <div className="edit-bar">
              <span className="edit-bar-label">
                {editing.column}
                <span className="edit-bar-type">
                  {columns.find((column) => column.name === editing.column)?.dataType || ''}
                </span>
              </span>
              <label className="db-checkbox">
                <input
                  type="checkbox"
                  checked={editing.isNull}
                  onChange={(event) => setEditing({ ...editing, isNull: event.target.checked })}
                />
                NULL
              </label>
              <span style={{ flex: 1 }} />
              <span className="table-hint"><span className="db-kbd">Enter</span> apply · <span className="db-kbd">Esc</span> cancel</span>
              <button className="db-btn secondary small" onClick={cancelEditing}>Cancel</button>
              <button className="db-btn small" onClick={commitEditing}>Apply cell</button>
            </div>
          ) : selected ? (
            <div className="edit-bar">
              <span className="edit-bar-label">{columns[selected.colIndex]?.name}</span>
              <span className="edit-bar-value" title={selectedValue === null ? 'NULL' : formatCellValue(selectedValue)}>
                {selectedValue === null || selectedValue === undefined ? <span className="db-null">NULL</span> : formatCellValue(selectedValue)}
              </span>
              <span style={{ flex: 1 }} />
              <span className="table-hint">{canEditRows || canInsert ? 'Double-click a cell to edit' : ''}</span>
              <button className="db-btn secondary small" onClick={() => void copySelected()}>
                <IconCopy size={11} /> {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          ) : (
            <div className="edit-bar">
              <span className="table-hint">
                {canEditRows || canInsert ? 'Double-click a cell to edit. Changes are staged until you press Save.' : 'This table is read-only.'}
              </span>
            </div>
          )}
          <div className="pagination-bar">
            <span className="table-hint">
              {data && data.rows.length > 0 ? `${offset + 1}–${offset + data.rows.length}` : '0 rows'}
              {data?.hasMore ? '+' : ''}
            </span>
            <select className="db-select page-size" value={limit} onChange={(event) => changeLimit(Number(event.target.value))}>
              {[25, 50, 100, 200, 500].map((size) => (
                <option key={size} value={size}>{size} / page</option>
              ))}
            </select>
            <button className="db-btn secondary small" disabled={offset === 0 || loading} onClick={() => changeOffset(Math.max(0, offset - limit))}>Prev</button>
            <button className="db-btn secondary small" disabled={!data?.hasMore || loading} onClick={() => changeOffset(offset + limit)}>Next</button>
          </div>
        </div>
      </div>

      {importError && !importPreview ? (
        <div className="db-error-banner" style={{ margin: '6px 8px' }}>
          <IconWarning size={14} />
          <span>{importError}</span>
          <button className="db-icon-btn" onClick={() => setImportError('')}><IconX size={12} /></button>
        </div>
      ) : null}

      {reviewOpen ? (
        <Modal
          title="Review changes before applying"
          onClose={() => { if (!applying) setReviewOpen(false); }}
          width={640}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => setReviewOpen(false)} disabled={applying}>Cancel</button>
              <button className="db-btn" onClick={() => void applyChanges()} disabled={applying}>
                {applying ? <span className="db-spinner" /> : null}
                Apply {stagedOperations.length} change{stagedOperations.length === 1 ? '' : 's'}
              </button>
            </>
          }
        >
          {!capabilities?.transactions ? (
            <div className="db-notice" style={{ marginBottom: 8 }}>
              This engine does not support transactions. Changes are applied one by one.
            </div>
          ) : (
            <div className="db-notice" style={{ marginBottom: 8, background: 'rgba(78,154,241,0.12)', color: 'var(--db-accent)' }}>
              All changes are applied in a single transaction; if one fails, the whole batch is rolled back.
            </div>
          )}
          <div className="review-list">
            {stagedOperations.map((operation, index) => {
              if (operation.type === 'delete') {
                return (
                  <div className="review-item" key={index}>
                    <span className="review-op delete">DELETE</span>
                    <span className="db-mono">where {JSON.stringify(operation.pk)}</span>
                  </div>
                );
              }
              if (operation.type === 'update') {
                return (
                  <div className="review-item" key={index}>
                    <span className="review-op update">UPDATE</span>
                    <div>
                      <div className="db-mono">where {JSON.stringify(operation.pk)}</div>
                      {Object.entries(operation.changes).map(([column, value]) => (
                        <div className="review-change" key={column}>
                          <span className="db-mono">{column}</span> → <strong>{value === null ? 'NULL' : formatCellValue(value)}</strong>
                        </div>
                      ))}
                    </div>
                  </div>
                );
              }
              return (
                <div className="review-item" key={index}>
                  <span className="review-op insert">INSERT</span>
                  <span className="db-mono">{JSON.stringify(operation.values)}</span>
                </div>
              );
            })}
          </div>
          {applyError ? (
            <div className="db-error-banner">
              <IconWarning size={14} />
              <span>{applyError}</span>
            </div>
          ) : null}
        </Modal>
      ) : null}

      {importPreview ? (
        <Modal
          title="Import data"
          onClose={() => { if (!importing) { setImportPreview(null); setImportError(''); } }}
          width={620}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => { setImportPreview(null); setImportError(''); }} disabled={Boolean(importing)}>Cancel</button>
              <button className="db-btn" onClick={() => void runImport()} disabled={Boolean(importing) || importPreview.matchedColumns.length === 0}>
                {importing ? <span className="db-spinner" /> : null}
                {importing ? `Importing ${importing.done} / ${importing.total}` : `Import ${importPreview.rows.length} rows`}
              </button>
            </>
          }
        >
          <div className="db-field">
            <label>File</label>
            <div>{importPreview.filename} · {importPreview.rows.length} rows</div>
          </div>
          <div className="db-field">
            <label>Column mapping</label>
            <div className="import-columns">
              {importPreview.columns.map((name) => {
                const matched = importPreview.matchedColumns.includes(name);
                return (
                  <span className={`import-column${matched ? ' matched' : ''}`} key={name}>
                    {name} {matched ? '✓' : '(skipped)'}
                  </span>
                );
              })}
            </div>
            {importPreview.matchedColumns.length === 0 ? (
              <span className="db-inline-error">None of the file columns match the table columns. Check the header names.</span>
            ) : null}
          </div>
          <div className="db-field">
            <label>Preview</label>
            <div className="import-preview">
              <ResultGrid
                columns={importPreview.matchedColumns.map((name) => ({ name, dataType: '' }))}
                rows={importPreview.rows.slice(0, 8).map((row) =>
                  importPreview.columns
                    .map((name, index) => ({ name, index }))
                    .filter((entry) => importPreview.matchedColumns.includes(entry.name))
                    .map((entry) => row[entry.index] ?? null)
                )}
              />
            </div>
          </div>
          {importError ? (
            <div className="db-error-banner">
              <IconWarning size={14} />
              <span>{importError}</span>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
