'use client';

import { Suspense, lazy, useMemo, useState } from 'react';
import { IconX } from '@tabler/icons-react';
import { secondaryActivity } from '../lib/activity-store';
import { useMonacoInstance, useStoreSelector, useStoreValue } from '../lib/hooks';
import { viewDescriptor, WORKBENCH_VIEWS } from '../lib/view-locations';
import { workbenchLayoutStore } from '../stores/workbench-layout';
import './SecondarySidebar.css';

const SearchView = lazy(() => import('./SearchView'));
const GitView = lazy(() => import('./GitView'));
const DebugView = lazy(() => import('./DebugView'));
const ProblemsPanel = lazy(() => import('./ProblemsPanel'));
const OutputPanel = lazy(() => import('./OutputPanel'));
const DebugConsole = lazy(() => import('./DebugConsole'));
const GitHistoryPanel = lazy(() => import('./GitHistoryPanel'));

export const VIEW_DRAG_MIME = 'application/x-mrcode-view';

export default function SecondarySidebar() {
  const viewLocations = useStoreSelector(workbenchLayoutStore, (s) => s.viewLocations);
  const activeView = useStoreValue(secondaryActivity);
  const monacoInstance = useMonacoInstance();
  const [dropActive, setDropActive] = useState(false);

  const secondaryViews = useMemo(
    () => WORKBENCH_VIEWS.filter((view) => viewLocations[view.id] === 'secondary'),
    [viewLocations]
  );

  const selectedView =
    activeView && secondaryViews.some((view) => view.id === activeView)
      ? activeView
      : secondaryViews[0]?.id ?? null;

  function moveToPrimary(viewId: string) {
    workbenchLayoutStore.setViewLocation(viewId, 'primary');
    if (secondaryActivity.getState() === viewId) {
      secondaryActivity.set(null);
    }
  }

  function handleDrop(event: React.DragEvent) {
    event.preventDefault();
    setDropActive(false);
    const viewId = event.dataTransfer.getData(VIEW_DRAG_MIME);
    if (!viewId || !viewDescriptor(viewId)) return;
    workbenchLayoutStore.setViewLocation(viewId, 'secondary');
    secondaryActivity.set(viewId);
  }

  return (
    <div
      className={`secondary-sidebar${dropActive ? ' drop-target' : ''}`}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes(VIEW_DRAG_MIME)) return;
        event.preventDefault();
        setDropActive(true);
      }}
      onDragLeave={() => setDropActive(false)}
      onDrop={handleDrop}
    >
      <div className="secondary-sidebar-tabs" role="tablist">
        {secondaryViews.map((view) => (
          <button
            key={view.id}
            className={`secondary-sidebar-tab${selectedView === view.id ? ' active' : ''}`}
            role="tab"
            aria-selected={selectedView === view.id}
            draggable
            onDragStart={(event) => {
              event.dataTransfer.setData(VIEW_DRAG_MIME, view.id);
              event.dataTransfer.effectAllowed = 'move';
            }}
            onClick={() => secondaryActivity.set(view.id)}
          >
            <span className="secondary-sidebar-tab-title">{view.title}</span>
            <span
              className="secondary-sidebar-tab-close"
              role="button"
              title="Move to Primary Side Bar"
              aria-label={`Move ${view.title} to Primary Side Bar`}
              onClick={(event) => {
                event.stopPropagation();
                moveToPrimary(view.id);
              }}
            >
              <IconX size={11} />
            </span>
          </button>
        ))}
      </div>
      <div className="secondary-sidebar-body">
        {!selectedView ? (
          <div className="secondary-sidebar-empty">
            <p>No views in the Secondary Side Bar.</p>
            <p className="secondary-sidebar-hint">
              Right-click a panel tab or drag a view here to move it.
            </p>
          </div>
        ) : (
          <Suspense fallback={null}>
            {selectedView === 'search' && <SearchView />}
            {selectedView === 'scm' && <GitView />}
            {selectedView === 'debug' && <DebugView />}
            {selectedView === 'panel:problems' && (
              <ProblemsPanel visible editor={monacoInstance} />
            )}
            {selectedView === 'panel:output' && <OutputPanel visible />}
            {selectedView === 'panel:debug' && <DebugConsole visible />}
            {selectedView === 'panel:git-history' && <GitHistoryPanel />}
          </Suspense>
        )}
      </div>
    </div>
  );
}
