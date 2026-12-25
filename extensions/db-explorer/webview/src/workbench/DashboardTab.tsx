import { useCallback, useEffect, useMemo, useState } from 'react';
import type { ChartWidget, DbProfile, QueryColumn, StatementResult } from '../../../shared/types';
import { rpc } from '../rpc';
import { ChartView, type ChartKind } from '../components/ChartView';
import { Modal } from '../components/Modal';
import { IconChart, IconDashboard, IconDownload, IconPencil, IconPlus, IconRefresh, IconTrash, IconUpload, IconWarning } from '../components/Icons';
import { formatDuration } from '../lib/format';
import { openTextFile, saveTextFile } from '../lib/transfer';

interface DashboardTabProps {
  profile: DbProfile;
  widgets: ChartWidget[];
  onDashboardChange: (widgets: ChartWidget[]) => Promise<void>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function newId(): string {
  return `w-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

function normalizeImportedWidgets(input: unknown): ChartWidget[] {
  let raw: unknown = input;
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
    const record = raw as Record<string, unknown>;
    raw = record.widgets ?? record.dashboard ?? null;
  }
  if (!Array.isArray(raw)) throw new Error('Invalid widgets file: expected an array of widgets');
  const widgets: ChartWidget[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const entry = item as Record<string, unknown>;
    const sql = typeof entry.sql === 'string' ? entry.sql : '';
    if (!sql.trim()) continue;
    const chartType = entry.chartType === 'bar' || entry.chartType === 'line' || entry.chartType === 'pie' || entry.chartType === 'doughnut'
      ? entry.chartType
      : 'bar';
    widgets.push({
      id: typeof entry.id === 'string' && entry.id ? entry.id : newId(),
      title: typeof entry.title === 'string' && entry.title.trim() ? entry.title.trim() : 'Untitled chart',
      sql,
      chartType,
      xColumn: typeof entry.xColumn === 'string' ? entry.xColumn : '',
      yColumn: typeof entry.yColumn === 'string' ? entry.yColumn : '',
    });
  }
  if (widgets.length === 0) throw new Error('No chart widgets found in the file');
  return widgets;
}

function WidgetCard({
  profileId,
  widget,
  refreshTick,
  onEdit,
  onDelete,
}: {
  profileId: string;
  widget: ChartWidget;
  refreshTick: number;
  onEdit: () => void;
  onDelete: () => void;
}) {
  const [result, setResult] = useState<StatementResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [localTick, setLocalTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setLoading(true);
      setError('');
      try {
        const response = await rpc.request<{ results: StatementResult[] }>('query.run', {
          profileId,
          sql: widget.sql,
          skipHistory: true,
        });
        if (cancelled) return;
        const first = response.results[0];
        if (!first) throw new Error('Query returned no result');
        if (!first.ok) throw new Error(first.error || 'Query failed');
        setResult(first);
      } catch (failure) {
        if (!cancelled) setError(errorText(failure));
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, [profileId, widget.sql, refreshTick, localTick]);

  const axes = useMemo(() => {
    if (!result) return null;
    const columns = result.columns;
    if (columns.length === 0) return null;
    let xIndex = columns.findIndex((column) => column.name === widget.xColumn);
    let yIndex = columns.findIndex((column) => column.name === widget.yColumn);
    if (xIndex < 0) xIndex = 0;
    if (yIndex < 0) yIndex = columns.length > 1 ? 1 : 0;
    return { xIndex, yIndex };
  }, [result, widget.xColumn, widget.yColumn]);

  return (
    <div className="dash-card">
      <div className="dash-card-header">
        <span className="dash-card-title" title={widget.title}>{widget.title || 'Untitled chart'}</span>
        <span style={{ flex: 1 }} />
        <button className="db-icon-btn" title="Refresh" onClick={() => setLocalTick((tick) => tick + 1)} disabled={loading}>
          {loading ? <span className="db-spinner" /> : <IconRefresh size={12} />}
        </button>
        <button className="db-icon-btn" title="Edit widget" onClick={onEdit}><IconPencil size={12} /></button>
        <button className="db-icon-btn" title="Delete widget" onClick={onDelete}><IconTrash size={12} /></button>
      </div>
      <div className="dash-card-body">
        {error ? (
          <div className="db-error-banner"><IconWarning size={13} /><span>{error}</span></div>
        ) : result && axes && result.columns.length > 0 ? (
          <ChartView
            chartType={widget.chartType}
            labels={result.rows.map((row) => row[axes.xIndex] ?? null)}
            values={result.rows.map((row) => row[axes.yIndex] ?? null)}
            label={result.columns[axes.yIndex]?.name || 'Value'}
            height={210}
          />
        ) : loading ? (
          <div className="db-empty"><span className="db-spinner" /></div>
        ) : (
          <div className="db-empty">No chartable result</div>
        )}
      </div>
      {result ? (
        <div className="dash-card-footer">
          {result.rowCount} row{result.rowCount === 1 ? '' : 's'} · {formatDuration(result.elapsedMs)}
        </div>
      ) : null}
    </div>
  );
}

function WidgetEditor({
  profile,
  widget,
  onClose,
  onSave,
}: {
  profile: DbProfile;
  widget: ChartWidget | null;
  onClose: () => void;
  onSave: (widget: ChartWidget) => void;
}) {
  const [title, setTitle] = useState(widget?.title || '');
  const [sql, setSql] = useState(widget?.sql || 'SELECT 1');
  const [chartType, setChartType] = useState<ChartKind>(widget?.chartType || 'bar');
  const [xColumn, setXColumn] = useState(widget?.xColumn || '');
  const [yColumn, setYColumn] = useState(widget?.yColumn || '');
  const [columns, setColumns] = useState<QueryColumn[]>([]);
  const [preview, setPreview] = useState<StatementResult | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadColumns = async () => {
    if (!sql.trim()) return;
    setLoading(true);
    setError('');
    try {
      const response = await rpc.request<{ results: StatementResult[] }>('query.run', {
        profileId: profile.id,
        sql,
        skipHistory: true,
      });
      const first = response.results[0];
      if (!first) throw new Error('No result');
      if (!first.ok) throw new Error(first.error || 'Query failed');
      setColumns(first.columns);
      setPreview(first);
      if (!xColumn && first.columns[0]) setXColumn(first.columns[0].name);
      if (!yColumn && first.columns.length > 1) setYColumn(first.columns[1].name);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setLoading(false);
    }
  };

  const save = () => {
    if (!title.trim()) {
      setError('Title is required');
      return;
    }
    if (!sql.trim()) {
      setError('SQL is required');
      return;
    }
    onSave({
      id: widget?.id || newId(),
      title: title.trim(),
      sql,
      chartType,
      xColumn: xColumn || (columns[0]?.name ?? ''),
      yColumn: yColumn || (columns[1]?.name ?? columns[0]?.name ?? ''),
    });
  };

  return (
    <Modal
      title={widget ? 'Edit widget' : 'Add chart widget'}
      onClose={onClose}
      width={620}
      footer={
        <>
          <button className="db-btn secondary" onClick={() => void loadColumns()} disabled={loading || !sql.trim()}>
            {loading ? <span className="db-spinner" /> : null}
            Run & load columns
          </button>
          <span style={{ flex: 1 }} />
          <button className="db-btn secondary" onClick={onClose}>Cancel</button>
          <button className="db-btn" onClick={save}>Save widget</button>
        </>
      }
    >
      <div className="db-field">
        <label>Title</label>
        <input className="db-input" value={title} onChange={(event) => setTitle(event.target.value)} autoFocus placeholder="Revenue by month" />
      </div>
      <div className="db-field">
        <label>SQL query</label>
        <textarea className="db-textarea" rows={5} value={sql} onChange={(event) => setSql(event.target.value)} />
      </div>
      <div className="db-grid-3">
        <div className="db-field">
          <label>Chart type</label>
          <select className="db-select" value={chartType} onChange={(event) => setChartType(event.target.value as ChartKind)}>
            <option value="bar">Bar</option>
            <option value="line">Line</option>
            <option value="pie">Pie</option>
            <option value="doughnut">Doughnut</option>
          </select>
        </div>
        <div className="db-field">
          <label>X column</label>
          {columns.length > 0 ? (
            <select className="db-select" value={xColumn} onChange={(event) => setXColumn(event.target.value)}>
              {columns.map((column) => (
                <option key={column.name} value={column.name}>{column.name}</option>
              ))}
            </select>
          ) : (
            <input className="db-input" value={xColumn} onChange={(event) => setXColumn(event.target.value)} placeholder="Load columns or type a name" />
          )}
        </div>
        <div className="db-field">
          <label>Y column</label>
          {columns.length > 0 ? (
            <select className="db-select" value={yColumn} onChange={(event) => setYColumn(event.target.value)}>
              {columns.map((column) => (
                <option key={column.name} value={column.name}>{column.name}</option>
              ))}
            </select>
          ) : (
            <input className="db-input" value={yColumn} onChange={(event) => setYColumn(event.target.value)} placeholder="Load columns or type a name" />
          )}
        </div>
      </div>
      {preview && preview.columns.length >= 2 && xColumn && yColumn ? (
        <div className="dash-preview">
          <ChartView
            chartType={chartType}
            labels={preview.rows.slice(0, 50).map((row) => row[preview.columns.findIndex((column) => column.name === xColumn)] ?? null)}
            values={preview.rows.slice(0, 50).map((row) => row[preview.columns.findIndex((column) => column.name === yColumn)] ?? null)}
            label={yColumn}
            height={200}
          />
        </div>
      ) : null}
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </Modal>
  );
}

export function DashboardTab({ profile, widgets, onDashboardChange }: DashboardTabProps) {
  const [editor, setEditor] = useState<{ widget: ChartWidget | null } | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(''), 4000);
    return () => clearTimeout(timer);
  }, [notice]);

  const persist = useCallback(async (next: ChartWidget[]) => {
    setError('');
    try {
      await onDashboardChange(next);
    } catch (failure) {
      setError(errorText(failure));
    }
  }, [onDashboardChange]);

  const saveWidget = async (widget: ChartWidget) => {
    const existing = widgets.find((entry) => entry.id === widget.id);
    const next = existing ? widgets.map((entry) => (entry.id === widget.id ? widget : entry)) : [...widgets, widget];
    setEditor(null);
    await persist(next);
  };

  const removeWidget = async (id: string) => {
    await persist(widgets.filter((entry) => entry.id !== id));
  };

  const exportWidgets = async () => {
    setError('');
    try {
      const saved = await saveTextFile(
        'db-explorer-widgets.json',
        JSON.stringify({ type: 'db-explorer.dashboard', version: 1, widgets }, null, 2),
        { title: 'Export dashboard widgets', filters: [{ name: 'JSON', extensions: ['json'] }] }
      );
      if (saved) setNotice(`Exported ${widgets.length} widget${widgets.length === 1 ? '' : 's'}`);
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  const importWidgets = async () => {
    setError('');
    try {
      const file = await openTextFile({
        title: 'Import dashboard widgets',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!file) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(file.content);
      } catch (parseError) {
        throw new Error(`Invalid JSON: ${parseError instanceof Error ? parseError.message : String(parseError)}`);
      }
      const imported = normalizeImportedWidgets(parsed);
      const next = [...widgets];
      let added = 0;
      let updated = 0;
      for (const widget of imported) {
        const index = next.findIndex((entry) => entry.id === widget.id);
        if (index >= 0) {
          next[index] = widget;
          updated += 1;
        } else {
          next.push(widget);
          added += 1;
        }
      }
      await persist(next);
      setNotice(`Imported ${imported.length} widget${imported.length === 1 ? '' : 's'} (${added} added, ${updated} updated)`);
    } catch (failure) {
      setError(errorText(failure));
    }
  };

  const isRedis = profile.engine === 'redis';

  return (
    <div className="dashboard-tab">
      <div className="tab-toolbar">
        <div className="tab-toolbar-left">
          <span className="table-title"><IconDashboard size={13} /> Dashboard</span>
          <span className="table-meta">{widgets.length} widget{widgets.length === 1 ? '' : 's'}</span>
        </div>
        <div className="tab-toolbar-right">
          {notice ? <span className="table-notice">{notice}</span> : null}
          <button className="db-btn secondary small" onClick={() => void exportWidgets()} title="Export widgets as JSON">
            <IconDownload size={12} /> Export
          </button>
          <button className="db-btn secondary small" onClick={() => void importWidgets()} title="Import widgets from JSON">
            <IconUpload size={12} /> Import
          </button>
          <button className="db-btn secondary small" onClick={() => setRefreshTick((tick) => tick + 1)}>
            <IconRefresh size={12} /> Refresh all
          </button>
          <button className="db-btn small" onClick={() => setEditor({ widget: null })}>
            <IconPlus size={12} /> Add widget
          </button>
        </div>
      </div>
      {isRedis ? (
        <div className="db-notice" style={{ margin: '6px 8px' }}>Dashboards run SQL queries and are available for PostgreSQL, SQLite and ClickHouse connections.</div>
      ) : null}
      {error ? <div className="db-error-banner" style={{ margin: '6px 8px' }}><IconWarning size={14} /><span>{error}</span></div> : null}
      {widgets.length === 0 ? (
        <div className="db-empty">
          <IconChart size={28} />
          <div>No widgets yet</div>
          <div className="table-hint">Add a widget with a SQL query, then pick the X and Y columns to chart it.</div>
          <button className="db-btn" onClick={() => setEditor({ widget: null })}>
            <IconPlus size={12} /> Add widget
          </button>
        </div>
      ) : (
        <div className="dash-grid">
          {widgets.map((widget) => (
            <WidgetCard
              key={widget.id}
              profileId={profile.id}
              widget={widget}
              refreshTick={refreshTick}
              onEdit={() => setEditor({ widget })}
              onDelete={() => void removeWidget(widget.id)}
            />
          ))}
        </div>
      )}
      {editor ? (
        <WidgetEditor
          profile={profile}
          widget={editor.widget}
          onClose={() => setEditor(null)}
          onSave={(widget) => void saveWidget(widget)}
        />
      ) : null}
    </div>
  );
}
