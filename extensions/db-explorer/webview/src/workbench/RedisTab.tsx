import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { DbProfile, RedisKeyData, RedisScanResponse, RedisStats } from '../../../shared/types';
import { rpc } from '../rpc';
import { Modal } from '../components/Modal';
import {
  IconKey,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTerminal,
  IconTrash,
  IconWarning,
} from '../components/Icons';
import { formatBytes, formatNumber, safeStringify } from '../lib/format';

interface RedisTabProps {
  profile: DbProfile;
}

type RedisMode = 'browser' | 'console';

interface ConsoleEntry {
  id: number;
  command: string;
  ok: boolean;
  output: string;
  elapsedMs: number;
}

interface HashPair {
  field: string;
  value: string;
}

interface ListItem {
  index: number;
  value: string;
}

interface ZsetItem {
  member: string;
  score: number;
}

interface StreamEntry {
  id: string;
  fields: Record<string, string>;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function byteLength(value: string): number {
  return new TextEncoder().encode(value).length;
}

function StringEditor({
  profileId,
  keyName,
  initialValue,
  ttl,
  readOnly,
  truncated,
  onChanged,
}: {
  profileId: string;
  keyName: string;
  initialValue: string;
  ttl: number;
  readOnly: boolean;
  truncated: boolean;
  onChanged: () => void;
}) {
  const [value, setValue] = useState(initialValue);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setValue(initialValue);
    setError('');
  }, [keyName, initialValue, ttl]);

  const save = async () => {
    setSaving(true);
    setError('');
    try {
      await rpc.request('redis.setString', { profileId, key: keyName, value });
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="redis-editor-section">
      {truncated ? (
        <div className="db-notice" style={{ marginBottom: 8 }}>
          The value is very large and was truncated for display. Editing is disabled to avoid overwriting data.
        </div>
      ) : null}
      <textarea
        className="db-textarea redis-string-area"
        value={value}
        readOnly={readOnly || truncated}
        onChange={(event) => setValue(event.target.value)}
        rows={10}
      />
      <div className="redis-editor-actions">
        <span className="table-hint">{formatNumber(value.length)} chars · {formatBytes(byteLength(value))}</span>
        <span style={{ flex: 1 }} />
        {!readOnly && !truncated ? (
          <button className="db-btn small" onClick={() => void save()} disabled={saving || value === initialValue}>
            {saving ? <span className="db-spinner" /> : null}
            Save value
          </button>
        ) : null}
      </div>
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </div>
  );
}

function HashEditor({
  profileId,
  keyName,
  pairs,
  readOnly,
  onChanged,
}: {
  profileId: string;
  keyName: string;
  pairs: HashPair[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [newField, setNewField] = useState('');
  const [newValue, setNewValue] = useState('');
  const [editField, setEditField] = useState<string | null>(null);
  const [editValue, setEditValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setEditField(null);
    setNewField('');
    setNewValue('');
    setError('');
  }, [keyName]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!newField.trim()) return;
    await run(async () => {
      await rpc.request('redis.hashSet', { profileId, key: keyName, field: newField, value: newValue });
      setNewField('');
      setNewValue('');
    });
  };

  return (
    <div className="redis-editor-section">
      {pairs.length === 0 ? <div className="table-hint">Empty hash</div> : null}
      <div className="redis-entries">
        {pairs.map((pair) => (
          <div className="redis-entry-row" key={pair.field}>
            <span className="redis-entry-key db-mono" title={pair.field}>{pair.field}</span>
            {editField === pair.field ? (
              <>
                <input
                  className="db-input"
                  value={editValue}
                  autoFocus
                  onChange={(event) => setEditValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      void run(async () => {
                        await rpc.request('redis.hashSet', { profileId, key: keyName, field: pair.field, value: editValue });
                        setEditField(null);
                      });
                    }
                    if (event.key === 'Escape') setEditField(null);
                  }}
                />
                <button
                  className="db-btn small"
                  disabled={busy}
                  onClick={() => void run(async () => {
                    await rpc.request('redis.hashSet', { profileId, key: keyName, field: pair.field, value: editValue });
                    setEditField(null);
                  })}
                >
                  Save
                </button>
                <button className="db-btn secondary small" onClick={() => setEditField(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span className="redis-entry-value" title={pair.value}>{pair.value}</span>
                {!readOnly ? (
                  <>
                    <button className="db-icon-btn" title="Edit value" onClick={() => { setEditField(pair.field); setEditValue(pair.value); }}>
                      ✎
                    </button>
                    <button
                      className="db-icon-btn"
                      title="Delete field"
                      disabled={busy}
                      onClick={() => void run(async () => {
                        await rpc.request('redis.hashDel', { profileId, key: keyName, field: pair.field });
                      })}
                    >
                      <IconTrash size={12} />
                    </button>
                  </>
                ) : null}
              </>
            )}
          </div>
        ))}
      </div>
      {!readOnly ? (
        <div className="redis-add-row">
          <input className="db-input" placeholder="New field" value={newField} onChange={(event) => setNewField(event.target.value)} />
          <input
            className="db-input"
            placeholder="Value"
            value={newValue}
            onChange={(event) => setNewValue(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void add(); }}
          />
          <button className="db-btn small" disabled={busy || !newField.trim()} onClick={() => void add()}>
            <IconPlus size={11} /> Add field
          </button>
        </div>
      ) : null}
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </div>
  );
}

function ListEditor({
  profileId,
  keyName,
  items,
  readOnly,
  onChanged,
}: {
  profileId: string;
  keyName: string;
  items: ListItem[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [newValue, setNewValue] = useState('');
  const [editIndex, setEditIndex] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    setNewValue('');
    setEditIndex(null);
    setError('');
  }, [keyName]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="redis-editor-section">
      {items.length === 0 ? <div className="table-hint">Empty list</div> : null}
      <div className="redis-entries">
        {items.map((item) => (
          <div className="redis-entry-row" key={item.index}>
            <span className="redis-entry-index">{item.index}</span>
            {editIndex === item.index ? (
              <>
                <input
                  className="db-input"
                  value={editValue}
                  autoFocus
                  onChange={(event) => setEditValue(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === 'Enter') {
                      void run(async () => {
                        await rpc.request('redis.listSet', { profileId, key: keyName, index: item.index, value: editValue });
                        setEditIndex(null);
                      });
                    }
                    if (event.key === 'Escape') setEditIndex(null);
                  }}
                />
                <button
                  className="db-btn small"
                  disabled={busy}
                  onClick={() => void run(async () => {
                    await rpc.request('redis.listSet', { profileId, key: keyName, index: item.index, value: editValue });
                    setEditIndex(null);
                  })}
                >
                  Save
                </button>
                <button className="db-btn secondary small" onClick={() => setEditIndex(null)}>Cancel</button>
              </>
            ) : (
              <>
                <span className="redis-entry-value" title={item.value}>{item.value}</span>
                {!readOnly ? (
                  <>
                    <button className="db-icon-btn" title="Edit item" onClick={() => { setEditIndex(item.index); setEditValue(item.value); }}>✎</button>
                    <button
                      className="db-icon-btn"
                      title="Remove item"
                      disabled={busy}
                      onClick={() => void run(async () => {
                        await rpc.request('redis.listRemove', { profileId, key: keyName, index: item.index });
                      })}
                    >
                      <IconTrash size={12} />
                    </button>
                  </>
                ) : null}
              </>
            )}
          </div>
        ))}
      </div>
      {!readOnly ? (
        <div className="redis-add-row">
          <input
            className="db-input"
            placeholder="New item"
            value={newValue}
            onChange={(event) => setNewValue(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && newValue) {
                void run(async () => {
                  await rpc.request('redis.listPush', { profileId, key: keyName, value: newValue, side: 'right' });
                  setNewValue('');
                });
              }
            }}
          />
          <button
            className="db-btn secondary small"
            disabled={busy || newValue === ''}
            onClick={() => void run(async () => {
              await rpc.request('redis.listPush', { profileId, key: keyName, value: newValue, side: 'left' });
              setNewValue('');
            })}
          >
            Push left
          </button>
          <button
            className="db-btn small"
            disabled={busy || newValue === ''}
            onClick={() => void run(async () => {
              await rpc.request('redis.listPush', { profileId, key: keyName, value: newValue, side: 'right' });
              setNewValue('');
            })}
          >
            Push right
          </button>
        </div>
      ) : null}
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </div>
  );
}

function SetEditor({
  profileId,
  keyName,
  members,
  readOnly,
  onChanged,
}: {
  profileId: string;
  keyName: string;
  members: string[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [member, setMember] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setMember('');
    setError('');
  }, [keyName]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="redis-editor-section">
      {members.length === 0 ? <div className="table-hint">Empty set</div> : null}
      <div className="redis-entries">
        {members.map((entry) => (
          <div className="redis-entry-row" key={entry}>
            <span className="redis-entry-value db-mono" title={entry}>{entry}</span>
            {!readOnly ? (
              <button
                className="db-icon-btn"
                title="Remove member"
                disabled={busy}
                onClick={() => void run(async () => {
                  await rpc.request('redis.setRemove', { profileId, key: keyName, member: entry });
                })}
              >
                <IconTrash size={12} />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {!readOnly ? (
        <div className="redis-add-row">
          <input
            className="db-input"
            placeholder="New member"
            value={member}
            onChange={(event) => setMember(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && member) {
                void run(async () => {
                  await rpc.request('redis.setAdd', { profileId, key: keyName, member });
                  setMember('');
                });
              }
            }}
          />
          <button
            className="db-btn small"
            disabled={busy || !member}
            onClick={() => void run(async () => {
              await rpc.request('redis.setAdd', { profileId, key: keyName, member });
              setMember('');
            })}
          >
            <IconPlus size={11} /> Add member
          </button>
        </div>
      ) : null}
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </div>
  );
}

function ZsetEditor({
  profileId,
  keyName,
  items,
  readOnly,
  onChanged,
}: {
  profileId: string;
  keyName: string;
  items: ZsetItem[];
  readOnly: boolean;
  onChanged: () => void;
}) {
  const [member, setMember] = useState('');
  const [score, setScore] = useState('0');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    setMember('');
    setScore('0');
    setError('');
  }, [keyName]);

  const run = async (action: () => Promise<unknown>) => {
    setBusy(true);
    setError('');
    try {
      await action();
      onChanged();
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setBusy(false);
    }
  };

  const add = async () => {
    if (!member) return;
    const parsed = Number(score);
    if (!Number.isFinite(parsed)) {
      setError('Score must be a number');
      return;
    }
    await run(async () => {
      await rpc.request('redis.zsetSet', { profileId, key: keyName, member, score: parsed });
      setMember('');
      setScore('0');
    });
  };

  return (
    <div className="redis-editor-section">
      {items.length === 0 ? <div className="table-hint">Empty sorted set</div> : null}
      <div className="redis-entries">
        {items.map((item) => (
          <div className="redis-entry-row" key={item.member}>
            <span className="redis-entry-score">{item.score}</span>
            <span className="redis-entry-value db-mono" title={item.member}>{item.member}</span>
            {!readOnly ? (
              <button
                className="db-icon-btn"
                title="Remove member"
                disabled={busy}
                onClick={() => void run(async () => {
                  await rpc.request('redis.zsetRemove', { profileId, key: keyName, member: item.member });
                })}
              >
                <IconTrash size={12} />
              </button>
            ) : null}
          </div>
        ))}
      </div>
      {!readOnly ? (
        <div className="redis-add-row">
          <input className="db-input" style={{ width: 110, flex: 'none' }} placeholder="Score" value={score} onChange={(event) => setScore(event.target.value)} />
          <input
            className="db-input"
            placeholder="Member"
            value={member}
            onChange={(event) => setMember(event.target.value)}
            onKeyDown={(event) => { if (event.key === 'Enter') void add(); }}
          />
          <button className="db-btn small" disabled={busy || !member} onClick={() => void add()}>
            <IconPlus size={11} /> Add / update
          </button>
        </div>
      ) : null}
      {error ? <div className="db-error-banner"><IconWarning size={14} /><span>{error}</span></div> : null}
    </div>
  );
}

function StreamViewer({ entries }: { entries: StreamEntry[] }) {
  if (entries.length === 0) return <div className="table-hint">Empty stream</div>;
  return (
    <div className="redis-entries">
      {entries.map((entry) => (
        <div className="redis-stream-entry" key={entry.id}>
          <span className="redis-entry-index db-mono">{entry.id}</span>
          <pre className="redis-stream-fields">{safeStringify(entry.fields)}</pre>
        </div>
      ))}
    </div>
  );
}

export function RedisTab({ profile }: RedisTabProps) {
  const readOnly = Boolean(profile.readOnly);
  const [mode, setMode] = useState<RedisMode>('browser');
  const [pattern, setPattern] = useState('*');
  const [typeFilter, setTypeFilter] = useState('');
  const [keys, setKeys] = useState<string[]>([]);
  const keysRef = useRef<Set<string>>(new Set());
  const [cursor, setCursor] = useState('0');
  const [scanning, setScanning] = useState(false);
  const [scanError, setScanError] = useState('');
  const [stats, setStats] = useState<RedisStats | null>(null);
  const [selectedKey, setSelectedKey] = useState<string | null>(null);
  const [keyData, setKeyData] = useState<RedisKeyData | null>(null);
  const [keyLoading, setKeyLoading] = useState(false);
  const [keyError, setKeyError] = useState('');
  const [ttlInput, setTtlInput] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [createKey, setCreateKey] = useState('');
  const [createType, setCreateType] = useState('string');
  const [createValue, setCreateValue] = useState('');
  const [createField, setCreateField] = useState('');
  const [createMember, setCreateMember] = useState('');
  const [createScore, setCreateScore] = useState('0');
  const [createError, setCreateError] = useState('');
  const [creating, setCreating] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [consoleInput, setConsoleInput] = useState('');
  const [consoleRunning, setConsoleRunning] = useState(false);
  const [consoleEntries, setConsoleEntries] = useState<ConsoleEntry[]>([]);
  const consoleCounter = useRef(1);

  const loadStats = useCallback(async () => {
    try {
      const result = await rpc.request<RedisStats>('redis.stats', { profileId: profile.id });
      setStats(result);
    } catch {
      // ignore stats errors
    }
  }, [profile.id]);

  const scan = useCallback(async (reset: boolean) => {
    setScanning(true);
    setScanError('');
    try {
      const startCursor = reset ? '0' : cursor;
      const response = await rpc.request<RedisScanResponse>('redis.scan', {
        profileId: profile.id,
        cursor: startCursor,
        pattern: pattern || '*',
        type: typeFilter || undefined,
        count: 300,
      });
      if (reset) {
        keysRef.current = new Set(response.keys);
        setKeys(response.keys);
      } else {
        for (const key of response.keys) keysRef.current.add(key);
        setKeys(Array.from(keysRef.current));
      }
      setCursor(response.cursor);
    } catch (error) {
      setScanError(errorText(error));
    } finally {
      setScanning(false);
    }
  }, [profile.id, pattern, typeFilter, cursor]);

  useEffect(() => {
    void loadStats();
    void scan(true);
  }, [profile.id]);

  const loadKey = useCallback(async (key: string) => {
    setKeyLoading(true);
    setKeyError('');
    try {
      const result = await rpc.request<RedisKeyData>('redis.getKey', { profileId: profile.id, key });
      setKeyData(result);
      setTtlInput(result.ttl > 0 ? String(result.ttl) : '');
    } catch (failure) {
      setKeyError(errorText(failure));
      setKeyData(null);
    } finally {
      setKeyLoading(false);
    }
  }, [profile.id]);

  const selectKey = (key: string) => {
    setSelectedKey(key);
    void loadKey(key);
  };

  const refreshKey = () => {
    if (selectedKey) void loadKey(selectedKey);
    void loadStats();
  };

  const applyTtl = async (seconds: number | null) => {
    if (!selectedKey) return;
    try {
      await rpc.request('redis.expire', { profileId: profile.id, key: selectedKey, seconds });
      refreshKey();
    } catch (error) {
      setKeyError(errorText(error));
    }
  };

  const confirmDeleteKey = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await rpc.request('redis.deleteKey', { profileId: profile.id, key: deleteTarget });
      setDeleteTarget(null);
      if (selectedKey === deleteTarget) {
        setSelectedKey(null);
        setKeyData(null);
      }
      keysRef.current.delete(deleteTarget);
      setKeys(Array.from(keysRef.current));
      void loadStats();
    } catch (error) {
      setKeyError(errorText(error));
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const submitCreate = async () => {
    if (!createKey.trim()) {
      setCreateError('Key name is required');
      return;
    }
    setCreating(true);
    setCreateError('');
    try {
      await rpc.request('redis.createKey', {
        profileId: profile.id,
        key: createKey.trim(),
        type: createType,
        value: createValue,
        field: createField,
        member: createMember,
        score: Number(createScore) || 0,
      });
      const created = createKey.trim();
      setCreateOpen(false);
      setCreateKey('');
      setCreateValue('');
      setCreateField('');
      setCreateMember('');
      setCreateScore('0');
      setTypeFilter('');
      await scan(true);
      setSelectedKey(created);
      void loadKey(created);
      void loadStats();
    } catch (failure) {
      setCreateError(errorText(failure));
    } finally {
      setCreating(false);
    }
  };

  const runConsole = async () => {
    const command = consoleInput.trim();
    if (!command || consoleRunning) return;
    setConsoleRunning(true);
    const started = Date.now();
    const id = consoleCounter.current++;
    try {
      const result = await rpc.request<unknown>('redis.command', { profileId: profile.id, command });
      const output = typeof result === 'string' ? result : safeStringify(result);
      setConsoleEntries((previous) => [{ id, command, ok: true, output, elapsedMs: Date.now() - started }, ...previous].slice(0, 200));
      setConsoleInput('');
    } catch (error) {
      setConsoleEntries((previous) => [{ id, command, ok: false, output: errorText(error), elapsedMs: Date.now() - started }, ...previous].slice(0, 200));
    } finally {
      setConsoleRunning(false);
    }
  };

  const typeSpecific = useMemo(() => {
    if (!keyData) return null;
    if (keyData.type === 'string') return { type: 'string' as const, value: String(keyData.value ?? '') };
    if (keyData.type === 'hash') return { type: 'hash' as const, value: Array.isArray(keyData.value) ? (keyData.value as HashPair[]) : [] };
    if (keyData.type === 'list') return { type: 'list' as const, value: Array.isArray(keyData.value) ? (keyData.value as ListItem[]) : [] };
    if (keyData.type === 'set') return { type: 'set' as const, value: Array.isArray(keyData.value) ? (keyData.value as string[]).map(String) : [] };
    if (keyData.type === 'zset') return { type: 'zset' as const, value: Array.isArray(keyData.value) ? (keyData.value as ZsetItem[]) : [] };
    if (keyData.type === 'stream') return { type: 'stream' as const, value: Array.isArray(keyData.value) ? (keyData.value as StreamEntry[]) : [] };
    return { type: keyData.type, value: keyData.value };
  }, [keyData]);

  const keyTypeClass = keyData ? `redis-type-${keyData.type}` : '';

  return (
    <div className="redis-tab">
      <div className="tab-toolbar">
        <div className="tab-toolbar-left">
          <div className="segmented">
            <button className={mode === 'browser' ? 'active' : ''} onClick={() => setMode('browser')}>
              <IconKey size={12} /> Browser
            </button>
            <button className={mode === 'console' ? 'active' : ''} onClick={() => setMode('console')}>
              <IconTerminal size={12} /> Console
            </button>
          </div>
          {stats ? (
            <span className="table-meta">
              db{profile.redisDb ?? 0} · {formatNumber(stats.dbsize)} keys
              {stats.usedMemory !== undefined ? ` · ${formatBytes(stats.usedMemory)} memory` : ''}
              {stats.version ? ` · v${stats.version}` : ''}
            </span>
          ) : null}
          {readOnly ? <span className="db-badge readonly">read-only</span> : null}
        </div>
        <div className="tab-toolbar-right">
          <button className="db-icon-btn" title="Refresh stats" onClick={() => void loadStats()}>
            <IconRefresh size={13} />
          </button>
        </div>
      </div>

      {mode === 'browser' ? (
        <>
          <div className="grid-toolbar">
            <div className="redis-scan-controls">
              <IconSearch size={12} />
              <input
                className="db-input db-mono"
                value={pattern}
                onChange={(event) => setPattern(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void scan(true); }}
                placeholder="Match pattern, e.g. user:*"
                title="SCAN MATCH pattern"
              />
              <select className="db-select" value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)} title="Filter by type">
                <option value="">All types</option>
                <option value="string">string</option>
                <option value="hash">hash</option>
                <option value="list">list</option>
                <option value="set">set</option>
                <option value="zset">zset</option>
                <option value="stream">stream</option>
              </select>
              <button className="db-btn small" onClick={() => void scan(true)} disabled={scanning}>
                {scanning ? <span className="db-spinner" /> : <IconRefresh size={11} />}
                Scan
              </button>
              <button className="db-btn secondary small" onClick={() => void scan(false)} disabled={scanning || cursor === '0'}>
                Load more
              </button>
              {!readOnly ? (
                <button className="db-btn secondary small" onClick={() => { setCreateError(''); setCreateOpen(true); }}>
                  <IconPlus size={11} /> New key
                </button>
              ) : null}
            </div>
            <span style={{ flex: 1 }} />
            <span className="table-hint">{keys.length} key{keys.length === 1 ? '' : 's'} loaded{cursor !== '0' ? ' (more available)' : ''}</span>
          </div>
          {scanError ? <div className="db-error-banner"><IconWarning size={14} /><span>{scanError}</span></div> : null}
          <div className="redis-split">
            <div className="redis-key-list">
              {keys.length === 0 && !scanning ? <div className="table-hint" style={{ padding: 10 }}>No keys found</div> : null}
              {keys.map((key) => (
                <button
                  key={key}
                  className={`redis-key-item${selectedKey === key ? ' active' : ''}`}
                  onClick={() => selectKey(key)}
                  title={key}
                >
                  <span className="db-mono">{key}</span>
                </button>
              ))}
              {scanning && keys.length === 0 ? <div className="table-hint" style={{ padding: 10 }}><span className="db-spinner" /> Scanning…</div> : null}
            </div>
            <div className="redis-key-detail">
              {!selectedKey ? (
                <div className="db-empty">
                  <IconKey size={26} />
                  <div>Select a key to inspect or edit its value</div>
                  <div className="table-hint">Keys are listed with SCAN, never KEYS, so large keyspaces stay responsive.</div>
                </div>
              ) : (
                <>
                  <div className="redis-key-header">
                    <div className="redis-key-title">
                      <span className="db-mono redis-key-name" title={selectedKey}>{selectedKey}</span>
                      {keyData ? <span className={`db-badge ${keyTypeClass}`}>{keyData.type}</span> : null}
                      {keyData?.total !== undefined && keyData.truncated ? (
                        <span className="table-hint">{formatNumber(keyData.total)} total entries · showing first {formatNumber(Array.isArray(keyData.value) ? keyData.value.length : 0)}</span>
                      ) : null}
                    </div>
                    <div className="redis-key-actions">
                      <button className="db-icon-btn" title="Refresh key" onClick={refreshKey}><IconRefresh size={13} /></button>
                      {!readOnly ? (
                        <button className="db-icon-btn danger" title="Delete key" onClick={() => setDeleteTarget(selectedKey)}>
                          <IconTrash size={13} />
                        </button>
                      ) : null}
                    </div>
                  </div>
                  {keyData && keyData.type !== 'none' ? (
                    <div className="redis-ttl-row">
                      <span className="table-hint">
                        TTL: {keyData.ttl === -1 ? 'no expiry' : keyData.ttl === -2 ? '—' : `${formatNumber(keyData.ttl)} s`}
                      </span>
                      {!readOnly ? (
                        <>
                          <input
                            className="db-input redis-ttl-input"
                            placeholder="seconds"
                            value={ttlInput}
                            onChange={(event) => setTtlInput(event.target.value.replace(/[^0-9]/g, ''))}
                          />
                          <button
                            className="db-btn secondary small"
                            disabled={!ttlInput}
                            onClick={() => void applyTtl(Number(ttlInput))}
                          >
                            Set TTL
                          </button>
                          {keyData.ttl > 0 ? (
                            <button className="db-btn secondary small" onClick={() => void applyTtl(null)}>Persist</button>
                          ) : null}
                        </>
                      ) : null}
                    </div>
                  ) : null}
                  {keyData?.truncated && keyData.type !== 'string' ? (
                    <div className="db-notice" style={{ marginBottom: 8 }}>
                      Showing a partial view of this {keyData.type}. Use the console for full scans.
                    </div>
                  ) : null}
                  {keyLoading ? <div className="table-hint" style={{ padding: 12 }}><span className="db-spinner" /> Loading key…</div> : null}
                  {keyError ? <div className="db-error-banner"><IconWarning size={14} /><span>{keyError}</span></div> : null}
                  {keyData && typeSpecific && !keyLoading ? (
                    keyData.type === 'string' ? (
                      <StringEditor
                        profileId={profile.id}
                        keyName={keyData.key}
                        initialValue={typeSpecific.value as string}
                        ttl={keyData.ttl}
                        readOnly={readOnly}
                        truncated={Boolean(keyData.truncated)}
                        onChanged={refreshKey}
                      />
                    ) : keyData.type === 'hash' ? (
                      <HashEditor profileId={profile.id} keyName={keyData.key} pairs={typeSpecific.value as HashPair[]} readOnly={readOnly} onChanged={refreshKey} />
                    ) : keyData.type === 'list' ? (
                      <ListEditor profileId={profile.id} keyName={keyData.key} items={typeSpecific.value as ListItem[]} readOnly={readOnly} onChanged={refreshKey} />
                    ) : keyData.type === 'set' ? (
                      <SetEditor profileId={profile.id} keyName={keyData.key} members={typeSpecific.value as string[]} readOnly={readOnly} onChanged={refreshKey} />
                    ) : keyData.type === 'zset' ? (
                      <ZsetEditor profileId={profile.id} keyName={keyData.key} items={typeSpecific.value as ZsetItem[]} readOnly={readOnly} onChanged={refreshKey} />
                    ) : keyData.type === 'stream' ? (
                      <StreamViewer entries={typeSpecific.value as StreamEntry[]} />
                    ) : (
                      <pre className="redis-raw-value">{safeStringify(keyData.value)}</pre>
                    )
                  ) : null}
                </>
              )}
            </div>
          </div>
        </>
      ) : (
        <div className="redis-console">
          <div className="redis-console-input-row">
            <span className="redis-prompt">&gt;</span>
            <textarea
              className="db-textarea redis-console-input"
              rows={2}
              placeholder="Enter a Redis command, e.g. GET mykey or HGETALL user:1 (Ctrl/Cmd+Enter to run)"
              value={consoleInput}
              onChange={(event) => setConsoleInput(event.target.value)}
              onKeyDown={(event) => {
                if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') {
                  event.preventDefault();
                  void runConsole();
                }
              }}
            />
            <button className="db-btn" onClick={() => void runConsole()} disabled={consoleRunning || !consoleInput.trim()}>
              {consoleRunning ? <span className="db-spinner" /> : 'Run'}
            </button>
          </div>
          <div className="table-hint" style={{ padding: '4px 10px' }}>
            Blocking and administrative commands (SUBSCRIBE, BLPOP, CONFIG, FLUSHALL, EVAL, SELECT, MULTI…) are disabled to keep this connection usable.
            {readOnly ? ' Read-only mode only allows read commands.' : ''}
          </div>
          <div className="redis-console-output">
            {consoleEntries.length === 0 ? (
              <div className="db-empty">
                <IconTerminal size={24} />
                <div>Run commands and see formatted replies here</div>
              </div>
            ) : consoleEntries.map((entry) => (
              <div className="console-entry" key={entry.id}>
                <div className="console-command">
                  <span className="redis-prompt">&gt;</span>
                  <span className="db-mono">{entry.command}</span>
                  <span className="console-meta">{entry.elapsedMs} ms</span>
                </div>
                <pre className={`console-output db-mono${entry.ok ? '' : ' error'}`}>{entry.output}</pre>
              </div>
            ))}
          </div>
        </div>
      )}

      {createOpen ? (
        <Modal
          title="Create key"
          onClose={() => { if (!creating) setCreateOpen(false); }}
          width={460}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => setCreateOpen(false)} disabled={creating}>Cancel</button>
              <button className="db-btn" onClick={() => void submitCreate()} disabled={creating || !createKey.trim()}>
                {creating ? <span className="db-spinner" /> : null}
                Create key
              </button>
            </>
          }
        >
          <div className="db-field">
            <label>Key name</label>
            <input className="db-input db-mono" value={createKey} onChange={(event) => setCreateKey(event.target.value)} autoFocus placeholder="user:42" />
          </div>
          <div className="db-field">
            <label>Type</label>
            <select className="db-select" value={createType} onChange={(event) => setCreateType(event.target.value)}>
              <option value="string">String</option>
              <option value="hash">Hash</option>
              <option value="list">List</option>
              <option value="set">Set</option>
              <option value="zset">Sorted set</option>
            </select>
          </div>
          {createType === 'hash' ? (
            <div className="db-field">
              <label>First field</label>
              <input className="db-input" value={createField} onChange={(event) => setCreateField(event.target.value)} placeholder="field" />
            </div>
          ) : null}
          {createType === 'zset' ? (
            <div className="db-field">
              <label>Score</label>
              <input className="db-input" value={createScore} onChange={(event) => setCreateScore(event.target.value)} placeholder="0" />
            </div>
          ) : null}
          {createType === 'set' ? (
            <div className="db-field">
              <label>First member</label>
              <input className="db-input" value={createMember} onChange={(event) => setCreateMember(event.target.value)} placeholder="member" />
            </div>
          ) : createType === 'zset' ? (
            <div className="db-field">
              <label>First member</label>
              <input className="db-input" value={createMember} onChange={(event) => setCreateMember(event.target.value)} placeholder="member" />
            </div>
          ) : createType === 'hash' ? (
            <div className="db-field">
              <label>First value</label>
              <input className="db-input" value={createValue} onChange={(event) => setCreateValue(event.target.value)} placeholder="value" />
            </div>
          ) : (
            <div className="db-field">
              <label>Value</label>
              <textarea className="db-textarea" rows={4} value={createValue} onChange={(event) => setCreateValue(event.target.value)} />
            </div>
          )}
          {createError ? <div className="db-error-banner"><IconWarning size={14} /><span>{createError}</span></div> : null}
        </Modal>
      ) : null}

      {deleteTarget ? (
        <Modal
          title="Delete key"
          onClose={() => { if (!deleting) setDeleteTarget(null); }}
          width={420}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>Cancel</button>
              <button className="db-btn" style={{ background: '#c7483b' }} onClick={() => void confirmDeleteKey()} disabled={deleting}>
                {deleting ? <span className="db-spinner" /> : null}
                Delete key
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            Permanently delete <strong className="db-mono">{deleteTarget}</strong> from Redis? This cannot be undone.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
