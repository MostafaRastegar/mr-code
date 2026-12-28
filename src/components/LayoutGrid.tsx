'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import { IconGripVertical, IconX } from '@tabler/icons-react';
import {
  LAYOUT_DRAG_EVENT,
  flushLayoutSave,
  layoutStore,
  maximizedPaneStore,
  maximizedEditorGroupStore,
  notifyLayoutDragEnd,
  type DropPosition,
  type LayoutColumn,
  type LayoutDragInfo,
  type LayoutPane,
} from '../stores/layout';
import { editorStore } from '../stores/editor';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import EditorArea from './EditorArea';
import PanelArea from './PanelArea';
import ResizeHandle from './ResizeHandle';
import './LayoutGrid.css';

const MIN_PANE_HEIGHT = 100;
const MAX_PANE_HEIGHT = 800;
const DEFAULT_PANE_HEIGHT = 220;
const MIN_COLUMN_WEIGHT = 0.2;

interface ColumnResizeDrag {
  columnId: string;
  neighborId: string;
  currentWeight: number;
  neighborWeight: number;
  totalWeight: number;
  totalPx: number;
  startCurrentPx: number;
  lastCurrentPx: number;
  deltaPx: number;
  currentEl: HTMLDivElement;
  neighborEl: HTMLDivElement;
}

interface PaneResizeDrag {
  columnId: string;
  paneId: string;
  upperId: string;
  lowerFixed: boolean;
  upperFixed: boolean;
  lowerHeight: number;
  upperHeight: number;
  delta: number;
}

export default function LayoutGrid() {
  const layout = useStoreValue(layoutStore);
  const maximizedPaneId = useStoreValue(maximizedPaneStore);
  const maximizedEditorGroup = useStoreValue(maximizedEditorGroupStore);
  const effectiveMaximized = maximizedEditorGroup ?? maximizedPaneId;
  const activeGroupId = useStoreSelector(editorStore, (state) => state.activeGroupId);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const columnRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const paneRefs = useRef<Map<string, HTMLDivElement>>(new Map());
  const columnDragRef = useRef<ColumnResizeDrag | null>(null);
  const paneDragRef = useRef<PaneResizeDrag | null>(null);
  const [drag, setDrag] = useState<LayoutDragInfo | null>(null);
  const [hoverEdge, setHoverEdge] = useState<string | null>(null);
  const [hoverPaneId, setHoverPaneId] = useState<string | null>(null);

  useEffect(() => {
    const handler = (event: Event) => {
      const detail = (event as CustomEvent<LayoutDragInfo | null>).detail;
      setDrag(detail ?? null);
      if (!detail) {
        setHoverEdge(null);
        setHoverPaneId(null);
      }
    };
    window.addEventListener(LAYOUT_DRAG_EVENT, handler);
    return () => window.removeEventListener(LAYOUT_DRAG_EVENT, handler);
  }, []);

  const startPaneDrag = (event: React.DragEvent, paneId: string) => {
    event.dataTransfer.setData('application/x-mrcode-pane', paneId);
    event.dataTransfer.effectAllowed = 'move';
    window.dispatchEvent(
      new CustomEvent(LAYOUT_DRAG_EVENT, { detail: { kind: 'pane', id: paneId } })
    );
  };

  const handleEdgeDrop = (event: React.DragEvent, column: LayoutColumn, position: DropPosition) => {
    event.preventDefault();
    event.stopPropagation();
    if (drag) {
      if (drag.kind === 'pane') {
        layoutStore.movePane(drag.id, column.id, position);
      } else {
        layoutStore.dropTab(drag.id, column.id, position);
      }
    }
    notifyLayoutDragEnd();
  };

  const handlePaneDrop = (
    event: React.DragEvent,
    pane: LayoutPane,
    column: LayoutColumn
  ) => {
    event.preventDefault();
    event.stopPropagation();
    if (drag) {
      if (drag.kind === 'pane') {
        if (drag.id !== pane.id) layoutStore.movePane(drag.id, column.id, 'center');
      } else if (pane.type === 'editor') {
        editorStore.moveTab(drag.id, pane.id);
      } else {
        layoutStore.dropTab(drag.id, column.id, 'center');
      }
    }
    notifyLayoutDragEnd();
  };

  const handleResize = (index: number, delta: number) => {
    const column = layout.columns[index];
    if (!column) return;
    const width = gridRef.current?.clientWidth ?? 1200;
    const totalWeight = layout.columns.reduce((sum, item) => sum + item.width, 0);
    const deltaFlex = (delta / Math.max(width, 1)) * totalWeight;
    layoutStore.resizeColumns(column.id, deltaFlex);
  };

  const handleColumnResizeStart = (index: number) => {
    const current = layout.columns[index];
    const neighbor = layout.columns[index + 1];
    if (!current || !neighbor) return;
    const currentEl = columnRefs.current.get(current.id);
    const neighborEl = columnRefs.current.get(neighbor.id);
    if (!currentEl || !neighborEl) return;
    const currentPx = currentEl.getBoundingClientRect().width;
    const neighborPx = neighborEl.getBoundingClientRect().width;
    const totalPx = currentPx + neighborPx;
    if (totalPx <= 0) return;
    columnDragRef.current = {
      columnId: current.id,
      neighborId: neighbor.id,
      currentWeight: current.width,
      neighborWeight: neighbor.width,
      totalWeight: current.width + neighbor.width,
      totalPx,
      startCurrentPx: currentPx,
      lastCurrentPx: currentPx,
      deltaPx: 0,
      currentEl,
      neighborEl,
    };
  };

  const handleColumnResize = (index: number, delta: number) => {
    const drag = columnDragRef.current;
    if (!drag) {
      handleResize(index, delta);
      return;
    }
    drag.deltaPx += delta;
    const minPx = drag.totalPx * (MIN_COLUMN_WEIGHT / Math.max(drag.totalWeight, 0.0001));
    const nextCurrentPx = Math.max(
      minPx,
      Math.min(drag.totalPx - minPx, drag.startCurrentPx + drag.deltaPx)
    );
    drag.lastCurrentPx = nextCurrentPx;
    drag.currentEl.style.flexGrow = '0';
    drag.currentEl.style.flexBasis = `${nextCurrentPx}px`;
    drag.neighborEl.style.flexGrow = '0';
    drag.neighborEl.style.flexBasis = `${drag.totalPx - nextCurrentPx}px`;
  };

  const handleColumnResizeEnd = () => {
    const drag = columnDragRef.current;
    columnDragRef.current = null;
    if (!drag) return;
    const totalWeight = drag.totalWeight;
    const nextWeightRaw = (drag.lastCurrentPx / drag.totalPx) * totalWeight;
    const nextWeight = Math.min(
      totalWeight - MIN_COLUMN_WEIGHT,
      Math.max(MIN_COLUMN_WEIGHT, nextWeightRaw)
    );
    const otherWeight = totalWeight - nextWeight;
    if (Math.abs(nextWeight - drag.currentWeight) > 0.0001) {
      layoutStore.resizeColumns(drag.columnId, nextWeight - drag.currentWeight);
    }
    drag.currentEl.style.flexBasis = '0';
    drag.currentEl.style.flexGrow = String(nextWeight);
    drag.neighborEl.style.flexBasis = '0';
    drag.neighborEl.style.flexGrow = String(otherWeight);
    flushLayoutSave();
  };

  const handlePaneResizeStart = (column: LayoutColumn, lowerPaneId: string) => {
    const index = column.panes.findIndex((pane) => pane.id === lowerPaneId);
    if (index <= 0) return;
    const lower = column.panes[index];
    const upper = column.panes[index - 1];
    const lowerFixed = lower.type !== 'editor';
    const upperFixed = upper.type !== 'editor';
    if (!lowerFixed && !upperFixed) return;
    paneDragRef.current = {
      columnId: column.id,
      paneId: lower.id,
      upperId: upper.id,
      lowerFixed,
      upperFixed,
      lowerHeight: lower.height ?? DEFAULT_PANE_HEIGHT,
      upperHeight: upper.height ?? DEFAULT_PANE_HEIGHT,
      delta: 0,
    };
  };

  const handlePaneResize = (columnId: string, lowerPaneId: string, delta: number) => {
    const drag = paneDragRef.current;
    if (!drag) {
      layoutStore.resizePaneHeight(columnId, lowerPaneId, delta);
      return;
    }
    drag.delta += delta;
    let nextUpper = drag.upperHeight;
    let nextLower = drag.lowerHeight;
    if (drag.lowerFixed && drag.upperFixed) {
      const total = drag.upperHeight + drag.lowerHeight;
      nextUpper = Math.min(total - MIN_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, drag.upperHeight + drag.delta));
      nextLower = total - nextUpper;
      if (nextLower < MIN_PANE_HEIGHT || nextLower > MAX_PANE_HEIGHT) return;
    } else if (drag.lowerFixed) {
      nextLower = Math.min(MAX_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, drag.lowerHeight - drag.delta));
    } else {
      nextUpper = Math.min(MAX_PANE_HEIGHT, Math.max(MIN_PANE_HEIGHT, drag.upperHeight + drag.delta));
    }
    if (drag.lowerFixed) {
      const el = paneRefs.current.get(drag.paneId);
      if (el) el.style.flexBasis = `${nextLower}px`;
    }
    if (drag.upperFixed) {
      const el = paneRefs.current.get(drag.upperId);
      if (el) el.style.flexBasis = `${nextUpper}px`;
    }
  };

  const handlePaneResizeEnd = () => {
    const drag = paneDragRef.current;
    paneDragRef.current = null;
    if (!drag) return;
    if (drag.delta !== 0) {
      layoutStore.resizePaneHeight(drag.columnId, drag.paneId, drag.delta);
    } else {
      if (drag.lowerFixed) {
        const el = paneRefs.current.get(drag.paneId);
        if (el) el.style.flexBasis = `${drag.lowerHeight}px`;
      }
      if (drag.upperFixed) {
        const el = paneRefs.current.get(drag.upperId);
        if (el) el.style.flexBasis = `${drag.upperHeight}px`;
      }
    }
    flushLayoutSave();
  };

  return (
    <div className={`layout-grid${effectiveMaximized ? ' has-maximized-pane' : ''}`} ref={gridRef}>
      {layout.columns.map((column, columnIndex) => (
        <Fragment key={column.id}>
        <div
          ref={(node) => {
            if (node) columnRefs.current.set(column.id, node);
            else columnRefs.current.delete(column.id);
          }}
          className={`layout-column${
            effectiveMaximized
              ? column.panes.some((pane) => pane.id === effectiveMaximized)
                ? ' maximized-target'
                : ' maximized-hidden'
              : ''
          }`}
          style={{ flexGrow: column.width, flexBasis: 0, minWidth: 0 }}
          onDragOver={(event) => {
            if (drag) event.preventDefault();
          }}
        >
          {drag && (
            <>
              <div
                className={`column-drop-edge left${hoverEdge === `${column.id}-left` ? ' active' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setHoverEdge(`${column.id}-left`);
                }}
                onDragLeave={() => setHoverEdge(null)}
                onDrop={(event) => handleEdgeDrop(event, column, 'left')}
              >
                <span>Split Left</span>
              </div>
              <div
                className={`column-drop-edge right${hoverEdge === `${column.id}-right` ? ' active' : ''}`}
                onDragOver={(event) => {
                  event.preventDefault();
                  event.stopPropagation();
                  setHoverEdge(`${column.id}-right`);
                }}
                onDragLeave={() => setHoverEdge(null)}
                onDrop={(event) => handleEdgeDrop(event, column, 'right')}
              >
                <span>Split Right</span>
              </div>
            </>
          )}

          {layout.columns.length > 1 && !effectiveMaximized && (
            <div className="column-header">
              <button
                className="column-close-btn"
                title="Close column"
                onClick={() => layoutStore.closeColumn(column.id)}
              >
                <IconX size={11} />
              </button>
            </div>
          )}

          {column.panes.map((pane, paneIndex) => {
            const active = pane.type === 'editor' && pane.id === activeGroupId;
            const editorPaneCount = layout.columns.reduce(
              (count, item) =>
                count + item.panes.filter((entry) => entry.type === 'editor').length,
              0
            );
            const previousPane = paneIndex > 0 ? column.panes[paneIndex - 1] : null;
            const canResizeVertical = Boolean(
              previousPane && (pane.type !== 'editor' || previousPane.type !== 'editor')
            );
            const fixedHeight = pane.type === 'editor' ? null : pane.height ?? 220;
            const paneStyle = fixedHeight
              ? { flex: `0 0 ${fixedHeight}px`, minHeight: 100 }
              : { flex: '1 1 0', minHeight: 0 };
            return (
              <Fragment key={pane.id}>
                {canResizeVertical && !effectiveMaximized && (
                  <ResizeHandle
                    direction="vertical"
                    onResizeStart={() => handlePaneResizeStart(column, pane.id)}
                    onResize={(delta) => handlePaneResize(column.id, pane.id, delta)}
                    onResizeEnd={handlePaneResizeEnd}
                  />
                )}
                <div
                  ref={(node) => {
                    if (node) paneRefs.current.set(pane.id, node);
                    else paneRefs.current.delete(pane.id);
                  }}
                  className={`layout-pane pane-${pane.type}${active ? ' active' : ''}${
                    hoverPaneId === pane.id ? ' drop-target' : ''
                  }${
                    effectiveMaximized
                      ? pane.id === effectiveMaximized
                        ? ' maximized-pane'
                        : ' maximized-hidden'
                      : ''
                  }`}
                  style={paneStyle}
                  onDragOver={(event) => {
                    if (!drag) return;
                    event.preventDefault();
                    event.stopPropagation();
                    setHoverPaneId(pane.id);
                  }}
                  onDragLeave={() => setHoverPaneId(null)}
                  onDrop={(event) => handlePaneDrop(event, pane, column)}
                >
                  {pane.type === 'editor' ? (
                    <EditorArea
                      groupId={pane.id}
                      onClosePane={editorPaneCount > 1 ? () => layoutStore.closePane(pane.id) : undefined}
                    />
                  ) : (
                    <>
                      <div
                        className="layout-pane-header"
                        draggable
                        onDragStart={(event) => startPaneDrag(event, pane.id)}
                        onDragEnd={() => notifyLayoutDragEnd()}
                      >
                        <span className="pane-drag-handle">
                          <IconGripVertical size={13} />
                        </span>
                        <span className="pane-title">Panel</span>
                        <button
                          className="pane-close-btn"
                          title="Close pane"
                          onClick={() => layoutStore.closePane(pane.id)}
                        >
                          <IconX size={12} />
                        </button>
                      </div>
                      <div
                        className="layout-pane-body"
                        data-command-focus={pane.type === 'panel' ? 'panel' : undefined}
                      >
                        <PanelArea />
                      </div>
                    </>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
        {columnIndex < layout.columns.length - 1 && !effectiveMaximized && (
          <ResizeHandle
            direction="horizontal"
            onResizeStart={() => handleColumnResizeStart(columnIndex)}
            onResize={(delta) => handleColumnResize(columnIndex, delta)}
            onResizeEnd={handleColumnResizeEnd}
          />
        )}
        </Fragment>
      ))}
    </div>
  );
}
