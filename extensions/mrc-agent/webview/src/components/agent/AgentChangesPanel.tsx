'use client';

import { IconChevronRight, IconFile } from '@tabler/icons-react';
import type { ChangeItem } from './projections';

interface AgentChangesPanelProps {
  changeItems: ChangeItem[];
  visibleChangeItems: ChangeItem[];
  sessionPermissions: Array<{ id: string }>;
  changeTotals: { additions: number; deletions: number };
  hasChangeStats: boolean;
  bulkResolving: boolean;
  resolvingChangeIds: string[];
  handleAcceptChange: (item: ChangeItem) => void;
  handleRejectChange: (item: ChangeItem) => void;
  handleAcceptAllChanges: () => void;
  handleRejectAllChanges: () => void;
  openChangeDiff: (item: ChangeItem) => void;
}

export function AgentChangesPanel({
  changeItems,
  visibleChangeItems,
  sessionPermissions,
  changeTotals,
  hasChangeStats,
  bulkResolving,
  resolvingChangeIds,
  handleAcceptChange,
  handleRejectChange,
  handleAcceptAllChanges,
  handleRejectAllChanges,
  openChangeDiff,
}: AgentChangesPanelProps) {
  return (
    <div className="forge-tab-panel">
      <div className="forge-panel-head">
        <div>
          <h2 className="forge-panel-title">Change review</h2>
          <p className="forge-panel-sub">
            {changeItems.length} file{changeItems.length === 1 ? '' : 's'} changed in this task
          </p>
        </div>
        <span
          className={`forge-review-pill${sessionPermissions.length > 0 ? ' pending' : ''}`}
        >
          {sessionPermissions.length > 0 ? 'Review required' : 'Tracked'}
        </span>
      </div>
      <div className="forge-change-stats">
        <div className="forge-stat">
          <span className="forge-stat-label">Agent changes</span>
          <span className="forge-stat-value">
            {hasChangeStats ? (
              <>
                <span className="diff-added">+{changeTotals.additions}</span>{' '}
                <span className="diff-deleted">-{changeTotals.deletions}</span>
              </>
            ) : (
              '—'
            )}
          </span>
        </div>
        <div className="forge-stat-divider" />
        <div className="forge-stat">
          <span className="forge-stat-label">Files affected</span>
          <span className="forge-stat-value">{changeItems.length}</span>
        </div>
      </div>
      <div className="forge-change-list">
        {visibleChangeItems.length === 0 && (
          <div className="agent-placeholder">No file changes detected yet.</div>
        )}
        {visibleChangeItems.map((item) => (
          <article
            key={item.id}
            className="forge-change-item clickable"
            role="button"
            tabIndex={0}
            aria-label={`Open diff for ${item.path}`}
            onClick={() => void openChangeDiff(item)}
            onKeyDown={(event) => {
              if (event.target !== event.currentTarget) return;
              if (event.key === 'Enter' || event.key === ' ') {
                event.preventDefault();
                void openChangeDiff(item);
              }
            }}
          >
            <div className="forge-change-row">
              <IconFile size={15} className="forge-file-icon" />
              <span className="forge-change-path" title={item.path}>
                {item.path.split(/[\\/]/).pop() || item.path}
              </span>
              {item.additions !== undefined && (
                <span className="diff-added">+{item.additions}</span>
              )}
              {item.deletions !== undefined && (
                <span className="diff-deleted">-{item.deletions}</span>
              )}
              <button
                className="forge-change-chevron"
                title="Open diff"
                aria-label={`Open diff for ${item.path}`}
                onClick={(event) => {
                  event.stopPropagation();
                  void openChangeDiff(item);
                }}
              >
                <IconChevronRight size={14} />
              </button>
            </div>
            <div className="forge-change-sub">{item.path}</div>
            <div className="forge-change-actions">
              <button
                className="agent-link-btn"
                onClick={(event) => {
                  event.stopPropagation();
                  void openChangeDiff(item);
                }}
              >
                Open diff
              </button>
              <button
                className="agent-link-btn"
                disabled={resolvingChangeIds.includes(item.id)}
                onClick={(event) => {
                  event.stopPropagation();
                  void handleAcceptChange(item);
                }}
              >
                {item.permissionId ? 'Accept file' : 'Accept'}
              </button>
              {item.permissionId && item.sessionId && (
                <button
                  className="agent-link-btn danger"
                  disabled={resolvingChangeIds.includes(item.id)}
                  onClick={(event) => {
                    event.stopPropagation();
                    void handleRejectChange(item);
                  }}
                >
                  Revert
                </button>
              )}
            </div>
          </article>
        ))}
      </div>
      <div className="forge-change-footer">
        <button
          className="agent-btn secondary"
          onClick={() => void handleRejectAllChanges()}
          disabled={sessionPermissions.length === 0 || bulkResolving}
        >
          Revert all
        </button>
        <button
          className="agent-btn primary"
          onClick={() => void handleAcceptAllChanges()}
          disabled={
            (changeItems.length === 0 && sessionPermissions.length === 0) || bulkResolving
          }
        >
          Accept all changes
        </button>
      </div>
    </div>
  );
}
