'use client';

import {
  IconAlertTriangle,
  IconDots,
  IconHistory,
  IconMaximize,
  IconMinimize,
  IconPlus,
  IconRefresh,
  IconSettings,
  IconX,
} from '@tabler/icons-react';
import type { AgentTabId } from './projections';

interface AgentHeaderProps {
  activeTab: AgentTabId;
  onSelectTab: (tab: AgentTabId) => void;
  changeCount: number;
  sessionMenuOpen: boolean;
  setSessionMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  modelMenuOpen: boolean;
  setModelMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  variantMenuOpen: boolean;
  setVariantMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  agentMenuOpen: boolean;
  setAgentMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  moreMenuOpen: boolean;
  setMoreMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  moreMenuRef: React.RefObject<HTMLDivElement | null>;
  fullscreen: boolean;
  yoloEnabled: boolean;
  setFullscreen: React.Dispatch<React.SetStateAction<boolean>>;
  isReady: boolean;
  statusState: string;
  starting: boolean;
  onNewSession: () => void;
  onStopAgent: () => void;
  onEnsureAgent: () => void;
  onRefreshSessions: () => void;
  loadingSessions: boolean;
  onReloadWindow: () => void;
  openOpenCodeCenter: (tab: string) => void;
}

export function AgentHeader({
  activeTab,
  onSelectTab,
  changeCount,
  sessionMenuOpen,
  setSessionMenuOpen,
  modelMenuOpen,
  setModelMenuOpen,
  variantMenuOpen,
  setVariantMenuOpen,
  agentMenuOpen,
  setAgentMenuOpen,
  moreMenuOpen,
  setMoreMenuOpen,
  moreMenuRef,
  fullscreen,
  yoloEnabled,
  setFullscreen,
  isReady,
  statusState,
  starting,
  onNewSession,
  onStopAgent,
  onEnsureAgent,
  onRefreshSessions,
  loadingSessions,
  onReloadWindow,
  openOpenCodeCenter,
}: AgentHeaderProps) {
  const tabs = [
    { id: 'chat' as AgentTabId, label: 'Chat' },
    { id: 'btw' as AgentTabId, label: 'Ask' },
    {
      id: 'changes' as AgentTabId,
      label: 'Changes',
      count: changeCount,
      tone: changeCount > 0 ? 'warn' as const : undefined,
    },
    { id: 'context' as AgentTabId, label: 'Context' },
    { id: 'help' as AgentTabId, label: 'Help' },
  ];

  return (
    <nav className="forge-tabs" aria-label="Agent workspace tabs">
      <div className="forge-tabs-list">
        {tabs.map((tab) => (
          <button
            key={tab.id}
            type="button"
            className={`forge-tab${activeTab === tab.id ? ' active' : ''}`}
            onClick={() => onSelectTab(tab.id)}
          >
            <span>{tab.label}</span>
            {'count' in tab && (tab.count ?? 0) > 0 && (
              <span
                className={`forge-tab-count${tab.tone === 'warn' ? ' warn' : ''}`}
              >
                {tab.count}
              </span>
            )}
          </button>
        ))}
      </div>
      <div className="forge-header-actions">
        {yoloEnabled && (
          <button
            type="button"
            className="forge-yolo-badge"
            title="YOLO Mode is enabled. Click to manage Auto Approve settings."
            onClick={() => openOpenCodeCenter('permissions')}
          >
            <IconAlertTriangle size={13} />
            <span>YOLO</span>
          </button>
        )}
        <button
          className="agent-icon-btn"
          title="New task"
          aria-label="New task"
          onClick={onNewSession}
        >
          <IconPlus size={16} />
        </button>
        <button
          className="agent-icon-btn"
          title="Sessions"
          aria-label="Sessions"
          onClick={() => {
            setSessionMenuOpen((o) => !o);
            setMoreMenuOpen(false);
            setAgentMenuOpen(false);
            setModelMenuOpen(false);
            setVariantMenuOpen(false);
          }}
        >
          <IconHistory size={16} />
        </button>
        <div ref={moreMenuRef} className="forge-header-menu">
          <button
            className="agent-icon-btn"
            title="More options"
            aria-label="More options"
            aria-expanded={moreMenuOpen}
            onClick={() => {
              setMoreMenuOpen((o) => !o);
              setSessionMenuOpen(false);
              setAgentMenuOpen(false);
              setModelMenuOpen(false);
              setVariantMenuOpen(false);
            }}
          >
            <IconDots size={16} />
          </button>
          {moreMenuOpen && (
            <div className="agent-popover forge-header-popover">
            <button
              className="agent-menu-item forge-menu-row"
              onClick={() => {
                setMoreMenuOpen(false);
                onRefreshSessions();
              }}
              disabled={loadingSessions}
            >
              <IconRefresh size={14} />
              <span>Refresh sessions</span>
            </button>
            <button
              className="agent-menu-item forge-menu-row"
              onClick={() => {
                setMoreMenuOpen(false);
                onReloadWindow();
              }}
            >
              <IconRefresh size={14} />
              <span>Reload window</span>
            </button>
            <button
              className="agent-menu-item forge-menu-row"
              onClick={() => {
                setFullscreen((value) => !value);
                setMoreMenuOpen(false);
              }}
            >
              {fullscreen ? <IconMinimize size={14} /> : <IconMaximize size={14} />}
              <span>{fullscreen ? 'Exit fullscreen' : 'Fullscreen'}</span>
            </button>
            <button
              className="agent-menu-item forge-menu-row"
              onClick={() => {
                setMoreMenuOpen(false);
                openOpenCodeCenter('permissions');
              }}
            >
              <IconSettings size={14} />
              <span>Auto Approve settings</span>
            </button>
            <button
              className="agent-menu-item forge-menu-row"
              onClick={() => {
                setMoreMenuOpen(false);
                openOpenCodeCenter('overview');
              }}
            >
              <IconSettings size={14} />
              <span>OpenCode Center</span>
            </button>
            {isReady ? (
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onStopAgent();
                }}
              >
                <IconX size={14} />
                <span>Stop server</span>
              </button>
            ) : (
              <button
                className="agent-menu-item forge-menu-row"
                onClick={() => {
                  setMoreMenuOpen(false);
                  onEnsureAgent();
                }}
                disabled={starting}
              >
                <IconRefresh size={14} />
                <span>Retry server</span>
              </button>
            )}
            </div>
          )}
        </div>
      </div>
    </nav>
  );
}
