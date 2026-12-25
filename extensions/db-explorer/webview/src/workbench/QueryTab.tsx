import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { basicSetup } from 'codemirror';
import { Compartment, EditorState } from '@codemirror/state';
import { EditorView, keymap } from '@codemirror/view';
import { sql as sqlLanguage, PostgreSQL, SQLite, StandardSQL, MySQL, type SQLDialect } from '@codemirror/lang-sql';
import { HighlightStyle, syntaxHighlighting } from '@codemirror/language';
import { tags } from '@lezer/highlight';
import type {
  DbProfile,
  HistoryEntry,
  SavedQuery,
  StatementResult,
  TreeNode,
} from '../../../shared/types';
import { rpc } from '../rpc';
import { ResultGrid } from '../components/ResultGrid';
import { ChartView, type ChartKind } from '../components/ChartView';
import { Modal } from '../components/Modal';
import {
  IconChart,
  IconCode,
  IconDownload,
  IconHistory,
  IconPlay,
  IconSave,
  IconStop,
  IconTrash,
  IconWarning,
  IconX,
} from '../components/Icons';
import { copyText, fileBaseName, openTextFile, saveTextFile, toCsv, toJson } from '../lib/transfer';
import { formatDuration, formatTimestamp, truncateMiddle } from '../lib/format';

interface QueryTabProps {
  profile: DbProfile;
  initialSql?: string;
  initialDatabase?: string;
  initialSchema?: string;
}

function dialectFor(engine: DbProfile['engine']): SQLDialect {
  if (engine === 'postgres') return PostgreSQL;
  if (engine === 'sqlite') return SQLite;
  if (engine === 'clickhouse') return MySQL;
  return StandardSQL;
}

function themeIsDark(): boolean {
  const styles = getComputedStyle(document.body);
  const background = styles.backgroundColor;
  const match = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(background);
  if (!match) return true;
  const luminance = (Number(match[1]) * 299 + Number(match[2]) * 587 + Number(match[3]) * 114) / 1000;
  return luminance < 128;
}

function editorTheme(dark: boolean) {
  return EditorView.theme(
    {
      '&': {
        backgroundColor: 'var(--db-bg)',
        color: 'var(--db-fg)',
        height: '100%',
        fontSize: '12.5px',
      },
      '.cm-scroller': {
        fontFamily: 'var(--db-mono)',
        overflow: 'auto',
      },
      '.cm-content': {
        caretColor: 'var(--db-fg)',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--db-panel-bg)',
        color: 'var(--vscode-descriptionForeground, #8a8a8a)',
        border: 'none',
        borderRight: '1px solid var(--db-border)',
      },
      '.cm-activeLine': {
        backgroundColor: 'rgba(128, 128, 128, 0.08)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'rgba(128, 128, 128, 0.12)',
      },
      '&.cm-focused': {
        outline: 'none',
      },
      '.cm-selectionBackground, ::selection': {
        backgroundColor: dark ? 'rgba(78, 154, 241, 0.3)' : 'rgba(30, 100, 200, 0.2)',
      },
      '.cm-tooltip': {
        backgroundColor: 'var(--db-panel-bg)',
        border: '1px solid var(--db-border)',
        color: 'var(--db-fg)',
      },
      '.cm-tooltip-autocomplete > ul > li[aria-selected]': {
        backgroundColor: 'var(--db-active)',
        color: 'var(--db-active-fg)',
      },
    },
    { dark }
  );
}

function highlightStyle(dark: boolean) {
  return HighlightStyle.define([
    { tag: [tags.keyword, tags.operatorKeyword], color: dark ? '#569cd6' : '#0000ff' },
    { tag: [tags.string, tags.special(tags.string)], color: dark ? '#ce9178' : '#a31515' },
    { tag: [tags.number, tags.bool, tags.null], color: dark ? '#b5cea8' : '#098658' },
    { tag: [tags.comment], color: dark ? '#6a9955' : '#008000', fontStyle: 'italic' },
    { tag: [tags.typeName, tags.className], color: dark ? '#4ec9b0' : '#267f99' },
    { tag: [tags.variableName, tags.propertyName], color: dark ? '#9cdcfe' : '#001080' },
    { tag: [tags.operator, tags.punctuation], color: dark ? '#d4d4d4' : '#333333' },
  ]);
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function QueryTab({ profile, initialSql, initialDatabase, initialSchema }: QueryTabProps) {
  const editorContainerRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const compartmentRef = useRef(new Compartment());
  const [sqlText, setSqlText] = useState(initialSql || '');
  const [running, setRunning] = useState(false);
  const [runError, setRunError] = useState('');
  const [results, setResults] = useState<StatementResult[] | null>(null);
  const [activeResult, setActiveResult] = useState(0);
  const [databases, setDatabases] = useState<string[]>([]);
  const [schemas, setSchemas] = useState<string[]>([]);
  const [database, setDatabase] = useState(initialDatabase || '');
  const [schema, setSchema] = useState(initialSchema || (profile.engine === 'postgres' ? 'public' : ''));
  const [completionSchema, setCompletionSchema] = useState<Record<string, string[]> | undefined>(undefined);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedOpen, setSavedOpen] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[]>([]);
  const [savedQueries, setSavedQueries] = useState<SavedQuery[]>([]);
  const [saveDialogOpen, setSaveDialogOpen] = useState(false);
  const [saveName, setSaveName] = useState('');
  const [saveFolder, setSaveFolder] = useState('');
  const [saveError, setSaveError] = useState('');
  const [saving, setSaving] = useState(false);
  const [savedNotice, setSavedNotice] = useState('');
  const [chart, setChart] = useState<{ type: ChartKind; xIndex: number; yIndex: number } | null>(null);
  const [copiedError, setCopiedError] = useState(false);

  const runRef = useRef<(sqlOverride?: string) => void>(() => undefined);
  const runningRef = useRef(false);
  runningRef.current = running;

  const insertSqlIntoEditor = useCallback((sql: string) => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: sql },
    });
    view.focus();
  }, []);

  useEffect(() => {
    if (!editorContainerRef.current) return;
    const dark = themeIsDark();
    const initialDoc = initialSql || '';
    const view = new EditorView({
      parent: editorContainerRef.current,
      state: EditorState.create({
        doc: initialDoc,
        extensions: [
          basicSetup,
          compartmentRef.current.of(sqlLanguage({ dialect: dialectFor(profile.engine) })),
          syntaxHighlighting(highlightStyle(dark)),
          editorTheme(dark),
          EditorView.lineWrapping,
          keymap.of([
            {
              key: 'Mod-Enter',
              run: () => {
                runRef.current();
                return true;
              },
            },
            {
              key: 'Shift-Mod-Enter',
              run: () => {
                runRef.current();
                return true;
              },
            },
          ]),
          EditorView.updateListener.of((update) => {
            if (update.docChanged) setSqlText(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    setSqlText(initialDoc);
    return () => {
      view.destroy();
      viewRef.current = null;
    };
  }, [profile.engine, initialSql]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const extension = sqlLanguage({
      dialect: dialectFor(profile.engine),
      schema: completionSchema,
    });
    view.dispatch({ effects: compartmentRef.current.reconfigure(extension) });
  }, [profile.engine, completionSchema]);

  useEffect(() => {
    let cancelled = false;
    const loadSelectors = async () => {
      if (profile.engine === 'sqlite') {
        setDatabase('main');
        setSchema('main');
        setDatabases(['main']);
        setSchemas(['main']);
        return;
      }
      try {
        const nodes = await rpc.request<TreeNode[]>('meta.children', { profileId: profile.id, parentKind: 'root' });
        if (cancelled) return;
        const databaseNames = nodes.filter((node) => node.kind === 'database').map((node) => node.database || node.label);
        setDatabases(databaseNames);
        setDatabase((previous) => {
          if (previous && databaseNames.includes(previous)) return previous;
          const preferred = initialDatabase || profile.database;
          if (preferred && databaseNames.includes(preferred)) return preferred;
          return databaseNames[0] || preferred || '';
        });
      } catch (error) {
        if (!cancelled) setRunError(errorText(error));
      }
    };
    void loadSelectors();
    return () => {
      cancelled = true;
    };
  }, [profile.id, profile.engine, profile.database, initialDatabase]);

  useEffect(() => {
    if (profile.engine !== 'postgres' || !database) {
      if (profile.engine === 'clickhouse') setSchema(database);
      return;
    }
    let cancelled = false;
    const loadSchemas = async () => {
      try {
        const nodes = await rpc.request<TreeNode[]>('meta.children', { profileId: profile.id, parentKind: 'database', database });
        if (cancelled) return;
        const schemaNames = nodes.filter((node) => node.kind === 'schema').map((node) => node.schema || node.label);
        setSchemas(schemaNames);
        setSchema((previous) => {
          if (previous && schemaNames.includes(previous) && previous !== initialSchema) return previous;
          if (initialSchema && schemaNames.includes(initialSchema)) return initialSchema;
          if (schemaNames.includes('public')) return 'public';
          return schemaNames[0] || 'public';
        });
      } catch (error) {
        if (!cancelled) setRunError(errorText(error));
      }
    };
    void loadSchemas();
    return () => {
      cancelled = true;
    };
  }, [profile.id, profile.engine, database, initialSchema]);

  useEffect(() => {
    let cancelled = false;
    if (!database && profile.engine !== 'sqlite') return;
    const timer = setTimeout(async () => {
      try {
        const schemaMap = await rpc.request<Record<string, string[]>>('sql.completion', {
          profileId: profile.id,
          database: database || undefined,
          schema: schema || undefined,
        });
        if (cancelled) return;
        if (schemaMap && Object.keys(schemaMap).length > 0) setCompletionSchema(schemaMap);
      } catch {
        // completion is best-effort
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [profile.id, profile.engine, database, schema]);

  const loadHistory = useCallback(async () => {
    try {
      const entries = await rpc.request<HistoryEntry[]>('query.history.list');
      setHistory(entries);
    } catch {
      // ignore
    }
  }, []);

  const loadSaved = useCallback(async () => {
    try {
      const entries = await rpc.request<SavedQuery[]>('query.saved.list');
      setSavedQueries(entries);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadHistory();
    void loadSaved();
  }, [loadHistory, loadSaved]);

  const execute = useCallback(async (overrideSql?: string) => {
    if (runningRef.current) return;
    let text = overrideSql;
    if (text === undefined) {
      const view = viewRef.current;
      if (!view) return;
      const selection = view.state.selection.main;
      text = selection.from !== selection.to ? view.state.sliceDoc(selection.from, selection.to) : view.state.doc.toString();
    }
    if (!text.trim()) {
      setRunError('Nothing to run. Write a SQL statement first.');
      return;
    }
    setRunning(true);
    runningRef.current = true;
    setRunError('');
    setResults(null);
    setActiveResult(0);
    setChart(null);
    try {
      const response = await rpc.request<{ results: StatementResult[]; historyEntry: HistoryEntry }>('query.run', {
        profileId: profile.id,
        sql: text,
        database: database || undefined,
        schema: profile.engine === 'postgres' ? schema || undefined : undefined,
      });
      setResults(response.results);
      setActiveResult(0);
      if (response.historyEntry) setHistory((previous) => [response.historyEntry, ...previous].slice(0, 200));
    } catch (error) {
      setRunError(errorText(error));
    } finally {
      setRunning(false);
      runningRef.current = false;
    }
  }, [profile.id, profile.engine, database, schema]);

  runRef.current = (overrideSql?: string) => {
    void execute(overrideSql);
  };

  const cancelQuery = async () => {
    try {
      await rpc.request('query.cancel', { profileId: profile.id });
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const active = results && results.length > 0 ? results[Math.min(activeResult, results.length - 1)] : null;

  const chartColumns = active?.columns || [];
  const effectiveChart = useMemo(() => {
    if (!chart) return null;
    return {
      type: chart.type,
      xIndex: Math.min(chart.xIndex, Math.max(0, chartColumns.length - 1)),
      yIndex: Math.min(chart.yIndex, Math.max(0, chartColumns.length - 1)),
    };
  }, [chart, chartColumns.length]);

  useEffect(() => {
    if (!chart || chartColumns.length === 0) return;
    if (chart.xIndex >= chartColumns.length) setChart({ ...chart, xIndex: 0 });
    if (chart.yIndex >= chartColumns.length) setChart({ ...chart, yIndex: Math.min(1, chartColumns.length - 1) });
  }, [chartColumns, chart]);

  const openSaveDialog = () => {
    setSaveName(`Query ${new Date().toLocaleTimeString()}`);
    setSaveFolder('');
    setSaveError('');
    setSaveDialogOpen(true);
  };

  const handleSaveQuery = async () => {
    setSaving(true);
    setSaveError('');
    try {
      await rpc.request('query.saved.save', {
        name: saveName,
        sql: sqlText,
        folder: saveFolder || undefined,
        engine: profile.engine,
      });
      setSaveDialogOpen(false);
      await loadSaved();
      setSavedOpen(true);
    } catch (error) {
      setSaveError(errorText(error));
    } finally {
      setSaving(false);
    }
  };

  const deleteSaved = async (id: string) => {
    try {
      await rpc.request('query.saved.delete', { id });
      await loadSaved();
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const clearHistory = async () => {
    try {
      await rpc.request('query.history.clear');
      setHistory([]);
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const exportResult = async (format: 'csv' | 'json') => {
    if (!active) return;
    const names = active.columns.map((column) => column.name);
    const base = fileBaseName(`${profile.name}_result`);
    try {
      if (format === 'csv') {
        await saveTextFile(`${base}.csv`, toCsv(names, active.rows), { title: 'Export query result as CSV' });
      } else {
        await saveTextFile(`${base}.json`, toJson(names, active.rows), { title: 'Export query result as JSON' });
      }
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const exportSaved = async () => {
    try {
      const entries = await rpc.request<SavedQuery[]>('query.saved.list');
      const saved = await saveTextFile(
        'db-explorer-saved-queries.json',
        JSON.stringify({ type: 'db-explorer.saved-queries', version: 1, saved: entries }, null, 2),
        { title: 'Export saved queries', filters: [{ name: 'JSON', extensions: ['json'] }] }
      );
      setSavedNotice(saved ? `Exported ${entries.length} saved quer${entries.length === 1 ? 'y' : 'ies'}` : '');
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const importSaved = async () => {
    try {
      const file = await openTextFile({
        title: 'Import saved queries',
        filters: [{ name: 'JSON', extensions: ['json'] }],
      });
      if (!file) return;
      let parsed: unknown;
      try {
        parsed = JSON.parse(file.content);
      } catch (error) {
        throw new Error(`Invalid JSON: ${error instanceof Error ? error.message : String(error)}`);
      }
      const entries = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { saved?: unknown }).saved)
          ? (parsed as { saved: unknown[] }).saved
          : parsed && typeof parsed === 'object' && Array.isArray((parsed as { queries?: unknown }).queries)
            ? (parsed as { queries: unknown[] }).queries
            : null;
      if (!entries) throw new Error('Invalid saved queries file');
      const saved = await rpc.request<SavedQuery[]>('query.saved.import', { entries });
      setSavedQueries(saved);
      setSavedNotice(`Imported ${saved.length} saved quer${saved.length === 1 ? 'y' : 'ies'}`);
      setTimeout(() => setSavedNotice(''), 4000);
    } catch (error) {
      setRunError(errorText(error));
    }
  };

  const copyError = async () => {
    if (!active?.error) return;
    const ok = await copyText(active.error);
    if (ok) {
      setCopiedError(true);
      setTimeout(() => setCopiedError(false), 1200);
    }
  };

  const showChart = Boolean(chart && active && active.ok && active.columns.length > 0);

  return (
    <div className="query-tab">
      <div className="tab-toolbar">
        <div className="tab-toolbar-left">
          <button className="db-btn small" onClick={() => void execute()} disabled={running} title="Run selection or all (Ctrl/Cmd+Enter)">
            <IconPlay size={12} /> Run
          </button>
          {running ? (
            <button className="db-btn secondary small" onClick={() => void cancelQuery()}>
              <IconStop size={12} /> Cancel
            </button>
          ) : null}
          <button className="db-btn secondary small" onClick={openSaveDialog} disabled={!sqlText.trim()}>
            <IconSave size={12} /> Save
          </button>
          <button className={`db-btn secondary small${historyOpen ? ' active' : ''}`} onClick={() => { setHistoryOpen((open) => !open); setSavedOpen(false); void loadHistory(); }}>
            <IconHistory size={12} /> History
          </button>
          <button className={`db-btn secondary small${savedOpen ? ' active' : ''}`} onClick={() => { setSavedOpen((open) => !open); setHistoryOpen(false); void loadSaved(); }}>
            <IconCode size={12} /> Saved
          </button>
          {active && active.ok && active.columns.length > 0 ? (
            <button className={`db-btn secondary small${chart ? ' active' : ''}`} onClick={() => setChart((previous) => (previous ? null : { type: 'bar', xIndex: 0, yIndex: Math.min(1, active.columns.length - 1) }))}>
              <IconChart size={12} /> Chart
            </button>
          ) : null}
        </div>
        <div className="tab-toolbar-right">
          {profile.engine !== 'sqlite' ? (
            <>
              <label className="toolbar-select-label">DB</label>
              <select
                className="db-select toolbar-select"
                value={database}
                onChange={(event) => setDatabase(event.target.value)}
                title="Database"
              >
                {databases.length === 0 ? <option value={database}>{database || '(default)'}</option> : null}
                {databases.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </>
          ) : null}
          {profile.engine === 'postgres' ? (
            <>
              <label className="toolbar-select-label">Schema</label>
              <select
                className="db-select toolbar-select"
                value={schema}
                onChange={(event) => setSchema(event.target.value)}
                title="Schema"
              >
                {schemas.length === 0 ? <option value={schema}>{schema || 'public'}</option> : null}
                {schemas.map((name) => (
                  <option key={name} value={name}>{name}</option>
                ))}
              </select>
            </>
          ) : null}
        </div>
      </div>

      {historyOpen || savedOpen ? (
        <div className="query-drawer">
          {historyOpen ? (
            <div className="query-drawer-panel">
              <div className="query-drawer-header">
                <span>Query history</span>
                <span style={{ flex: 1 }} />
                <button className="db-btn secondary small" onClick={() => void loadHistory()}>Refresh</button>
                <button className="db-btn secondary small" onClick={() => void clearHistory()} disabled={history.length === 0}>Clear</button>
                <button className="db-icon-btn" onClick={() => setHistoryOpen(false)}><IconX size={12} /></button>
              </div>
              <div className="query-drawer-list">
                {history.length === 0 ? <div className="table-hint" style={{ padding: 10 }}>No queries yet</div> : history.map((entry) => (
                  <button
                    className="query-list-item"
                    key={entry.id}
                    onClick={() => { insertSqlIntoEditor(entry.sql); setHistoryOpen(false); }}
                    title={entry.sql}
                  >
                    <span className={`history-status ${entry.ok ? 'ok' : 'failed'}`}>{entry.ok ? '✓' : '✕'}</span>
                    <span className="query-list-sql db-mono">{truncateMiddle(entry.sql.replace(/\s+/g, ' '), 120)}</span>
                    <span className="query-list-meta">
                      {formatTimestamp(entry.at)}{entry.elapsedMs !== undefined ? ` · ${formatDuration(entry.elapsedMs)}` : ''}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          ) : null}
          {savedOpen ? (
            <div className="query-drawer-panel">
              <div className="query-drawer-header">
                <span>Saved queries</span>
                <span style={{ flex: 1 }} />
                <button className="db-btn secondary small" onClick={() => void loadSaved()}>Refresh</button>
                <button className="db-btn secondary small" onClick={() => void exportSaved()} title="Export saved queries as JSON">
                  <IconDownload size={11} /> Export
                </button>
                <button className="db-btn secondary small" onClick={() => void importSaved()} title="Import saved queries from JSON">
                  Import
                </button>
                <button className="db-icon-btn" onClick={() => setSavedOpen(false)}><IconX size={12} /></button>
              </div>
              <div className="query-drawer-list">
                {savedNotice ? <div className="table-hint" style={{ padding: '4px 10px' }}>{savedNotice}</div> : null}
                {savedQueries.length === 0 ? <div className="table-hint" style={{ padding: 10 }}>No saved queries yet</div> : savedQueries.map((entry) => (
                  <div className="query-saved-item" key={entry.id}>
                    <button
                      className="query-saved-main"
                      onClick={() => { insertSqlIntoEditor(entry.sql); setSavedOpen(false); }}
                      title={entry.sql}
                    >
                      <span className="query-saved-name">{entry.name}</span>
                      {entry.folder ? <span className="db-badge">{entry.folder}</span> : null}
                      <span className="query-list-sql db-mono">{truncateMiddle(entry.sql.replace(/\s+/g, ' '), 90)}</span>
                    </button>
                    <button className="db-icon-btn" title="Delete saved query" onClick={() => void deleteSaved(entry.id)}>
                      <IconTrash size={12} />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      <div className="query-editor-wrap">
        <div className="query-editor" ref={editorContainerRef} />
      </div>

      {runError ? (
        <div className="db-error-banner" style={{ margin: '6px 8px' }}>
          <IconWarning size={14} />
          <span>{runError}</span>
        </div>
      ) : null}

      <div className="query-results">
        {running ? (
          <div className="db-empty">
            <span className="db-spinner" />
            <span>Running query…</span>
          </div>
        ) : null}
        {!running && results ? (
          <>
            <div className="result-tabs">
              {results.map((result, index) => (
                <button
                  key={index}
                  className={`result-tab${index === activeResult ? ' active' : ''}${result.ok ? '' : ' failed'}`}
                  onClick={() => { setActiveResult(index); setChart(null); }}
                  title={result.statement}
                >
                  {result.ok ? (result.columns.length > 0 ? `Result ${index + 1} · ${result.rowCount}` : `Statement ${index + 1} · ${result.affectedRows ?? 0} affected`) : `Error ${index + 1}`}
                </button>
              ))}
            </div>
            {active ? (
              active.ok ? (
                <>
                  <div className="result-toolbar">
                    <span className="result-meta">
                      {active.columns.length > 0 ? `${active.rowCount} row${active.rowCount === 1 ? '' : 's'}` : `${active.affectedRows ?? 0} row${(active.affectedRows ?? 0) === 1 ? '' : 's'} affected`}
                      {' · '}
                      {formatDuration(active.elapsedMs)}
                      {active.truncated ? ' · result truncated to max rows' : ''}
                    </span>
                    <span style={{ flex: 1 }} />
                    {active.columns.length > 0 ? (
                      <>
                        <button className="db-btn secondary small" onClick={() => void exportResult('csv')}>
                          <IconDownload size={11} /> CSV
                        </button>
                        <button className="db-btn secondary small" onClick={() => void exportResult('json')}>
                          <IconDownload size={11} /> JSON
                        </button>
                      </>
                    ) : null}
                  </div>
                  {chart && effectiveChart && active.columns.length > 0 ? (
                    <div className="chart-config">
                      <select className="db-select" value={chart.type} onChange={(event) => setChart({ ...chart, type: event.target.value as ChartKind })}>
                        <option value="bar">Bar</option>
                        <option value="line">Line</option>
                        <option value="pie">Pie</option>
                        <option value="doughnut">Doughnut</option>
                      </select>
                      <label>X</label>
                      <select className="db-select" value={effectiveChart.xIndex} onChange={(event) => setChart({ ...chart, xIndex: Number(event.target.value) })}>
                        {active.columns.map((column, index) => (
                          <option key={index} value={index}>{column.name}</option>
                        ))}
                      </select>
                      <label>Y</label>
                      <select className="db-select" value={effectiveChart.yIndex} onChange={(event) => setChart({ ...chart, yIndex: Number(event.target.value) })}>
                        {active.columns.map((column, index) => (
                          <option key={index} value={index}>{column.name}</option>
                        ))}
                      </select>
                    </div>
                  ) : null}
                  {showChart && effectiveChart ? (
                    <div className="chart-area">
                      <ChartView
                        chartType={effectiveChart.type}
                        labels={active.rows.map((row) => row[effectiveChart.xIndex] ?? null)}
                        values={active.rows.map((row) => row[effectiveChart.yIndex] ?? null)}
                        label={active.columns[effectiveChart.yIndex]?.name || 'Value'}
                      />
                    </div>
                  ) : null}
                  {active.columns.length > 0 ? (
                    <div className="result-grid-container">
                      <ResultGrid columns={active.columns} rows={active.rows} />
                    </div>
                  ) : (
                    <div className="db-empty">Statement executed successfully</div>
                  )}
                </>
              ) : (
                <div className="query-error-box">
                  <div className="db-error-banner" style={{ marginTop: 8 }}>
                    <IconWarning size={15} />
                    <span>{active.error || 'Query failed'}</span>
                    <button className="db-btn secondary small" onClick={() => void copyError()} style={{ marginLeft: 'auto', flex: 'none' }}>
                      {copiedError ? 'Copied' : 'Copy error'}
                    </button>
                  </div>
                  <pre className="query-error-sql db-mono">{active.statement}</pre>
                </div>
              )
            ) : null}
          </>
        ) : null}
        {!running && !results ? (
          <div className="db-empty">
            <IconCode size={26} />
            <div>Write a query and press <span className="db-kbd">Ctrl/Cmd</span> + <span className="db-kbd">Enter</span></div>
            <div className="table-hint">Run a selection to execute just part of the editor.</div>
          </div>
        ) : null}
      </div>

      {saveDialogOpen ? (
        <Modal
          title="Save query"
          onClose={() => { if (!saving) setSaveDialogOpen(false); }}
          width={440}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => setSaveDialogOpen(false)} disabled={saving}>Cancel</button>
              <button className="db-btn" onClick={() => void handleSaveQuery()} disabled={saving || !saveName.trim()}>
                {saving ? <span className="db-spinner" /> : null}
                Save
              </button>
            </>
          }
        >
          <div className="db-field">
            <label>Name</label>
            <input className="db-input" value={saveName} onChange={(event) => setSaveName(event.target.value)} autoFocus />
          </div>
          <div className="db-field">
            <label>Folder (optional)</label>
            <input className="db-input" value={saveFolder} onChange={(event) => setSaveFolder(event.target.value)} placeholder="Reports" />
          </div>
          {saveError ? (
            <div className="db-error-banner">
              <IconWarning size={14} />
              <span>{saveError}</span>
            </div>
          ) : null}
        </Modal>
      ) : null}
    </div>
  );
}
