'use client';

import { Fragment, lazy, Suspense, useEffect, useRef, useState } from 'react';
import { IconGripVertical, IconX } from '@tabler/icons-react';
import {
  LAYOUT_DRAG_EVENT,
  layoutStore,
  maximizedPaneStore,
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

const AgentView = lazy(() => import('./AgentView'));

export default function LayoutGrid() {
  const layout = useStoreValue(layoutStore);
  const maximizedPaneId = useStoreValue(maximizedPaneStore);
  const activeGroupId = useStoreSelector(editorStore, (state) => state.activeGroupId);
  const gridRef = useRef<HTMLDivElement | null>(null);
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

  return (
    <div className={`layout-grid${maximizedPaneId ? ' has-maximized-pane' : ''}`} ref={gridRef}>
      {layout.columns.map((column, columnIndex) => (
        <Fragment key={column.id}>
        <div
          className={`layout-column${
            maximizedPaneId
              ? column.panes.some((pane) => pane.id === maximizedPaneId)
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

          {layout.columns.length > 1 && !maximizedPaneId && (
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
                {canResizeVertical && !maximizedPaneId && (
                  <ResizeHandle
                    direction="vertical"
                    onResize={(delta) => layoutStore.resizePaneHeight(column.id, pane.id, delta)}
                  />
                )}
                <div
                  className={`layout-pane pane-${pane.type}${active ? ' active' : ''}${
                    hoverPaneId === pane.id ? ' drop-target' : ''
                  }${
                    maximizedPaneId
                      ? pane.id === maximizedPaneId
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
                        <span className="pane-title">{pane.type === 'agent' ? 'Agent' : 'Panel'}</span>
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
                        {pane.type === 'agent' ? (
                          <Suspense fallback={<div className="pane-loader">Loading...</div>}>
                            <AgentView />
                          </Suspense>
                        ) : (
                          <PanelArea paneId={pane.id} />
                        )}
                      </div>
                    </>
                  )}
                </div>
              </Fragment>
            );
          })}
        </div>
        {columnIndex < layout.columns.length - 1 && !maximizedPaneId && (
          <ResizeHandle
            direction="horizontal"
            onResize={(delta) => handleResize(columnIndex, delta)}
          />
        )}
        </Fragment>
      ))}
    </div>
  );
}
