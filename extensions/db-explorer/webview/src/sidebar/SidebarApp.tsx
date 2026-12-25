import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { DbProfile, MetaChildrenRequest, SidebarInitResult, TreeNode } from '../../../shared/types';
import { rpc } from '../rpc';
import { EngineTag } from '../components/EngineTag';
import { Modal } from '../components/Modal';
import { ProfileDialog } from './ProfileDialog';
import {
  IconChevronDown,
  IconChevronRight,
  IconColumns,
  IconDatabase,
  IconFolder,
  IconKey,
  IconLock,
  IconPencil,
  IconPlug,
  IconPlus,
  IconRefresh,
  IconSearch,
  IconTable,
  IconTrash,
  IconView,
  IconWarning,
  IconX,
} from '../components/Icons';

interface ParentRef {
  kind: 'root' | 'database' | 'schema' | 'table';
  database?: string;
  schema?: string;
  table?: string;
}

interface TreeContextValue {
  childrenCache: Record<string, TreeNode[]>;
  expandedNodes: Set<string>;
  loadingKeys: Set<string>;
  loadChildren: (profileId: string, parent: ParentRef, parentKey: string) => Promise<void>;
  toggleNode: (nodeKey: string) => void;
  openTable: (profileId: string, node: TreeNode) => void;
  openRedis: (profileId: string) => void;
}

const TreeContext = createContext<TreeContextValue>({
  childrenCache: {},
  expandedNodes: new Set(),
  loadingKeys: new Set(),
  loadChildren: async () => undefined,
  toggleNode: () => undefined,
  openTable: () => undefined,
  openRedis: () => undefined,
});

function nodeKey(profileId: string, node: TreeNode): string {
  return `node:${profileId}:${node.id}`;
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

function NodeIcon({ node }: { node: TreeNode }) {
  if (node.kind === 'database') return <IconDatabase size={13} />;
  if (node.kind === 'schema') return <IconFolder size={13} />;
  if (node.kind === 'table') return <IconTable size={13} />;
  if (node.kind === 'view') return <IconView size={13} />;
  if (node.kind === 'redis') return <IconKey size={13} />;
  return node.isPrimaryKey ? <IconKey size={12} /> : <IconColumns size={12} />;
}

function TreeLevel({
  profileId,
  parent,
  parentKey,
  depth,
}: {
  profileId: string;
  parent: ParentRef;
  parentKey: string;
  depth: number;
}) {
  const ctx = useContext(TreeContext);
  const children = ctx.childrenCache[parentKey];
  const loading = ctx.loadingKeys.has(parentKey);

  useEffect(() => {
    if (children === undefined && !loading) {
      void ctx.loadChildren(profileId, parent, parentKey);
    }
  }, [parentKey, children, loading, profileId]);

  if (children === undefined) {
    return (
      <div className="tree-status" style={{ paddingLeft: 16 + depth * 12 }}>
        {loading ? <><span className="db-spinner" /> Loading…</> : 'No items'}
      </div>
    );
  }
  if (children.length === 0) {
    return <div className="tree-status" style={{ paddingLeft: 16 + depth * 12 }}>Empty</div>;
  }
  return (
    <>
      {children.map((node) => {
        const key = nodeKey(profileId, node);
        const expanded = ctx.expandedNodes.has(key);
        const hasChildren = Boolean(node.hasChildren);
        const isColumn = node.kind === 'column';
        const isTable = node.kind === 'table' || node.kind === 'view';
        const togglesOnRow = node.kind === 'database' || node.kind === 'schema';
        const handleRowClick = () => {
          if (togglesOnRow) ctx.toggleNode(key);
          else if (isTable) ctx.openTable(profileId, node);
          else if (node.kind === 'redis') ctx.openRedis(profileId);
        };
        return (
          <div key={node.id}>
            <div
              className={`tree-row${isColumn ? ' column' : ''}`}
              style={{ paddingLeft: 6 + depth * 12 }}
              onClick={handleRowClick}
              title={isColumn ? `${node.label} · ${node.subtitle || node.dataType || ''}${node.isPrimaryKey ? ' (primary key)' : ''}` : node.label}
            >
              {hasChildren ? (
                <button
                  className="tree-caret"
                  onClick={(event) => {
                    event.stopPropagation();
                    ctx.toggleNode(key);
                  }}
                  title={expanded ? 'Collapse' : 'Expand'}
                >
                  {expanded ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                </button>
              ) : (
                <span className="tree-caret-spacer" />
              )}
              <span className={`tree-icon kind-${node.kind}`}>
                <NodeIcon node={node} />
              </span>
              <span className="tree-label">{node.label}</span>
              {isColumn ? (
                <span className="tree-sub">
                  {node.dataType || ''}
                  {node.isPrimaryKey ? ' · PK' : ''}
                  {node.nullable === false ? ' · not null' : ''}
                </span>
              ) : null}
            </div>
            {hasChildren && expanded ? (
              <TreeLevel
                profileId={profileId}
                parent={{
                  kind: node.kind === 'table' || node.kind === 'view' ? 'table' : node.kind === 'schema' ? 'schema' : 'database',
                  database: node.database,
                  schema: node.schema,
                  table: node.table,
                }}
                parentKey={key}
                depth={depth + 1}
              />
            ) : null}
          </div>
        );
      })}
    </>
  );
}

export function SidebarApp() {
  const [profiles, setProfiles] = useState<DbProfile[]>([]);
  const [connected, setConnected] = useState<Set<string>>(new Set());
  const connectedRef = useRef<Set<string>>(new Set());
  const [expandedProfiles, setExpandedProfiles] = useState<Set<string>>(new Set());
  const expandedProfilesRef = useRef<Set<string>>(new Set());
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [childrenCache, setChildrenCache] = useState<Record<string, TreeNode[]>>({});
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());
  const loadingRef = useRef<Set<string>>(new Set());
  const [connecting, setConnecting] = useState<Set<string>>(new Set());
  const [profileErrors, setProfileErrors] = useState<Record<string, string>>({});
  const [toast, setToast] = useState<{ kind: 'error' | 'info'; text: string } | null>(null);
  const [dialog, setDialog] = useState<{ profile?: DbProfile | null } | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<DbProfile | null>(null);
  const [deleting, setDeleting] = useState(false);
  const [filter, setFilter] = useState('');

  const showToast = useCallback((kind: 'error' | 'info', text: string) => {
    setToast({ kind, text });
  }, []);

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(timer);
  }, [toast]);

  const updateConnected = useCallback((next: Set<string>) => {
    connectedRef.current = next;
    setConnected(next);
  }, []);

  const updateExpandedProfiles = useCallback((updater: (previous: Set<string>) => Set<string>) => {
    setExpandedProfiles((previous) => {
      const next = updater(previous);
      expandedProfilesRef.current = next;
      return next;
    });
  }, []);

  const clearProfileCache = useCallback((profileId: string) => {
    setChildrenCache((previous) => {
      const next: Record<string, TreeNode[]> = {};
      for (const [key, value] of Object.entries(previous)) {
        if (key === `root:${profileId}`) continue;
        if (key.startsWith(`node:${profileId}:`)) continue;
        next[key] = value;
      }
      return next;
    });
    setExpandedNodes((previous) => new Set(Array.from(previous).filter((key) => !key.startsWith(`node:${profileId}:`))));
    loadingRef.current = new Set(Array.from(loadingRef.current).filter((key) => !key.startsWith(`node:${profileId}:`) && key !== `root:${profileId}`));
    setLoadingKeys(new Set(loadingRef.current));
  }, []);

  const refresh = useCallback(async () => {
    try {
      const init = await rpc.request<SidebarInitResult>('sidebar.init');
      setProfiles(init.profiles);
      updateConnected(new Set(init.connected));
    } catch (error) {
      showToast('error', errorText(error));
    }
  }, [showToast, updateConnected]);

  const refreshRef = useRef(refresh);
  refreshRef.current = refresh;

  const ensureConnected = useCallback(async (profileId: string): Promise<boolean> => {
    if (connectedRef.current.has(profileId)) return true;
    setConnecting((previous) => new Set(previous).add(profileId));
    setProfileErrors((previous) => {
      const next = { ...previous };
      delete next[profileId];
      return next;
    });
    try {
      await rpc.request('connections.connect', { profileId });
      updateConnected(new Set(connectedRef.current).add(profileId));
      return true;
    } catch (error) {
      const message = errorText(error);
      setProfileErrors((previous) => ({ ...previous, [profileId]: message }));
      showToast('error', `Connection failed: ${message}`);
      return false;
    } finally {
      setConnecting((previous) => {
        const next = new Set(previous);
        next.delete(profileId);
        return next;
      });
    }
  }, [showToast, updateConnected]);

  const disconnectProfile = useCallback(async (profileId: string) => {
    try {
      await rpc.request('connections.disconnect', { profileId });
      updateConnected(new Set(Array.from(connectedRef.current).filter((id) => id !== profileId)));
      updateExpandedProfiles((previous) => {
        const next = new Set(previous);
        next.delete(profileId);
        return next;
      });
      clearProfileCache(profileId);
    } catch (error) {
      showToast('error', errorText(error));
    }
  }, [clearProfileCache, showToast, updateConnected, updateExpandedProfiles]);

  useEffect(() => {
    void refreshRef.current();
    const offs = [
      rpc.on('profiles-changed', () => {
        void refreshRef.current();
      }),
      rpc.on('connection-changed', (payload: { profileId: string; connected: boolean }) => {
        if (!payload?.profileId) return;
        if (payload.connected) {
          updateConnected(new Set(connectedRef.current).add(payload.profileId));
        } else {
          updateConnected(new Set(Array.from(connectedRef.current).filter((id) => id !== payload.profileId)));
          updateExpandedProfiles((previous) => {
            const next = new Set(previous);
            next.delete(payload.profileId);
            return next;
          });
          clearProfileCache(payload.profileId);
        }
      }),
      rpc.on('add-profile', () => setDialog({})),
      rpc.on('refresh', () => {
        setChildrenCache({});
        setExpandedNodes(new Set());
        loadingRef.current.clear();
        setLoadingKeys(new Set());
        void refreshRef.current();
      }),
    ];
    void rpc.request('sidebar.ready');
    return () => {
      for (const off of offs) off();
    };
  }, [clearProfileCache, updateConnected, updateExpandedProfiles]);

  const loadChildren = useCallback(async (profileId: string, parent: ParentRef, parentKey: string) => {
    if (loadingRef.current.has(parentKey)) return;
    loadingRef.current.add(parentKey);
    setLoadingKeys(new Set(loadingRef.current));
    try {
      const request: MetaChildrenRequest = {
        profileId,
        parentKind: parent.kind,
        database: parent.database,
        schema: parent.schema,
        table: parent.table,
      };
      const nodes = await rpc.request<TreeNode[]>('meta.children', { ...request });
      setChildrenCache((previous) => ({ ...previous, [parentKey]: nodes }));
      setProfileErrors((previous) => {
        if (!previous[profileId]) return previous;
        const next = { ...previous };
        delete next[profileId];
        return next;
      });
    } catch (error) {
      setProfileErrors((previous) => ({ ...previous, [profileId]: errorText(error) }));
      setChildrenCache((previous) => ({ ...previous, [parentKey]: [] }));
    } finally {
      loadingRef.current.delete(parentKey);
      setLoadingKeys(new Set(loadingRef.current));
    }
  }, []);

  const toggleNode = useCallback((key: string) => {
    setExpandedNodes((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const toggleProfileExpand = useCallback(async (profile: DbProfile) => {
    if (expandedProfilesRef.current.has(profile.id)) {
      updateExpandedProfiles((previous) => {
        const next = new Set(previous);
        next.delete(profile.id);
        return next;
      });
      return;
    }
    const ok = connectedRef.current.has(profile.id) || await ensureConnected(profile.id);
    if (!ok) return;
    updateExpandedProfiles((previous) => new Set(previous).add(profile.id));
  }, [ensureConnected, updateExpandedProfiles]);

  const openTable = useCallback(async (profileId: string, node: TreeNode) => {
    const ok = connectedRef.current.has(profileId) || await ensureConnected(profileId);
    if (!ok) return;
    try {
      await rpc.request('workbench.open', {
        request: {
          profileId,
          tab: 'data',
          database: node.database,
          schema: node.schema,
          table: node.table,
          objectType: node.objectType,
        },
      });
    } catch (error) {
      showToast('error', errorText(error));
    }
  }, [ensureConnected, showToast]);

  const openRedis = useCallback(async (profileId: string) => {
    const ok = connectedRef.current.has(profileId) || await ensureConnected(profileId);
    if (!ok) return;
    try {
      await rpc.request('workbench.open', { request: { profileId, tab: 'redis' } });
    } catch (error) {
      showToast('error', errorText(error));
    }
  }, [ensureConnected, showToast]);

  const openWorkbench = useCallback(async (profile: DbProfile) => {
    const ok = connectedRef.current.has(profile.id) || await ensureConnected(profile.id);
    if (!ok) return;
    try {
      await rpc.request('workbench.open', { request: { profileId: profile.id } });
    } catch (error) {
      showToast('error', errorText(error));
    }
  }, [ensureConnected, showToast]);

  const handleDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await rpc.request('profiles.delete', { id: deleteTarget.id });
      clearProfileCache(deleteTarget.id);
      updateConnected(new Set(Array.from(connectedRef.current).filter((id) => id !== deleteTarget.id)));
      setExpandedProfiles((previous) => {
        const next = new Set(previous);
        next.delete(deleteTarget.id);
        expandedProfilesRef.current = next;
        return next;
      });
      setDeleteTarget(null);
    } catch (error) {
      showToast('error', errorText(error));
    } finally {
      setDeleting(false);
    }
  };

  const resetAll = () => {
    setChildrenCache({});
    setExpandedNodes(new Set());
    setExpandedProfiles(new Set());
    expandedProfilesRef.current = new Set();
    loadingRef.current.clear();
    setLoadingKeys(new Set());
    void refresh();
  };

  const treeContext: TreeContextValue = useMemo(
    () => ({ childrenCache, expandedNodes, loadingKeys, loadChildren, toggleNode, openTable, openRedis }),
    [childrenCache, expandedNodes, loadingKeys, loadChildren, toggleNode, openTable, openRedis]
  );

  const filteredProfiles = useMemo(() => {
    const needle = filter.trim().toLowerCase();
    if (!needle) return profiles;
    return profiles.filter((profile) =>
      [profile.name, profile.engine, profile.host, profile.database, profile.filePath]
        .filter(Boolean)
        .some((value) => String(value).toLowerCase().includes(needle))
    );
  }, [profiles, filter]);

  return (
    <div className="sidebar-root">
      <div className="sidebar-toolbar">
        <span className="sidebar-heading">Connections</span>
        <div className="sidebar-toolbar-actions">
          <button className="db-icon-btn" title="Add connection" onClick={() => setDialog({})}>
            <IconPlus size={15} />
          </button>
          <button className="db-icon-btn" title="Refresh" onClick={resetAll}>
            <IconRefresh size={14} />
          </button>
        </div>
      </div>

      <div className="sidebar-search">
        <IconSearch size={12} />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter connections"
          aria-label="Filter connections"
        />
        {filter ? (
          <button className="db-icon-btn" onClick={() => setFilter('')} title="Clear filter" style={{ width: 18, height: 18 }}>
            <IconX size={11} />
          </button>
        ) : null}
      </div>

      {toast ? (
        <div className={`sidebar-toast ${toast.kind}`}>
          {toast.kind === 'error' ? <IconWarning size={13} /> : null}
          <span>{toast.text}</span>
          <button className="db-icon-btn" onClick={() => setToast(null)} title="Dismiss" style={{ width: 18, height: 18 }}>
            <IconX size={11} />
          </button>
        </div>
      ) : null}

      <div className="sidebar-list">
        {filteredProfiles.length === 0 ? (
          <div className="db-empty">
            <IconDatabase size={28} />
            <div>{profiles.length === 0 ? 'No database connections yet' : 'No connections match the filter'}</div>
            {profiles.length === 0 ? (
              <button className="db-btn" onClick={() => setDialog({})}>
                <IconPlus size={12} /> Add Connection
              </button>
            ) : null}
          </div>
        ) : (
          <TreeContext.Provider value={treeContext}>
            {filteredProfiles.map((profile) => {
              const isConnected = connected.has(profile.id);
              const isConnecting = connecting.has(profile.id);
              const isExpanded = expandedProfiles.has(profile.id);
              const error = profileErrors[profile.id];
              return (
                <div className={`profile-card${isConnected ? ' connected' : ''}`} key={profile.id}>
                  <div className="profile-row">
                    <button
                      className="tree-caret profile-caret"
                      onClick={() => void toggleProfileExpand(profile)}
                      title={isExpanded ? 'Collapse' : 'Expand'}
                    >
                      {isExpanded ? <IconChevronDown size={13} /> : <IconChevronRight size={13} />}
                    </button>
                    <button className="profile-main" onClick={() => void openWorkbench(profile)} title="Open workbench">
                      <EngineTag engine={profile.engine} />
                      <span className="profile-text">
                        <span className="profile-name">
                          {profile.name}
                          {profile.readOnly ? <IconLock size={11} className="profile-lock" /> : null}
                        </span>
                        <span className="profile-sub">{profileSubtitle(profile)}</span>
                      </span>
                    </button>
                    <div className="profile-actions">
                      {isConnecting ? (
                        <span className="db-spinner" title="Connecting…" style={{ margin: '0 5px' }} />
                      ) : (
                        <button
                          className={`db-icon-btn${isConnected ? ' connected-plug' : ''}`}
                          title={isConnected ? 'Disconnect' : 'Connect'}
                          onClick={() => (isConnected ? void disconnectProfile(profile.id) : void ensureConnected(profile.id))}
                        >
                          <IconPlug size={13} />
                        </button>
                      )}
                      <button className="db-icon-btn" title="Edit connection" onClick={() => setDialog({ profile })}>
                        <IconPencil size={13} />
                      </button>
                      <button className="db-icon-btn" title="Delete connection" onClick={() => setDeleteTarget(profile)}>
                        <IconTrash size={13} />
                      </button>
                    </div>
                  </div>
                  {error ? (
                    <div className="profile-error" title={error}>
                      <IconWarning size={12} />
                      <span>{error}</span>
                    </div>
                  ) : null}
                  {isExpanded && isConnected ? (
                    <div className="profile-tree">
                      <TreeLevel
                        profileId={profile.id}
                        parent={{ kind: 'root' }}
                        parentKey={`root:${profile.id}`}
                        depth={0}
                      />
                    </div>
                  ) : null}
                  {isExpanded && !isConnected && !isConnecting ? (
                    <div className="tree-status" style={{ paddingLeft: 16 }}>Not connected</div>
                  ) : null}
                </div>
              );
            })}
          </TreeContext.Provider>
        )}
      </div>

      {dialog ? (
        <ProfileDialog
          profile={dialog.profile}
          onClose={() => setDialog(null)}
          onSaved={() => {
            setDialog(null);
            void refresh();
          }}
        />
      ) : null}

      {deleteTarget ? (
        <Modal
          title="Delete connection"
          onClose={() => setDeleteTarget(null)}
          width={420}
          footer={
            <>
              <button className="db-btn secondary" onClick={() => setDeleteTarget(null)} disabled={deleting}>
                Cancel
              </button>
              <button className="db-btn" style={{ background: '#c7483b' }} onClick={() => void handleDelete()} disabled={deleting}>
                {deleting ? <span className="db-spinner" /> : null}
                Delete
              </button>
            </>
          }
        >
          <p style={{ margin: 0 }}>
            Delete the connection profile <strong>{deleteTarget.name}</strong> and its stored password? This does not touch the database itself.
          </p>
        </Modal>
      ) : null}
    </div>
  );
}
