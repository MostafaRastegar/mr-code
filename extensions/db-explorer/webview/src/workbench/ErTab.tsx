import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Background,
  Controls,
  Handle,
  MarkerType,
  MiniMap,
  Position,
  ReactFlow,
  type Edge,
  type Node,
  type NodeProps,
} from '@xyflow/react';
import '@xyflow/react/dist/style.css';
import type { DbProfile, ErColumn, ErGraph } from '../../../shared/types';
import { rpc } from '../rpc';
import { IconGraph, IconKey, IconRefresh, IconWarning } from '../components/Icons';

interface ErTabProps {
  profile: DbProfile;
}

interface TableNodeData {
  name: string;
  columns: ErColumn[];
  [key: string]: unknown;
}

type TableFlowNode = Node<TableNodeData, 'table'>;

function TableNode({ data }: NodeProps<TableFlowNode>) {
  return (
    <div className="er-node">
      <Handle type="target" position={Position.Left} id="in" className="er-handle" />
      <div className="er-node-header">{data.name}</div>
      <div className="er-node-columns">
        {data.columns.map((column) => (
          <div className="er-node-column" key={column.name}>
            <span className="er-column-name db-mono">
              {column.isPrimaryKey ? <IconKey size={10} className="er-pk" /> : null}
              {column.name}
            </span>
            <span className="er-column-type" title={column.dataType}>{column.dataType}</span>
          </div>
        ))}
      </div>
      <Handle type="source" position={Position.Right} id="out" className="er-handle" />
    </div>
  );
}

const NODE_TYPES = { table: TableNode };

function layoutGraph(graph: ErGraph): { nodes: TableFlowNode[]; edges: Edge[] } {
  const names = graph.tables.map((table) => table.name);
  const layers = new Map<string, number>();
  for (const name of names) layers.set(name, 0);
  const relations = graph.relations.filter((relation) => layers.has(relation.fromTable) && layers.has(relation.toTable));
  for (let iteration = 0; iteration < names.length + 1; iteration += 1) {
    let changed = false;
    for (const relation of relations) {
      if (relation.fromTable === relation.toTable) continue;
      const fromLayer = layers.get(relation.fromTable) ?? 0;
      const targetLayer = layers.get(relation.toTable) ?? 0;
      if (targetLayer < fromLayer + 1) {
        layers.set(relation.toTable, Math.min(fromLayer + 1, names.length));
        changed = true;
      }
    }
    if (!changed) break;
  }
  const grouped = new Map<number, string[]>();
  for (const name of names) {
    const layer = layers.get(name) ?? 0;
    if (!grouped.has(layer)) grouped.set(layer, []);
    grouped.get(layer)!.push(name);
  }
  const nodes: TableFlowNode[] = [];
  for (const [layer, tableNames] of Array.from(grouped.entries()).sort((a, b) => a[0] - b[0])) {
    let y = 0;
    for (const name of tableNames) {
      const table = graph.tables.find((entry) => entry.name === name)!;
      const height = 40 + table.columns.length * 21;
      nodes.push({
        id: name,
        type: 'table',
        position: { x: layer * 320, y },
        data: { name, columns: table.columns },
      });
      y += height + 36;
    }
  }
  const edges: Edge[] = relations.map((relation, index) => ({
    id: `rel-${index}-${relation.fromTable}-${relation.fromColumn}-${relation.toTable}`,
    source: relation.fromTable,
    sourceHandle: 'out',
    target: relation.toTable,
    targetHandle: 'in',
    label: `${relation.fromColumn} → ${relation.toColumn}`,
    labelStyle: { fill: 'var(--db-fg)', fontSize: 10 },
    labelBgStyle: { fill: 'var(--db-panel-bg)' },
    style: { stroke: 'var(--db-accent)', strokeWidth: 1.4 },
    markerEnd: { type: MarkerType.ArrowClosed, color: 'var(--db-accent)' },
  }));
  return { nodes, edges };
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

export function ErTab({ profile }: ErTabProps) {
  const needsSchema = profile.engine === 'postgres';
  const needsDatabase = profile.engine === 'clickhouse';
  const [schema, setSchema] = useState(profile.engine === 'postgres' ? 'public' : profile.database || (profile.engine === 'clickhouse' ? 'default' : ''));
  const [graph, setGraph] = useState<ErGraph | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const result = await rpc.request<ErGraph>('meta.er', {
        profileId: profile.id,
        database: needsDatabase ? schema || profile.database || 'default' : undefined,
        schema: needsSchema ? schema || 'public' : undefined,
      });
      setGraph(result);
    } catch (failure) {
      setError(errorText(failure));
    } finally {
      setLoading(false);
    }
  }, [profile.id, profile.database, profile.engine, schema, needsDatabase, needsSchema]);

  useEffect(() => {
    void load();
  }, [load]);

  const flow = useMemo(() => (graph ? layoutGraph(graph) : { nodes: [], edges: [] }), [graph]);

  return (
    <div className="er-tab">
      <div className="tab-toolbar">
        <div className="tab-toolbar-left">
          <span className="table-title"><IconGraph size={13} /> Entity relationship diagram</span>
          {(needsSchema || needsDatabase) ? (
            <>
              <label className="toolbar-select-label">{needsSchema ? 'Schema' : 'Database'}</label>
              <input
                className="db-input er-filter-input"
                value={schema}
                onChange={(event) => setSchema(event.target.value)}
                onKeyDown={(event) => { if (event.key === 'Enter') void load(); }}
              />
            </>
          ) : null}
          <button className="db-btn secondary small" onClick={() => void load()} disabled={loading}>
            {loading ? <span className="db-spinner" /> : <IconRefresh size={11} />}
            Refresh
          </button>
          {graph ? (
            <span className="table-meta">
              {graph.tables.length} table{graph.tables.length === 1 ? '' : 's'} · {graph.relations.length} relation{graph.relations.length === 1 ? '' : 's'}
            </span>
          ) : null}
        </div>
      </div>
      {graph?.note ? <div className="db-notice" style={{ margin: '4px 8px' }}>{graph.note}</div> : null}
      {error ? <div className="db-error-banner" style={{ margin: '4px 8px' }}><IconWarning size={14} /><span>{error}</span></div> : null}
      <div className="er-canvas">
        {loading && !graph ? (
          <div className="db-empty"><span className="db-spinner" /> Loading schema…</div>
        ) : graph && graph.tables.length === 0 ? (
          <div className="db-empty">
            <IconGraph size={28} />
            <div>No tables found</div>
            {(needsSchema || needsDatabase) ? <div className="table-hint">Check the {needsSchema ? 'schema' : 'database'} name and refresh.</div> : null}
          </div>
        ) : graph ? (
          <ReactFlow
            nodes={flow.nodes}
            edges={flow.edges}
            nodeTypes={NODE_TYPES}
            fitView
            fitViewOptions={{ padding: 0.2 }}
            minZoom={0.15}
            maxZoom={2}
            nodesConnectable={false}
            elementsSelectable
            proOptions={{ hideAttribution: true }}
          >
            <Background gap={18} color="var(--db-border)" />
            <MiniMap pannable zoomable style={{ background: 'var(--db-panel-bg)' }} />
            <Controls />
          </ReactFlow>
        ) : null}
      </div>
    </div>
  );
}
