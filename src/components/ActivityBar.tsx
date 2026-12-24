'use client';
import { invoke, listen } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';

import { activeActivity, type ActivityId } from '../lib/activity-store';
import { registryCommands } from '../lib/contracts/commands';
import { WindowEventName, dispatchWindowEvent } from '../lib/contracts/events';
import { useStoreSelector, useStoreValue } from '../lib/hooks';
import { workspaceStore } from '../stores/workspace';
import { gitStatusStore, refreshGitStatus } from '../stores/git';
import { IconSettings } from '@tabler/icons-react';
import { resolveAppIcon } from '../lib/app-icons';
import './ActivityBar.css';

export interface ActivityBarProps {
  sidebarVisible: boolean;
  onSidebarVisibleChange?: (visible: boolean) => void;
}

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
}: ActivityBarProps) {
  const [activities, setActivities] = useState<ActivityBarItem[]>([]);
  const currentActivity: ActivityId = useStoreValue(activeActivity);
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const gitChangeCount = useStoreSelector(
    gitStatusStore,
    (s) => s.status?.changes.length ?? null
  );
  const gitBadgeCountRef = useRef<number | null | undefined>(undefined);

  function withGitBadge(items: ActivityBarItem[], count: number | null): ActivityBarItem[] {
    const badgeCount = count && count > 0 ? count : undefined;
    return items.map((item) =>
      item.id === 'scm'
        ? { ...item, badge_count: badgeCount, badge_text: undefined }
        : item
    );
  }

  async function loadActivityBarItems() {
    try {
      const items = await registryCommands.getActivityBarItems<ActivityBarItem>();
      const badgeCount = gitBadgeCountRef.current;
      setActivities(badgeCount === undefined ? items : withGitBadge(items, badgeCount));
      console.log('[ActivityBar] Loaded items:', items.length);
    } catch (error) {
      console.error('[ActivityBar] Failed to load items:', error);
    }
  }

  useEffect(() => {
    if (gitBadgeCountRef.current === gitChangeCount) return;
    gitBadgeCountRef.current = gitChangeCount;
    setActivities((items) => withGitBadge(items, gitChangeCount));
    invoke('update_activity_bar_badge', {
      key: 'scm',
      badgeCount: gitChangeCount && gitChangeCount > 0 ? gitChangeCount : null,
      badgeText: null,
    }).catch(() => {});
  }, [gitChangeCount]);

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
          setActivities(event.payload);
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

    if (currentActivity === id) {
      onSidebarVisibleChange?.(!sidebarVisible);
    } else {
      activeActivity.set(id as ActivityId);
      onSidebarVisibleChange?.(true);
    }
  }

  function handleSettingsClick() {
    dispatchWindowEvent(WindowEventName.openSettings);
  }

  return (
    <div className="activity-bar" role="navigation" aria-label="Activity bar">
      {activities.map((activity) => {
        const ActivityIcon = resolveAppIcon(activity.icon);
        return (
        <button
          key={activity.id}
          className={`activity-item${currentActivity === activity.id ? ' active' : ''}`}
          onClick={() => handleClick(activity.id)}
          title={activity.title}
          aria-label={activity.title}
          aria-pressed={currentActivity === activity.id}
        >
          <span className="icon">
            <ActivityIcon size={21} stroke={1.7} />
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
    </div>
  );
}
