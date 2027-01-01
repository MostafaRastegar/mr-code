import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  ChartWidget,
  DbProfile,
  ExtensionConfig,
  WorkbenchInitResult,
} from '../../../shared/types';
import { rpc } from '../rpc';
import { EngineTag } from '../components/EngineTag';
import { TableTab } from './TableTab';
import { QueryTab } from './QueryTab';
import { RedisTab } from './RedisTab';
import { ErTab } from './ErTab';
import { DashboardTab } from './DashboardTab';
import { DatabaseBrowser, type BrowserTableTarget } from './DatabaseBrowser';
import {
  IconCode,
  IconDashboard,
  IconDatabase,
  IconGraph,
  IconKey,
  IconLock,
  IconPlus,
  IconRefresh,
  IconTable,
  IconView,
  IconWarning,
  IconX,
} from '../components/Icons';
import { engineLabel } from '../lib/format';

type WorkTab =
  | {
      id: string;
      kind: 'table';
      title: string;
      database?: string;
      schema?: string;
      table: string;
      objectType?: 'table' | 'view';
    }
  | {
      id: string;
      kind: 'query';
      title: string;
      sql?: string;
      database?: string;
      schema?: string;
    }
  | {
      id: string;
      kind: 'redis' | 'er' | 'dashboard';
      title: string;
    };

interface WorkbenchAppProps {
  profileId: string;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function profileSubtitle(profile: DbProfile): string {
  if (profile.engine === 'sqlite') return profile.filePath || ':memory:';
  const host = profile.host || 'localhost';
  const port = profile.port ? `:${profile.port}` : '';
  if (profile.engine === 'redis') return `${host}${port} · db${profile.redisDb ?? 0}`;
  return `${host}${port}${profile.database ? `/${profile.database}` : ''}`;
}

function tabIcon(tab: WorkTab) {
  if (tab.kind === 'table') return tab.objectType === 'view' ? <IconView size={12} /> : <IconTable size={12} />;
  if (tab.kind === 'query') return <IconCode size={12} />;
  if (tab.kind === 'redis') return <IconKey size={12} />;
  if (tab.kind === 'er') return <IconGraph size={12} />;
  return <IconDashboard size={12} />;
}

function quoteBrowserIdentifier(engine: DbProfile['engine'], name: string): string {
  const quote = engine === 'clickhouse' ? '`' : '"';
  return `${quote}${name.replaceAll(quote, `${quote}${quote}`)}${quote}`;
}

function buildPreviewQuery(profile: DbProfile, target: BrowserTableTarget): string {
  const table = quoteBrowserIdentifier(profile.engine, target.table);
  if (profile.engine === 'postgres') {
    const schema = quoteBrowserIdentifier(profile.engine, target.schema || 'public');
    return `SELECT * FROM ${schema}.${table} LIMIT 100;`;
  }
  if (profile.engine === 'clickhouse') {
    const database = target.database || profile.database;
    return database ? `SELECT * FROM ${quoteBrowserIdentifier(profile.engine, database)}.${table} LIMIT 100;` : `SELECT * FROM ${table} LIMIT 100;`;
  }
  return `SELECT * FROM ${table} LIMIT 100;`;
}

export function WorkbenchApp({ profileId }: WorkbenchAppProps) {
  const [profile, setProfile] = useState<DbProfile | null>(null);
  const [config, setConfig] = useState<ExtensionConfig>({ defaultPageSize: 100, maxRows: 5000, confirmDestructive: true });
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [connectError, setConnectError] = useState('');
  const [booted, setBooted] = useState(false);
  const [bootError, setBootError] = useState('');
  const [dashboard, setDashboard] = useState<ChartWidget[]>([]);
  const [tabs, setTabs] = useState<WorkTab[]>([]);
  const [activeTabId, setActiveTabId] = useState('');
  const [browserOpen, setBrowserOpen] = useState(true);
  const tabsRef = useRef<WorkTab[]>([]);
  tabsRef.current = tabs;
  const activeTabRef = useRef('');
  activeTabRef.current = activeTabId;
  const queryCounter = useRef(1);
  const anyTabAddedRef = useRef(false);

  const updateTabs = useCallback((updater: (previous: WorkTab[]) => WorkTab[]) => {
    setTabs((previous) => {
      const next = updater(previous);
      tabsRef.current = next;
      return next;
    });
  }, []);

  const activateTab = useCallback((id: string) => {
    activeTabRef.current = id;
    setActiveTabId(id);
  }, []);

  const addTableTab = useCallback((target: { database?: string; schema?: string; table: string; objectType?: 'table' | 'view' }) => {
    if (!target.table) return;
    anyTabAddedRef.current = true;
    const id = `table:${target.database || ''}:${target.schema || ''}:${target.table}`;
    const exists = tabsRef.current.some((tab) => tab.id === id);
    if (!exists) {
      const tab: WorkTab = {
        id,
        kind: 'table',
        title: target.table,
        database: target.database,
        schema: target.schema,
        table: target.table,
        objectType: target.objectType,
      };
      updateTabs((previous) => [...previous, tab]);
    }
    activateTab(id);
  }, [activateTab, updateTabs]);

  const addQueryTab = useCallback((sql?: string, database?: string, schema?: string) => {
    anyTabAddedRef.current = true;
    const serial = queryCounter.current++;
    const id = `query:${serial}:${Date.now()}`;
    const tab: WorkTab = { id, kind: 'query', title: `Query ${serial}`, sql, database, schema };
    updateTabs((previous) => [...previous, tab]);
    activateTab(id);
  }, [activateTab, updateTabs]);

  const ensureSingletonTab = useCallback((kind: 'redis' | 'er' | 'dashboard') => {
    anyTabAddedRef.current = true;
    const id = kind;
    const label = kind === 'redis' ? 'Redis' : kind === 'er' ? 'ER Diagram' : 'Dashboard';
    const exists = tabsRef.current.some((tab) => tab.id === id);
    if (!exists) {
      updateTabs((previous) => [...previous, { id, kind, title: label }]);
    }
    activateTab(id);
  }, [activateTab, updateTabs]);

  const closeTab = useCallback((id: string) => {
    const current = tabsRef.current;
    const index = current.findIndex((tab) => tab.id === id);
    const remaining = current.filter((tab) => tab.id !== id);
    updateTabs(() => remaining);
    if (activeTabRef.current === id) {
      const nextTab = remaining[Math.max(0, index - 1)] || remaining[0];
      activateTab(nextTab?.id || '');
    }
  }, [activateTab, updateTabs]);

  const connectToProfile = useCallback(async (): Promise<boolean> => {
    setConnecting(true);
    setConnectError('');
    try {
      await rpc.request('connections.connect', { profileId });
      setConnected(true);
      return true;
    } catch (error) {
      setConnected(false);
      setConnectError(errorText(error));
      return false;
    } finally {
      setConnecting(false);
    }
  }, [profileId]);

  const refreshProfile = useCallback(async () => {
    try {
      const list = await rpc.request<DbProfile[]>('profiles.list');
      const found = list.find((entry) => entry.id === profileId);
      if (found) setProfile(found);
      else setBootError('This connection profile no longer exists.');
    } catch {
      // ignore
    }
  }, [profileId]);

  useEffect(() => {
    let cancelled = false;
    const offs = [
      rpc.on('open-table', (payload: { database?: string; schema?: string; table: string; objectType?: 'table' | 'view' }) => {
        addTableTab(payload);
      }),
      rpc.on('open-tab', (payload: { tab: string; sql?: string; database?: string; schema?: string }) => {
        if (payload.tab === 'query') addQueryTab(payload.sql, payload.database, payload.schema);
        else if (payload.tab === 'redis' || payload.tab === 'er' || payload.tab === 'dashboard') ensureSingletonTab(payload.tab);
      }),
      rpc.on('connection-changed', (payload: { profileId: string; connected: boolean }) => {
        if (!payload || payload.profileId !== profileId) return;
        setConnected(payload.connected);
        if (payload.connected) {
          setConnectError('');
        } else {
          setConnectError('Connection closed. Reconnect to continue.');
        }
      }),
      rpc.on('profiles-changed', () => {
        void refreshProfile();
      }),
    ];

    const boot = async () => {
      try {
        await rpc.request('workbench.ready');
        const init = await rpc.request<WorkbenchInitResult>('workbench.init', { profileId });
        if (cancelled) return;
        setProfile(init.profile);
        setConfig(init.config);
        setDashboard(init.dashboard);
        if (init.connected) {
          setConnected(true);
        } else {
          await connectToProfile();
        }
        if (cancelled) return;
        setBooted(true);
        if (!anyTabAddedRef.current) {
          if (init.profile.engine === 'redis') ensureSingletonTab('redis');
          else addQueryTab();
        }
      } catch (error) {
        if (!cancelled) setBootError(errorText(error));
      }
    };
    void boot();
    return () => {
      cancelled = true;
      for (const off of offs) off();
    };
  }, [profileId, addQueryTab, addTableTab, connectToProfile, ensureSingletonTab, refreshProfile]);

  const persistDashboard = useCallback(async (widgets: ChartWidget[]) => {
    setDashboard(widgets);
    await rpc.request('dashboard.save', { profileId, widgets });
  }, [profileId]);

  const openTableQuery = useCallback(
    (target: BrowserTableTarget) => {
      if (!profile) return;
      addQueryTab(buildPreviewQuery(profile, target), target.database, target.schema);
    },
    [profile, addQueryTab]
  );

  const handleReconnect = async () => {
    const ok = await connectToProfile();
    if (ok && !anyTabAddedRef.current) {
      if (profile?.engine === 'redis') ensureSingletonTab('redis');
      else addQueryTab();
    }
  };

  const activeTab = tabs.find((tab) => tab.id === activeTabId) || null;
  const activeTableTarget =
    activeTab && activeTab.kind === 'table'
      ? { database: activeTab.database, schema: activeTab.schema, table: activeTab.table }
      : null;

  if (bootError) {
    return (
      <div className="wb-root">
        <div className="db-empty" style={{ height: '100%' }}>
          <IconWarning size={28} />
          <div>{bootError}</div>
        </div>
      </div>
    );
  }

  if (!booted || !profile) {
    return (
      <div className="wb-root">
        <div className="db-empty" style={{ height: '100%' }}>
          <span className="db-spinner" />
          <div>Loading workbench…</div>
        </div>
      </div>
    );
  }

  const isRedis = profile.engine === 'redis';

  return (
    <div className="wb-root">
      <header className="wb-header">
        <div className="wb-profile">
          <EngineTag engine={profile.engine} />
          <div className="wb-profile-text">
            <div className="wb-profile-name">
              {profile.name}
              {profile.readOnly ? (
                <span className="db-badge readonly"><IconLock size={10} /> Read-only</span>
              ) : null}
            </div>
            <div className="wb-profile-sub">{engineLabel(profile.engine)} · {profileSubtitle(profile)}</div>
          </div>
        </div>
        <div className="wb-header-actions">
          {!isRedis ? (
            <>
              <button
                className={`db-btn secondary small${browserOpen ? ' active' : ''}`}
                onClick={() => setBrowserOpen((open) => !open)}
                title={browserOpen ? 'Hide database browser' : 'Show database browser'}
              >
                <IconDatabase size={12} /> Explorer
              </button>
              <button className="db-btn small" onClick={() => addQueryTab()} title="Open a new SQL query tab">
                <IconPlus size={12} /> New Query
              </button>
              <button className="db-btn secondary small" onClick={() => ensureSingletonTab('er')} title="Open ER diagram">
                <IconGraph size={12} /> ER Diagram
              </button>
              <button className="db-btn secondary small" onClick={() => ensureSingletonTab('dashboard')} title="Open dashboard">
                <IconDashboard size={12} /> Dashboard
              </button>
            </>
          ) : (
            <button className="db-btn secondary small" onClick={() => ensureSingletonTab('redis')}>
              <IconKey size={12} /> Redis Browser
            </button>
          )}
          <span className={`wb-conn-status${connected ? ' connected' : ''}`} title={connected ? 'Connected' : 'Disconnected'}>
            <span className="wb-conn-dot" />
            {connected ? 'Connected' : connecting ? 'Connecting…' : 'Disconnected'}
          </span>
          {!connected && !connecting ? (
            <button className="db-btn small" onClick={() => void handleReconnect()}>
              <IconRefresh size={12} /> Reconnect
            </button>
          ) : null}
        </div>
      </header>

      <div className="wb-body">
        {!isRedis && browserOpen ? (
          <aside className="wb-browser-pane">
            <DatabaseBrowser
              profile={profile}
              activeTable={activeTableTarget}
              onOpenTable={addTableTab}
              onOpenQuery={openTableQuery}
            />
          </aside>
        ) : null}
        <div className="wb-main">
      <nav className="wb-tabs">
        {tabs.map((tab) => (
          <div
            key={tab.id}
            className={`wb-tab${tab.id === activeTabId ? ' active' : ''}`}
            onClick={() => activateTab(tab.id)}
            title={tab.kind === 'table' ? [tab.schema, tab.table].filter(Boolean).join('.') : tab.title}
          >
            <span className="wb-tab-icon">{tabIcon(tab)}</span>
            <span className="wb-tab-title">{tab.title}</span>
            <button
              className="wb-tab-close"
              title="Close tab"
              onClick={(event) => {
                event.stopPropagation();
                closeTab(tab.id);
              }}
            >
              <IconX size={11} />
            </button>
          </div>
        ))}
        <div className="wb-tabs-spacer" />
      </nav>

      <div className="wb-content">
        {tabs.length === 0 ? (
          <div className="db-empty" style={{ height: '100%' }}>
            <IconCode size={28} />
            <div>No open tabs</div>
            {!isRedis ? (
              <button className="db-btn" onClick={() => addQueryTab()}>
                <IconPlus size={12} /> New Query
              </button>
            ) : (
              <button className="db-btn" onClick={() => ensureSingletonTab('redis')}>
                <IconKey size={12} /> Open Redis browser
              </button>
            )}
          </div>
        ) : (
          tabs.map((tab) => (
            <div key={tab.id} className="wb-tab-pane" style={{ display: tab.id === activeTabId ? 'flex' : 'none' }}>
              {tab.kind === 'table' ? (
                <TableTab
                  profile={profile}
                  config={config}
                  database={tab.database}
                  schema={tab.schema}
                  table={tab.table}
                  objectType={tab.objectType}
                />
              ) : tab.kind === 'query' ? (
                <QueryTab
                  profile={profile}
                  initialSql={tab.sql}
                  initialDatabase={tab.database}
                  initialSchema={tab.schema}
                />
              ) : tab.kind === 'redis' ? (
                <RedisTab profile={profile} />
              ) : tab.kind === 'er' ? (
                <ErTab profile={profile} />
              ) : (
                <DashboardTab profile={profile} widgets={dashboard} onDashboardChange={persistDashboard} />
              )}
            </div>
          ))
        )}
        {!connected && booted ? (
          <div className="wb-disconnected-overlay">
            <div className="wb-disconnected-card">
              <IconWarning size={24} />
              <div className="wb-disconnected-title">Not connected</div>
              <div className="table-hint">{connectError || 'The database connection is not active.'}</div>
              <button className="db-btn" onClick={() => void handleReconnect()} disabled={connecting}>
                {connecting ? <span className="db-spinner" /> : <IconRefresh size={12} />}
                Reconnect
              </button>
            </div>
          </div>
        ) : null}
      </div>
        </div>
      </div>
    </div>
  );
}

export type { WorkTab };
