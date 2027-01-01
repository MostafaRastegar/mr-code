import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import type { DbProfile, MetaChildrenRequest, TreeNode } from '../../../shared/types';
import { rpc } from '../rpc';
import {
  IconChevronDown,
  IconChevronRight,
  IconCode,
  IconDatabase,
  IconFolder,
  IconRefresh,
  IconSearch,
  IconTable,
  IconView,
  IconWarning,
  IconX,
} from '../components/Icons';

type ParentRef = {
  kind: 'root' | 'database' | 'schema';
  database?: string;
  schema?: string;
};

export interface BrowserTableTarget {
  database?: string;
  schema?: string;
  table: string;
  objectType?: 'table' | 'view';
}

interface ActiveTableTarget {
  database?: string;
  schema?: string;
  table: string;
}

interface BrowserContextValue {
  childrenCache: Record<string, TreeNode[]>;
  expandedNodes: Set<string>;
  loadingKeys: Set<string>;
  activeTable: ActiveTableTarget | null;
  filter: string;
  loadChildren: (parent: ParentRef, parentKey: string) => Promise<void>;
  toggleNode: (nodeKey: string) => void;
  openTable: (node: TreeNode) => void;
  openQuery: (node: TreeNode) => void;
}

const BrowserContext = createContext<BrowserContextValue>({
  childrenCache: {},
  expandedNodes: new Set(),
  loadingKeys: new Set(),
  activeTable: null,
  filter: '',
  loadChildren: async () => undefined,
  toggleNode: () => undefined,
  openTable: () => undefined,
  openQuery: () => undefined,
});

interface DatabaseBrowserProps {
  profile: DbProfile;
  activeTable: ActiveTableTarget | null;
  onOpenTable: (target: BrowserTableTarget) => void;
  onOpenQuery: (target: BrowserTableTarget) => void;
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function nodeKey(profileId: string, node: TreeNode): string {
  return `node:${profileId}:${node.id}`;
}

function isTableNode(node: TreeNode): boolean {
  return node.kind === 'table' || node.kind === 'view';
}

function isExpandableNode(node: TreeNode): boolean {
  return node.kind === 'database' || node.kind === 'schema';
}

function tableMatchesActive(node: TreeNode, activeTable: ActiveTableTarget | null): boolean {
  if (!activeTable || !isTableNode(node)) return false;
  if ((node.table || node.label) !== activeTable.table) return false;
  if ((node.database || '') !== (activeTable.database || '')) return false;
  if ((node.schema || '') !== (activeTable.schema || '')) return false;
  return true;
}

function matchesFilter(
  profileId: string,
  node: TreeNode,
  needle: string,
  childrenCache: Record<string, TreeNode[]>
): boolean {
  if (!needle) return true;
  if (node.label.toLowerCase().includes(needle)) return true;
  if (!isExpandableNode(node)) return false;
  const children = childrenCache[nodeKey(profileId, node)];
  return Boolean(children?.some((child) => matchesFilter(profileId, child, needle, childrenCache)));
}

function NodeIcon({ node }: { node: TreeNode }) {
  if (node.kind === 'database') return <IconDatabase size={13} />;
  if (node.kind === 'schema') return <IconFolder size={13} />;
  if (node.kind === 'view') return <IconView size={13} />;
  return <IconTable size={13} />;
}

function BrowserLevel({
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
  const ctx = useContext(BrowserContext);
  const children = ctx.childrenCache[parentKey];
  const loading = ctx.loadingKeys.has(parentKey);

  useEffect(() => {
    if (children === undefined && !loading) {
      void ctx.loadChildren(parent, parentKey);
    }
  }, [parentKey, children, loading, profileId]);

  if (children === undefined) {
    return (
      <div className="db-browser-status" style={{ paddingLeft: 10 + depth * 12 }}>
        {loading ? (
          <>
            <span className="db-spinner" /> Loading…
          </>
        ) : (
          'No items'
        )}
      </div>
    );
  }

  const needle = ctx.filter.trim().toLowerCase();
  const visible = needle
    ? children.filter((node) => matchesFilter(profileId, node, needle, ctx.childrenCache))
    : children;

  if (visible.length === 0) {
    return (
      <div className="db-browser-status" style={{ paddingLeft: 10 + depth * 12 }}>
        {needle ? 'No matches' : 'Empty'}
      </div>
    );
  }

  return (
    <>
      {visible.map((node) => {
        const key = nodeKey(profileId, node);
        const expanded = ctx.expandedNodes.has(key);
        const expandable = isExpandableNode(node);
        const tableNode = isTableNode(node);
        const active = tableMatchesActive(node, ctx.activeTable);
        const handleRowClick = () => {
          if (expandable) ctx.toggleNode(key);
          else if (tableNode) ctx.openTable(node);
        };
        return (
          <div key={node.id}>
            <div
              className={`db-browser-row${active ? ' active' : ''}`}
              style={{ paddingLeft: 6 + depth * 12 }}
              onClick={handleRowClick}
              title={tableNode ? node.label : node.label}
            >
              {expandable ? (
                <button
                  className="db-browser-caret"
                  onClick={(event) => {
                    event.stopPropagation();
                    ctx.toggleNode(key);
                  }}
                  title={expanded ? 'Collapse' : 'Expand'}
                >
                  {expanded ? <IconChevronDown size={12} /> : <IconChevronRight size={12} />}
                </button>
              ) : (
                <span className="db-browser-caret-spacer" />
              )}
              <span className={`db-browser-icon kind-${node.kind}`}>
                <NodeIcon node={node} />
              </span>
              <span className="db-browser-label">{node.label}</span>
              {tableNode ? (
                <span className="db-browser-actions">
                  <button
                    className="db-icon-btn db-browser-action"
                    title="Open SELECT query"
                    onClick={(event) => {
                      event.stopPropagation();
                      ctx.openQuery(node);
                    }}
                  >
                    <IconCode size={12} />
                  </button>
                </span>
              ) : null}
            </div>
            {expandable && expanded ? (
              <BrowserLevel
                profileId={profileId}
                parent={{
                  kind: node.kind === 'schema' ? 'schema' : 'database',
                  database: node.database,
                  schema: node.schema,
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

export function DatabaseBrowser({
  profile,
  activeTable,
  onOpenTable,
  onOpenQuery,
}: DatabaseBrowserProps) {
  const [childrenCache, setChildrenCache] = useState<Record<string, TreeNode[]>>({});
  const [expandedNodes, setExpandedNodes] = useState<Set<string>>(new Set());
  const [loadingKeys, setLoadingKeys] = useState<Set<string>>(new Set());
  const loadingRef = useRef<Set<string>>(new Set());
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('');
  const [reloadTick, setReloadTick] = useState(0);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const fetchNodes = useCallback(
    async (parent: ParentRef): Promise<TreeNode[]> => {
      const request: MetaChildrenRequest = {
        profileId: profile.id,
        parentKind: parent.kind,
        database: parent.database,
        schema: parent.schema,
      };
      return rpc.request<TreeNode[]>('meta.children', { ...request });
    },
    [profile.id]
  );

  const markLoading = useCallback((key: string, value: boolean) => {
    if (value) loadingRef.current.add(key);
    else loadingRef.current.delete(key);
    if (mountedRef.current) setLoadingKeys(new Set(loadingRef.current));
  }, []);

  const loadChildren = useCallback(
    async (parent: ParentRef, parentKey: string) => {
      if (loadingRef.current.has(parentKey)) return;
      markLoading(parentKey, true);
      try {
        const nodes = await fetchNodes(parent);
        if (!mountedRef.current) return;
        setChildrenCache((previous) => ({ ...previous, [parentKey]: nodes }));
        setError('');
      } catch (failure) {
        if (!mountedRef.current) return;
        setChildrenCache((previous) => ({ ...previous, [parentKey]: [] }));
        setError(errorText(failure));
      } finally {
        markLoading(parentKey, false);
      }
    },
    [fetchNodes, markLoading]
  );

  useEffect(() => {
    let cancelled = false;
    const rootKey = `root:${profile.id}`;
    loadingRef.current = new Set();
    setLoadingKeys(new Set());
    setChildrenCache({});
    setExpandedNodes(new Set());
    setError('');

    const put = (key: string, nodes: TreeNode[]) => {
      if (!cancelled) setChildrenCache((previous) => ({ ...previous, [key]: nodes }));
    };
    const expand = (key: string) => {
      if (!cancelled) setExpandedNodes((previous) => new Set(previous).add(key));
    };

    const run = async () => {
      markLoading(rootKey, true);
      let rootNodes: TreeNode[];
      try {
        rootNodes = await fetchNodes({ kind: 'root' });
      } catch (failure) {
        if (!cancelled) {
          setError(errorText(failure));
          put(rootKey, []);
        }
        markLoading(rootKey, false);
        return;
      }
      put(rootKey, rootNodes);
      markLoading(rootKey, false);
      if (cancelled || profile.engine === 'sqlite') return;

      const databaseNode =
        rootNodes.find((node) => node.kind === 'database' && node.database === profile.database) ||
        rootNodes.find((node) => node.kind === 'database');
      if (!databaseNode) return;
      const databaseKey = nodeKey(profile.id, databaseNode);
      markLoading(databaseKey, true);
      expand(databaseKey);
      let databaseChildren: TreeNode[];
      try {
        databaseChildren = await fetchNodes({
          kind: 'database',
          database: databaseNode.database,
        });
      } catch {
        put(databaseKey, []);
        markLoading(databaseKey, false);
        return;
      }
      put(databaseKey, databaseChildren);
      markLoading(databaseKey, false);
      if (cancelled || profile.engine !== 'postgres') return;

      const schemaNode =
        databaseChildren.find(
          (node) => node.kind === 'schema' && (node.schema === 'public' || node.label === 'public')
        ) || databaseChildren.find((node) => node.kind === 'schema');
      if (!schemaNode) return;
      const schemaKey = nodeKey(profile.id, schemaNode);
      markLoading(schemaKey, true);
      expand(schemaKey);
      try {
        const tables = await fetchNodes({
          kind: 'schema',
          database: databaseNode.database,
          schema: schemaNode.schema,
        });
        put(schemaKey, tables);
      } catch {
        put(schemaKey, []);
      }
      markLoading(schemaKey, false);
    };

    void run();
    return () => {
      cancelled = true;
    };
  }, [profile.id, profile.engine, profile.database, fetchNodes, reloadTick, markLoading]);

  const toggleNode = useCallback((key: string) => {
    setExpandedNodes((previous) => {
      const next = new Set(previous);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }, []);

  const openTable = useCallback(
    (node: TreeNode) => {
      onOpenTable({
        database: node.database,
        schema: node.schema,
        table: node.table || node.label,
        objectType: node.objectType,
      });
    },
    [onOpenTable]
  );

  const openQuery = useCallback(
    (node: TreeNode) => {
      onOpenQuery({
        database: node.database,
        schema: node.schema,
        table: node.table || node.label,
        objectType: node.objectType,
      });
    },
    [onOpenQuery]
  );

  const contextValue = useMemo<BrowserContextValue>(
    () => ({
      childrenCache,
      expandedNodes,
      loadingKeys,
      activeTable,
      filter,
      loadChildren,
      toggleNode,
      openTable,
      openQuery,
    }),
    [
      childrenCache,
      expandedNodes,
      loadingKeys,
      activeTable,
      filter,
      loadChildren,
      toggleNode,
      openTable,
      openQuery,
    ]
  );

  return (
    <div className="db-browser">
      <div className="db-browser-header">
        <span className="db-browser-title">
          <IconDatabase size={13} /> Databases
        </span>
        <button
          className="db-icon-btn"
          title="Refresh databases and tables"
          onClick={() => setReloadTick((tick) => tick + 1)}
        >
          <IconRefresh size={13} />
        </button>
      </div>
      <div className="db-browser-search">
        <IconSearch size={12} />
        <input
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          placeholder="Filter loaded databases and tables"
          aria-label="Filter databases and tables"
        />
        {filter ? (
          <button
            className="db-icon-btn"
            onClick={() => setFilter('')}
            title="Clear filter"
            style={{ width: 18, height: 18 }}
          >
            <IconX size={11} />
          </button>
        ) : null}
      </div>
      {error ? (
        <div className="db-error-banner db-browser-error" title={error}>
          <IconWarning size={13} />
          <span>{error}</span>
        </div>
      ) : null}
      <div className="db-browser-tree" onClick={(event) => event.stopPropagation()}>
        <BrowserContext.Provider value={contextValue}>
          <BrowserLevel
            profileId={profile.id}
            parent={{ kind: 'root' }}
            parentKey={`root:${profile.id}`}
            depth={0}
          />
        </BrowserContext.Provider>
      </div>
      <div className="db-browser-hint">Click a table to preview rows · code icon opens a SELECT query</div>
    </div>
  );
}
