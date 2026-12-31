'use client';

import { IconAt, IconFile, IconHistory, IconTool } from '@tabler/icons-react';
import type { OpenCodeSkill } from '../../lib/agent/api';
import { formatCost, type AgentTabId } from './projections';

interface AgentContextPanelProps {
  usedTokens: number;
  sessionCost: number | null;
  contextLimit: number | null;
  contextPercent: number | null;
  contextBreakdown: string;
  contextHealth: { label: string; tone: string };
  formatTokenCount: (value: number) => string;
  openFilesSize: number;
  attachFromDialog: () => void;
  activeSession: { title?: string; id?: string } | undefined;
  activeSessionId: string | null;
  conversationMessageCount: number;
  sessionPermissions: Array<{ id: string }>;
  activeForms: Array<{ id: string }>;
  contextFileNames: string[];
  contextSkillNames: string[];
  skills: OpenCodeSkill[];
  gitChangePaths: string[];
  autoContext: { openTabs: boolean; gitChanges: boolean };
  setAutoContext: React.Dispatch<React.SetStateAction<{ openTabs: boolean; gitChanges: boolean }>>;
  onSelectTab: (tab: AgentTabId) => void;
}

export function AgentContextPanel({
  usedTokens,
  sessionCost,
  contextLimit,
  contextPercent,
  contextBreakdown,
  contextHealth,
  formatTokenCount,
  openFilesSize,
  attachFromDialog,
  activeSession,
  activeSessionId,
  conversationMessageCount,
  sessionPermissions,
  activeForms,
  contextFileNames,
  contextSkillNames,
  skills,
  gitChangePaths,
  autoContext,
  setAutoContext,
  onSelectTab,
}: AgentContextPanelProps) {
  const pendingRequestCount = sessionPermissions.length + activeForms.length;
  return (
    <div className="forge-tab-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">Context inspector</h2>
          <p className="forge-panel-sub">Review what the agent can use for this task.</p>
        </div>
      </div>
      <div className="forge-context-card">
        <div className="forge-context-top">
          <span>Context window</span>
          <span>
            {contextPercent === null ? 'Limit unavailable' : `${contextPercent.toFixed(1)}% used`}
            {sessionCost !== null && (
              <span className="forge-context-cost"> · {formatCost(sessionCost)}</span>
            )}
          </span>
        </div>
        <div className="forge-context-big">
          <span>
            {formatTokenCount(usedTokens)}{' '}
            <small>
              /{' '}
              {contextLimit
                ? `${formatTokenCount(contextLimit)} tokens`
                : 'limit unavailable'}
              {sessionCost !== null && (
                <span className="forge-context-cost"> · {formatCost(sessionCost)}</span>
              )}
            </small>
          </span>
          <em className={contextHealth.tone} title={contextBreakdown}>
            {contextHealth.label}
          </em>
        </div>
        <div className="forge-progress" title={contextBreakdown}>
          <div
            className="forge-progress-bar"
            style={{ width: `${contextPercent ?? 0}%` }}
          />
        </div>
      </div>
      <div className="forge-context-section">
        <div className="forge-context-section-head">
          <span>Included sources</span>
          <button
            className="agent-link-btn"
            onClick={() => {
              onSelectTab('chat');
              void attachFromDialog();
            }}
          >
            + Add source
          </button>
        </div>
        <div className="forge-source-list">
          <div className="forge-source-item">
            <IconFile size={15} />
            <div className="forge-source-main">
              <span>Active session</span>
              <small>{activeSession?.title || activeSessionId || 'No session'}</small>
            </div>
            <span className="forge-source-meta">{conversationMessageCount} msgs</span>
          </div>
          <div className="forge-source-item">
            <IconFile size={15} />
            <div className="forge-source-main">
              <span>Open editor tabs</span>
              <small>
                {openFilesSize > 0 ? `${openFilesSize} file(s) open` : 'No open files'}
              </small>
            </div>
            <span className="forge-source-meta">{openFilesSize}</span>
          </div>
          <div className="forge-source-item">
            <IconAt size={15} />
            <div className="forge-source-main">
              <span>Attached files</span>
              <small>
                {contextFileNames.length > 0
                  ? contextFileNames.join(', ')
                  : 'No files attached'}
              </small>
            </div>
            <span className="forge-source-meta">{contextFileNames.length}</span>
          </div>
          <div className="forge-source-item">
            <IconTool size={15} />
            <div className="forge-source-main">
              <span>Skills</span>
              <small>
                {contextSkillNames.length > 0
                  ? contextSkillNames.join(', ')
                  : skills.length > 0
                    ? `${skills.length} available · type @ in prompt to attach`
                    : 'No skills available'}
              </small>
            </div>
            <span className="forge-source-meta">{contextSkillNames.length}</span>
          </div>
          <div className="forge-source-item">
            <IconHistory size={15} />
            <div className="forge-source-main">
              <span>Permissions / forms</span>
              <small>
                {pendingRequestCount > 0
                  ? `${sessionPermissions.length} permission${
                      sessionPermissions.length === 1 ? '' : 's'
                    } · ${activeForms.length} form${activeForms.length === 1 ? '' : 's'} pending`
                  : 'No pending requests in this session'}
              </small>
            </div>
            {pendingRequestCount > 0 ? (
              <button className="forge-source-action" onClick={() => onSelectTab('chat')}>
                Review
              </button>
            ) : (
              <span className="forge-source-meta">0</span>
            )}
          </div>
        </div>
      </div>
      <div className="forge-context-section forge-auto-context-card">
        <div className="forge-context-section-head">
          <span>Automatic context</span>
        </div>
        <label className="forge-toggle-row">
          <span>Open editor tabs ({openFilesSize})</span>
          <input
            type="checkbox"
            checked={autoContext.openTabs}
            onChange={(e) =>
              setAutoContext((c) => ({ ...c, openTabs: e.target.checked }))
            }
          />
        </label>
        <label className="forge-toggle-row">
          <span>Git changes ({gitChangePaths.length})</span>
          <input
            type="checkbox"
            checked={autoContext.gitChanges}
            onChange={(e) =>
              setAutoContext((c) => ({ ...c, gitChanges: e.target.checked }))
            }
          />
        </label>
        <p className="forge-context-note">
          Enabled sources are attached to each prompt automatically as files.
        </p>
      </div>
    </div>
  );
}
