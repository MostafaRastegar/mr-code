import { useMemo, useState } from 'react';
import type { DbProfile, Engine, ProfileInput, SslMode, TestConnectionResult } from '../../../shared/types';
import { defaultPort, parseConnectionString } from '../../../shared/connection-string';
import { rpc } from '../rpc';
import { EngineTag } from '../components/EngineTag';
import { Modal } from '../components/Modal';
import { IconCheck, IconWarning } from '../components/Icons';

interface ProfileDialogProps {
  profile?: DbProfile | null;
  onClose: () => void;
  onSaved: (profile: DbProfile) => void;
}

const ENGINES: Engine[] = ['postgres', 'sqlite', 'redis', 'clickhouse'];

const ENGINE_HINTS: Record<Engine, string> = {
  postgres: 'postgres://user:pass@localhost:5432/mydb',
  sqlite: 'sqlite:/path/to/database.db',
  redis: 'redis://localhost:6379/0',
  clickhouse: 'clickhouse://default:@localhost:8123/default',
};

function defaultPortFor(engine: Engine): string {
  return engine === 'sqlite' ? '' : String(defaultPort(engine));
}

export function ProfileDialog({ profile, onClose, onSaved }: ProfileDialogProps) {
  const editing = Boolean(profile?.id);
  const [name, setName] = useState(profile?.name || '');
  const [engine, setEngine] = useState<Engine>(profile?.engine || 'postgres');
  const [host, setHost] = useState(profile?.host || 'localhost');
  const [port, setPort] = useState(profile?.port ? String(profile.port) : defaultPortFor(profile?.engine || 'postgres'));
  const [database, setDatabase] = useState(profile?.database || '');
  const [user, setUser] = useState(profile?.user || '');
  const [password, setPassword] = useState('');
  const [clearPassword, setClearPassword] = useState(false);
  const [sslMode, setSslMode] = useState<SslMode>(profile?.sslMode || 'disable');
  const [filePath, setFilePath] = useState(profile?.filePath || '');
  const [redisDb, setRedisDb] = useState(profile?.redisDb !== undefined ? String(profile.redisDb) : '0');
  const [readOnly, setReadOnly] = useState(Boolean(profile?.readOnly));
  const [sshEnabled, setSshEnabled] = useState(Boolean(profile?.ssh?.enabled));
  const [sshHost, setSshHost] = useState(profile?.ssh?.host || '');
  const [sshPort, setSshPort] = useState(profile?.ssh?.port ? String(profile.ssh.port) : '22');
  const [sshUser, setSshUser] = useState(profile?.ssh?.user || '');
  const [sshKeyPath, setSshKeyPath] = useState(profile?.ssh?.keyPath || '');
  const [connectionString, setConnectionString] = useState('');
  const [parseError, setParseError] = useState('');
  const [error, setError] = useState('');
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [testResult, setTestResult] = useState<TestConnectionResult | null>(null);

  const hasStoredPassword = Boolean(profile?.hasPassword);
  const isNetworkEngine = engine !== 'sqlite';

  const passwordFieldValue = useMemo(() => {
    if (password !== '') return password;
    if (clearPassword) return '';
    return undefined;
  }, [password, clearPassword]);

  const buildInput = (): ProfileInput => {
    const parsedPort = Number(port);
    const parsedRedisDb = Number(redisDb);
    return {
      id: profile?.id,
      name: name.trim() || `${engine} connection`,
      engine,
      host: isNetworkEngine ? host.trim() : undefined,
      port: isNetworkEngine && Number.isFinite(parsedPort) && parsedPort > 0 ? parsedPort : undefined,
      database: engine === 'redis' ? undefined : isNetworkEngine ? database.trim() || undefined : undefined,
      user: isNetworkEngine ? user.trim() || undefined : undefined,
      password: passwordFieldValue,
      sslMode: isNetworkEngine ? sslMode : 'disable',
      filePath: engine === 'sqlite' ? filePath.trim() : undefined,
      redisDb: engine === 'redis' ? (Number.isFinite(parsedRedisDb) ? parsedRedisDb : 0) : undefined,
      readOnly,
      ssh: isNetworkEngine && sshEnabled && sshHost.trim() && sshUser.trim()
        ? {
            enabled: true,
            host: sshHost.trim(),
            port: sshPort.trim() && Number.isFinite(Number(sshPort)) ? Number(sshPort) : undefined,
            user: sshUser.trim(),
            keyPath: sshKeyPath.trim() || undefined,
          }
        : undefined,
    };
  };

  const validate = (): string => {
    if (engine === 'sqlite') {
      if (!filePath.trim()) return 'SQLite file path is required';
    } else if (!host.trim()) {
      return 'Host is required';
    }
    if (sshEnabled && isNetworkEngine) {
      if (!sshHost.trim() || !sshUser.trim()) return 'SSH host and user are required when the SSH tunnel is enabled';
    }
    return '';
  };

  const browseSqliteFile = async () => {
    try {
      const picked = await rpc.request<string | null>('dialog.pickFile', { title: 'Select SQLite database file' });
      if (picked) setFilePath(picked);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const browseSshKey = async () => {
    try {
      const picked = await rpc.request<string | null>('dialog.pickFile', { title: 'Select SSH private key' });
      if (picked) setSshKeyPath(picked);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    }
  };

  const applyConnectionString = () => {
    setParseError('');
    try {
      const parsed = parseConnectionString(connectionString);
      setEngine(parsed.engine);
      if (parsed.host) setHost(parsed.host);
      if (parsed.port) setPort(String(parsed.port));
      else setPort(defaultPortFor(parsed.engine));
      if (parsed.database !== undefined) setDatabase(parsed.database);
      if (parsed.user !== undefined) setUser(parsed.user);
      if (parsed.password !== undefined) {
        setPassword(parsed.password);
        setClearPassword(false);
      }
      if (parsed.sslMode) setSslMode(parsed.sslMode);
      if (parsed.filePath !== undefined) setFilePath(parsed.filePath);
      if (parsed.redisDb !== undefined) setRedisDb(String(parsed.redisDb));
      if (!name.trim()) {
        const label = parsed.engine === 'sqlite' ? (parsed.filePath || 'sqlite') : `${parsed.host || 'localhost'}${parsed.database ? `/${parsed.database}` : ''}`;
        setName(label);
      }
    } catch (parseFailure) {
      setParseError(parseFailure instanceof Error ? parseFailure.message : String(parseFailure));
    }
  };

  const handleEngineChange = (next: Engine) => {
    const previousDefault = defaultPortFor(engine);
    setEngine(next);
    if (next === 'sqlite') {
      setPort('');
    } else if (!port || port === previousDefault) {
      setPort(defaultPortFor(next));
    }
    setTestResult(null);
    setError('');
  };

  const handleTest = async () => {
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setError('');
    setTestResult(null);
    setTesting(true);
    try {
      const result = await rpc.request<TestConnectionResult>('profiles.test', { profile: buildInput() });
      setTestResult(result);
    } catch (failure) {
      setTestResult({ ok: false, message: failure instanceof Error ? failure.message : String(failure) });
    } finally {
      setTesting(false);
    }
  };

  const handleSave = async () => {
    const validation = validate();
    if (validation) {
      setError(validation);
      return;
    }
    setError('');
    setSaving(true);
    try {
      const saved = await rpc.request<DbProfile>('profiles.save', { profile: buildInput() });
      onSaved(saved);
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Modal
      title={editing ? 'Edit Connection' : 'Add Connection'}
      onClose={onClose}
      width={600}
      footer={
        <>
          <button className="db-btn secondary" onClick={handleTest} disabled={testing || saving}>
            {testing ? <span className="db-spinner" /> : null}
            Test Connection
          </button>
          <span style={{ flex: 1 }} />
          <button className="db-btn secondary" onClick={onClose} disabled={saving}>
            Cancel
          </button>
          <button className="db-btn" onClick={handleSave} disabled={saving || testing}>
            {saving ? <span className="db-spinner" /> : null}
            Save
          </button>
        </>
      }
    >
      <div className="db-field">
        <label>Connection string (optional)</label>
        <div className="db-field-row">
          <input
            className="db-input db-mono"
            placeholder={ENGINE_HINTS[engine]}
            value={connectionString}
            onChange={(event) => setConnectionString(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter') applyConnectionString();
            }}
          />
          <button className="db-btn secondary" onClick={applyConnectionString} style={{ flex: 'none' }}>
            Parse
          </button>
        </div>
        {parseError ? <span className="db-inline-error">{parseError}</span> : (
          <span className="db-field-hint">Paste a URL for PostgreSQL, Redis, ClickHouse or SQLite and press Parse to fill the form.</span>
        )}
      </div>

      <div className="db-grid-2">
        <div className="db-field">
          <label>Name</label>
          <input className="db-input" value={name} onChange={(event) => setName(event.target.value)} placeholder="My database" />
        </div>
        <div className="db-field">
          <label>Engine</label>
          <div className="db-field-row">
            <EngineTag engine={engine} />
            <select className="db-select" value={engine} onChange={(event) => handleEngineChange(event.target.value as Engine)}>
              {ENGINES.map((entry) => (
                <option key={entry} value={entry}>
                  {entry === 'postgres' ? 'PostgreSQL' : entry === 'sqlite' ? 'SQLite' : entry === 'redis' ? 'Redis' : 'ClickHouse'}
                </option>
              ))}
            </select>
          </div>
        </div>
      </div>

      {engine === 'sqlite' ? (
        <div className="db-field">
          <label>Database file path</label>
          <div className="db-field-row">
            <input
              className="db-input db-mono"
              value={filePath}
              onChange={(event) => setFilePath(event.target.value)}
              placeholder="/path/to/database.sqlite or :memory:"
            />
            <button className="db-btn secondary" style={{ flex: 'none' }} onClick={() => void browseSqliteFile()}>
              Browse
            </button>
          </div>
          <span className="db-field-hint">The file is read into memory and written back atomically after each change.</span>
        </div>
      ) : (
        <>
          <div className="db-grid-3">
            <div className="db-field">
              <label>Host</label>
              <input className="db-input" value={host} onChange={(event) => setHost(event.target.value)} placeholder="localhost" />
            </div>
            <div className="db-field">
              <label>Port</label>
              <input className="db-input" value={port} onChange={(event) => setPort(event.target.value.replace(/[^0-9]/g, ''))} placeholder={defaultPortFor(engine)} />
            </div>
            {engine === 'redis' ? (
              <div className="db-field">
                <label>Database index</label>
                <input className="db-input" value={redisDb} onChange={(event) => setRedisDb(event.target.value.replace(/[^0-9]/g, ''))} placeholder="0" />
              </div>
            ) : (
              <div className="db-field">
                <label>Database</label>
                <input className="db-input" value={database} onChange={(event) => setDatabase(event.target.value)} placeholder="mydb" />
              </div>
            )}
          </div>
          <div className="db-grid-2">
            <div className="db-field">
              <label>User</label>
              <input className="db-input" value={user} onChange={(event) => setUser(event.target.value)} placeholder={engine === 'clickhouse' ? 'default' : 'postgres'} />
            </div>
            <div className="db-field">
              <label>Password</label>
              <input
                className="db-input"
                type="password"
                value={password}
                onChange={(event) => {
                  setPassword(event.target.value);
                  if (event.target.value !== '') setClearPassword(false);
                }}
                placeholder={editing && hasStoredPassword ? 'Stored securely — leave blank to keep' : ''}
              />
              {editing && hasStoredPassword ? (
                <label className="db-checkbox" style={{ marginTop: 2 }}>
                  <input
                    type="checkbox"
                    checked={clearPassword}
                    onChange={(event) => {
                      setClearPassword(event.target.checked);
                      if (event.target.checked) setPassword('');
                    }}
                  />
                  Clear stored password
                </label>
              ) : null}
            </div>
          </div>
          <div className="db-grid-2">
            <div className="db-field">
              <label>SSL / TLS</label>
              <select className="db-select" value={sslMode} onChange={(event) => setSslMode(event.target.value as SslMode)}>
                <option value="disable">Disabled</option>
                <option value="prefer">Prefer</option>
                <option value="require">Require (no certificate verification)</option>
                <option value="verify-full">Verify full certificate</option>
              </select>
            </div>
          </div>
        </>
      )}

      <label className="db-checkbox" style={{ margin: '4px 0 12px' }}>
        <input type="checkbox" checked={readOnly} onChange={(event) => setReadOnly(event.target.checked)} />
        Read-only mode — block writes, edits, imports and destructive statements
      </label>

      {isNetworkEngine ? (
        <div className="db-section-box">
          <label className="db-checkbox">
            <input type="checkbox" checked={sshEnabled} onChange={(event) => setSshEnabled(event.target.checked)} />
            Connect through an SSH tunnel
          </label>
          {sshEnabled ? (
            <div style={{ marginTop: 10 }}>
              <div className="db-grid-3">
                <div className="db-field">
                  <label>SSH host</label>
                  <input className="db-input" value={sshHost} onChange={(event) => setSshHost(event.target.value)} placeholder="bastion.example.com" />
                </div>
                <div className="db-field">
                  <label>SSH port</label>
                  <input className="db-input" value={sshPort} onChange={(event) => setSshPort(event.target.value.replace(/[^0-9]/g, ''))} placeholder="22" />
                </div>
                <div className="db-field">
                  <label>SSH user</label>
                  <input className="db-input" value={sshUser} onChange={(event) => setSshUser(event.target.value)} placeholder="ubuntu" />
                </div>
              </div>
              <div className="db-field" style={{ marginBottom: 0 }}>
                <label>Private key path (optional)</label>
                <div className="db-field-row">
                  <input className="db-input db-mono" value={sshKeyPath} onChange={(event) => setSshKeyPath(event.target.value)} placeholder="~/.ssh/id_ed25519" />
                  <button className="db-btn secondary" style={{ flex: 'none' }} onClick={() => void browseSshKey()}>
                    Browse
                  </button>
                </div>
                <span className="db-field-hint">Uses the system ssh binary with BatchMode (keys must not require an interactive passphrase prompt).</span>
              </div>
            </div>
          ) : null}
        </div>
      ) : null}

      {error ? (
        <div className="db-error-banner">
          <IconWarning size={14} />
          <span>{error}</span>
        </div>
      ) : null}
      {testResult ? (
        <div className={testResult.ok ? 'db-success-banner' : 'db-error-banner'}>
          {testResult.ok ? <IconCheck size={14} /> : <IconWarning size={14} />}
          <span>{testResult.message}</span>
        </div>
      ) : null}
    </Modal>
  );
}
