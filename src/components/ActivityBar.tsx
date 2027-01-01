'use client';
import { invoke, listen } from '../lib/tauri';

import { useEffect, useRef, useState, type DragEvent } from 'react';

import { activeActivity, secondaryActivity, type ActivityId } from '../lib/activity-store';
import { settingsStore } from '../lib/settings-store';
import {
  refreshExtensionUpdateCount,
  subscribeExtensionUpdates,
} from '../lib/extension-update-monitor';
import { workbenchLayoutStore } from '../stores/workbench-layout';
import {
  activityBarOrderStore,
  reorderActivityIds,
  sortOrderedActivities,
  type ActivityDropPosition,
} from '../lib/activity-bar-order';
import { registryCommands } from '../lib/contracts/commands';
import { executeCommand } from '../lib/command-dispatcher';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { editorStore } from '../stores/editor';
import { gitStatusStore, refreshGitStatus } from '../stores/git';
import { IconSettings } from '@tabler/icons-react';
import { resolveAppIcon } from '../lib/app-icons';
import {
  EXTENSION_CONTRIBUTIONS_CHANGED_EVENT,
  loadExtensionViewLayout,
} from '../lib/extension-contributions';
import './ActivityBar.css';

export interface ActivityBarProps {
  sidebarVisible: boolean;
  onSidebarVisibleChange?: (visible: boolean) => void;
  orientation?: 'vertical' | 'horizontal';
  position?: 'left' | 'right' | 'top' | 'bottom';
}

const EDITOR_CONTAINER_COMMANDS: Record<string, string> = {
  'mrc-board': 'mrc-board.openBoard',
};

interface ActivityBarItem {
  id: string;
  owner: string;
  title: string;
  icon?: string;
  icon_path?: string;
  priority: number;
  badge_count?: number;
  badge_text?: string;
  visible: boolean;
}

export default function ActivityBar({
  sidebarVisible,
  onSidebarVisibleChange,
  orientation = 'vertical',
  position = 'left',
}: ActivityBarProps) {
  const [activities, setActivities] = useState<ActivityBarItem[]>([]);
  const [extensionActivities, setExtensionActivities] = useState<ActivityBarItem[]>([]);
  const extensionContainerIdsRef = useRef<Record<string, string>>({});
  const extensionUpdateCountRef = useRef(0);
  const activityOrder = useStoreValue(activityBarOrderStore);
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<{
    id: string;
    position: ActivityDropPosition;
  } | null>(null);
  const currentActivity: ActivityId = useStoreValue(activeActivity);
  const compact = useStoreSelector(settingsStore, (s) => s.workbench.activityBarCompact);
  const viewLocations = useStoreSelector(workbenchLayoutStore, (s) => s.viewLocations);
  const [contextMenu, setContextMenu] = useState<{ x: number; y: number } | null>(null);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const gitChangeCount = useStoreSelector(
    gitStatusStore,
    (s) => s.status?.changes.length ?? null
  );
  const gitBadgeCountRef = useRef<number | null | undefined>(undefined);
  const appliedExtensionUpdateCountRef = useRef<number | null>(null);

  function withGitBadge(
    items: ActivityBarItem[],
    count: number | null | undefined
  ): ActivityBarItem[] {
    const badgeCount = count && count > 0 ? count : undefined;
    return items.map((item) =>
      item.id === 'scm'
        ? { ...item, badge_count: badgeCount, badge_text: undefined }
        : item
    );
  }

  function withExtensionUpdateBadge(items: ActivityBarItem[], count: number): ActivityBarItem[] {
    const badgeCount = count > 0 ? count : undefined;
    return items.map((item) =>
      item.id === 'extensions'
        ? { ...item, badge_count: badgeCount, badge_text: undefined }
        : item
    );
  }

  async function loadActivityBarItems() {
    try {
      const items = await registryCommands.getActivityBarItems<ActivityBarItem>();
      setActivities(withExtensionUpdateBadge(withGitBadge(items, gitBadgeCountRef.current), extensionUpdateCountRef.current));
      console.log('[ActivityBar] Loaded items:', items.length);
    } catch (error) {
      console.error('[ActivityBar] Failed to load items:', error);
    }
  }

  useEffect(() => {
    let cancelled = false;
    const loadExtensionItems = async () => {
      try {
        const layout = await loadExtensionViewLayout();
        if (cancelled) return;
        extensionContainerIdsRef.current = Object.fromEntries(
          layout.containers.map((container) => [container.key, container.containerId])
        );
        setExtensionActivities(
          layout.containers.map((container) => ({
            id: container.key,
            owner: container.extensionId,
            title: container.title,
            icon_path: container.iconPath,
            priority: container.priority,
            visible: true,
          }))
        );
      } catch (error) {
        console.error('[ActivityBar] Failed to load extension containers:', error);
      }
    };
    void loadExtensionItems();
    const handleChanged = () => void loadExtensionItems();
    window.addEventListener(EXTENSION_CONTRIBUTIONS_CHANGED_EVENT, handleChanged);
    return () => {
      cancelled = true;
      window.removeEventListener(EXTENSION_CONTRIBUTIONS_CHANGED_EVENT, handleChanged);
    };
  }, []);

  const allActivities = sortOrderedActivities(
    [...activities, ...extensionActivities].filter((item) => item.visible !== false),
    activityOrder
  );

  useEffect(() => {
    if (gitBadgeCountRef.current === gitChangeCount) return;
    gitBadgeCountRef.current = gitChangeCount;
    setActivities((items) =>
      withExtensionUpdateBadge(withGitBadge(items, gitChangeCount), extensionUpdateCountRef.current)
    );
    invoke('update_activity_bar_badge', {
      key: 'scm',
      badgeCount: gitChangeCount && gitChangeCount > 0 ? gitChangeCount : null,
      badgeText: null,
    }).catch(() => {});
  }, [gitChangeCount]);

  useEffect(() => {
    let disposed = false;
    const applyUpdateCount = (count: number) => {
      if (disposed) return;
      extensionUpdateCountRef.current = count;
      if (appliedExtensionUpdateCountRef.current === count) return;
      appliedExtensionUpdateCountRef.current = count;
      setActivities((items) => withExtensionUpdateBadge(items, count));
      invoke('update_activity_bar_badge', {
        key: 'extensions',
        badgeCount: count > 0 ? count : null,
        badgeText: null,
      }).catch(() => {});
    };
    const unsubscribe = subscribeExtensionUpdates(applyUpdateCount);
    void refreshExtensionUpdateCount(true).then((count) => {
      applyUpdateCount(count);
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    let unlistenFileChanged: (() => void) | null = null;
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;

    const scheduleSync = () => {
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        debounceTimer = null;
        void refreshGitStatus(rootPath);
      }, 250);
    };

    void refreshGitStatus(rootPath);
    if (rootPath) {
      invoke('watch_workspace_directory', { path: rootPath }).catch(() => {});
    }
    window.addEventListener(WindowEventName.refreshWorkspace, scheduleSync);
    listen('file-changed', scheduleSync)
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          unlistenFileChanged = unlisten;
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      window.removeEventListener(WindowEventName.refreshWorkspace, scheduleSync);
      if (unlistenFileChanged) unlistenFileChanged();
      if (debounceTimer) clearTimeout(debounceTimer);
    };
  }, [rootPath]);

  useEffect(() => {
    if (!rootPath) return;
    let cancelled = false;
    let inFlight = false;
    const runAutoFetch = async () => {
      if (cancelled || inFlight) return;
      if (!settingsStore.getState().git.autoFetch) return;
      inFlight = true;
      try {
        await invoke<string>('git_fetch', { repoPath: rootPath });
        if (!cancelled) await refreshGitStatus(rootPath);
      } catch {
        // Background fetch errors are surfaced by explicit Git actions.
      } finally {
        inFlight = false;
      }
    };
    const timer = setInterval(() => void runAutoFetch(), 180_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
  }, [rootPath]);

  useEffect(() => {
    let disposed = false;
    let unlistenActivityBarChanged: (() => void) | null = null;

    (async () => {
      // Load initial activity bar items
      await loadActivityBarItems();
      if (disposed) return;

      // Listen for activity bar changes
      const unlisten = await listen<ActivityBarItem[]>(
        'activity-bar-items-changed',
        (event) => {
          setActivities(
            withExtensionUpdateBadge(
              withGitBadge(event.payload, gitBadgeCountRef.current),
              extensionUpdateCountRef.current
            )
          );
          console.log('[ActivityBar] Items updated:', event.payload.length);
        }
      );
      if (disposed) {
        unlisten();
      } else {
        unlistenActivityBarChanged = unlisten;
      }
    })();

    return () => {
      disposed = true;
      if (unlistenActivityBarChanged) {
        unlistenActivityBarChanged();
      }
    };
  }, []);

  function handleClick(id: string) {
    // Extensions opens as modal/overlay
    if (id === 'extensions') {
      dispatchWindowEvent(WindowEventName.openExtensions);
      return;
    }

    const containerId = extensionContainerIdsRef.current[id];
    const editorCommand = containerId ? EDITOR_CONTAINER_COMMANDS[containerId] : undefined;
    if (editorCommand) {
      const existingTab = editorStore
        .getState()
        .tabs.find((tab) => tab.kind === 'webview' && tab.label === containerId);
      if (existingTab) {
        editorStore.switchTab(existingTab.id);
      }
      void executeCommand(editorCommand);
      return;
    }

    if (viewLocations[id] === 'secondary') {
      secondaryActivity.set(id);
      workbenchLayoutStore.setSecondarySidebarVisible(true);
      return;
    }

    if (currentActivity === id) {
      onSidebarVisibleChange?.(!sidebarVisible);
    } else {
      activeActivity.set(id as ActivityId);
      onSidebarVisibleChange?.(true);
    }
  }

  function handleActivityDragStart(event: DragEvent<HTMLButtonElement>, id: string) {
    event.dataTransfer.effectAllowed = 'move';
    event.dataTransfer.setData('text/plain', id);
    setDraggedId(id);
  }

  function handleActivityDragOver(event: DragEvent<HTMLButtonElement>, id: string) {
    if (!draggedId) return;
    if (draggedId === id) {
      setDropTarget(null);
      return;
    }
    event.preventDefault();
    event.dataTransfer.dropEffect = 'move';
    const rect = event.currentTarget.getBoundingClientRect();
    const position: ActivityDropPosition =
      event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
    setDropTarget((previous) =>
      previous?.id === id && previous.position === position
        ? previous
        : { id, position }
    );
  }

  function handleActivityDrop(event: DragEvent<HTMLButtonElement>, id: string) {
    event.preventDefault();
    const sourceId = draggedId;
    if (!sourceId || sourceId === id) {
      handleActivityDragEnd();
      return;
    }
    const rect = event.currentTarget.getBoundingClientRect();
    const position: ActivityDropPosition =
      dropTarget?.id === id
        ? dropTarget.position
        : event.clientY < rect.top + rect.height / 2
          ? 'before'
          : 'after';
    const currentIds = allActivities.map((activity) => activity.id);
    activityBarOrderStore.setOrder(
      reorderActivityIds(currentIds, sourceId, id, position)
    );
    handleActivityDragEnd();
  }

  function handleActivityDragEnd() {
    setDraggedId(null);
    setDropTarget(null);
  }

  function handleSettingsClick() {
    dispatchWindowEvent(WindowEventName.openSettings);
  }

  useEffect(() => {
    if (!contextMenu) return;
    const close = () => setContextMenu(null);
    window.addEventListener('mousedown', close);
    window.addEventListener('blur', close);
    return () => {
      window.removeEventListener('mousedown', close);
      window.removeEventListener('blur', close);
    };
  }, [contextMenu]);

  function updateWorkbenchSetting(
    key: 'sideBarLocation' | 'activityBarLocation' | 'activityBarCompact',
    value: 'left' | 'right' | 'default' | 'top' | 'bottom' | 'hidden' | boolean
  ) {
    settingsStore.update((current) => ({
      ...current,
      workbench: { ...current.workbench, [key]: value },
    }));
  }

  const positionClass =
    position === 'right'
      ? ' right'
      : position === 'top'
        ? ' top'
        : position === 'bottom'
          ? ' bottom'
          : '';
  return (
    <div
      className={`activity-bar ${orientation}${positionClass}${compact ? ' compact' : ''}`}
      role="navigation"
      aria-label="Activity bar"
      onContextMenu={(event) => {
        event.preventDefault();
        event.stopPropagation();
        setContextMenu({ x: event.clientX, y: event.clientY });
      }}
    >
      {allActivities.map((activity) => {
        const ActivityIcon = resolveAppIcon(activity.icon);
        const dropClass =
          dropTarget?.id === activity.id ? ` drop-${dropTarget.position}` : '';
        return (
        <button
          key={activity.id}
          className={`activity-item${currentActivity === activity.id ? ' active' : ''}${
            draggedId === activity.id ? ' dragging' : ''
          }${dropClass}`}
          onClick={() => handleClick(activity.id)}
          title={activity.title}
          aria-label={activity.title}
          aria-pressed={currentActivity === activity.id}
          draggable
          onDragStart={(event) => handleActivityDragStart(event, activity.id)}
          onDragOver={(event) => handleActivityDragOver(event, activity.id)}
          onDrop={(event) => handleActivityDrop(event, activity.id)}
          onDragEnd={handleActivityDragEnd}
        >
          <span className="icon">
            {activity.icon_path ? (
              <span
                className="extension-activity-icon"
                style={{
                  WebkitMaskImage: `url("${activity.icon_path}")`,
                  maskImage: `url("${activity.icon_path}")`,
                }}
              />
            ) : (
              <ActivityIcon size={21} stroke={1.7} />
            )}
          </span>
          {(activity.badge_count || activity.badge_text) && (
            <span className="badge">
              {activity.badge_text || activity.badge_count}
            </span>
          )}
        </button>
        );
      })}

      <div className="spacer"></div>

      <button
        className="activity-item"
        title="Settings"
        onClick={handleSettingsClick}
        aria-label="Settings"
      >
        <span className="icon">
          <IconSettings size={20} stroke={1.7} />
        </span>
      </button>

      {contextMenu && (
        <div
          className="activity-bar-context-menu"
          style={{ position: 'fixed', left: contextMenu.x, top: contextMenu.y, zIndex: 9000 }}
          onMouseDown={(event) => event.stopPropagation()}
        >
          <button
            className="activity-bar-context-item"
            onClick={() => {
              updateWorkbenchSetting(
                'sideBarLocation',
                position === 'right' || position === 'left'
                  ? position === 'right'
                    ? 'left'
                    : 'right'
                  : settingsStore.getState().workbench.sideBarLocation === 'left'
                    ? 'right'
                    : 'left'
              );
              setContextMenu(null);
            }}
          >
            Move Primary Side Bar{' '}
            {settingsStore.getState().workbench.sideBarLocation === 'left' ? 'Right' : 'Left'}
          </button>
          <div className="activity-bar-context-label">Activity Bar Position</div>
          {(['default', 'top', 'bottom', 'hidden'] as const).map((value) => (
            <button
              key={value}
              className="activity-bar-context-item"
              onClick={() => {
                updateWorkbenchSetting('activityBarLocation', value);
                setContextMenu(null);
              }}
            >
              {value === 'default' ? 'Default' : value[0].toUpperCase() + value.slice(1)}
            </button>
          ))}
          {position !== 'top' && position !== 'bottom' && (
            <>
              <div className="activity-bar-context-label">Activity Bar Size</div>
              <button
                className="activity-bar-context-item"
                onClick={() => {
                  updateWorkbenchSetting('activityBarCompact', false);
                  setContextMenu(null);
                }}
              >
                Default
              </button>
              <button
                className="activity-bar-context-item"
                onClick={() => {
                  updateWorkbenchSetting('activityBarCompact', true);
                  setContextMenu(null);
                }}
              >
                Compact
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );
}
