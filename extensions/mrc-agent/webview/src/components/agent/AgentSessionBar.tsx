'use client';

import {
  IconArchive,
  IconChevronDown,
  IconCommand,
  IconGitFork,
  IconPlus,
  IconTrash,
} from '@tabler/icons-react';
import type { AgentSession } from '../../stores/agent';
import { relativeTime, isSessionBusy, statusLabel } from './helpers';

interface AgentSessionBarProps {
  activeSession: AgentSession | undefined;
  sessions: AgentSession[];
  activeSessionId: string | null;
  statusState: string;
  selectSession: (id: string) => void;
  forkSession: () => void;
  hasRevert: boolean;
  revertCommit: () => void;
  revertClear: () => void;
  sessionMenuOpen: boolean;
  setSessionMenuOpen: React.Dispatch<React.SetStateAction<boolean>>;
  sessionPickerRef: React.RefObject<HTMLDivElement | null>;
  sessionSearch: string;
  setSessionSearch: React.Dispatch<React.SetStateAction<string>>;
  searchResults: AgentSession[] | null;
  visibleSessions: AgentSession[];
  loadingSessions: boolean;
  hasMoreSessions: boolean;
  loadMoreSessions: () => void;
  sessionBusyId: string | null;
  handleRename: (session: AgentSession) => void;
  handleArchive: (session: AgentSession) => void;
  handleDelete: (session: AgentSession) => void;
  onNewSession: () => void;
}

export function AgentSessionBar({
  activeSession,
  sessions,
  activeSessionId,
  statusState,
  selectSession,
  forkSession,
  hasRevert,
  revertCommit,
  revertClear,
  sessionMenuOpen,
  setSessionMenuOpen,
  sessionPickerRef,
  sessionSearch,
  setSessionSearch,
  searchResults,
  visibleSessions,
  loadingSessions,
  hasMoreSessions,
  loadMoreSessions,
  sessionBusyId,
  handleRename,
  handleArchive,
  handleDelete,
  onNewSession,
}: AgentSessionBarProps) {
  const visibleSessionsResolved = sessionSearch.trim() && searchResults ? searchResults : sessions;

  return (
    <div className="forge-session-bar">
      <div ref={sessionPickerRef} className="agent-picker agent-session-picker">
        <button
          className="agent-picker-btn"
          onClick={() => {
            setSessionMenuOpen((open) => !open);
          }}
          aria-expanded={sessionMenuOpen}
        >
          <span className="agent-picker-value">
            {activeSession?.title || activeSessionId || 'No session'}
          </span>
          <IconChevronDown size={13} />
        </button>
        {sessionMenuOpen && (
          <div className="agent-popover agent-session-popover">
            <div className="agent-popover-row">
              <input
                className="agent-popover-input"
                autoFocus
                value={sessionSearch}
                onChange={(event) => setSessionSearch(event.target.value)}
                placeholder="Search sessions…"
              />
              <button
                className="agent-icon-btn"
                title="New session"
                onClick={() => {
                  void onNewSession();
                  setSessionMenuOpen(false);
                }}
                disabled={sessionBusyId === 'new'}
              >
                <IconPlus size={15} />
              </button>
            </div>
            <div className="agent-session-list">
              {visibleSessionsResolved.length === 0 && (
                <div className="agent-popover-empty">
                  {loadingSessions ? 'Loading sessions…' : 'No sessions found'}
                </div>
              )}
              {visibleSessionsResolved.map((session) => {
                const busy = isSessionBusy(session);
                return (
                  <div
                    className={`agent-session-row${session.id === activeSessionId ? ' active' : ''}`}
                    key={session.id}
                  >
                    <button
                      className="agent-session-main"
                      onClick={() => {
                        void selectSession(session.id);
                        setSessionMenuOpen(false);
                        setSessionSearch('');
                      }}
                    >
                      <span className="agent-session-title">
                        {session.title || session.id}
                      </span>
                      <span className="agent-session-sub">
                        {session.agent ?? 'agent'}
                        {session.time?.updated ? ` · ${relativeTime(session.time.updated)}` : ''}
                        {busy ? ' · running' : ''}
                      </span>
                    </button>
                    <div className="agent-session-actions">
                      <button
                        className="agent-mini-btn"
                        title="Rename session"
                        onClick={() => void handleRename(session)}
                      >
                        <IconCommand size={12} />
                      </button>
                      <button
                        className="agent-mini-btn"
                        title="Archive session"
                        onClick={() => void handleArchive(session)}
                      >
                        <IconArchive size={12} />
                      </button>
                      <button
                        className="agent-mini-btn danger"
                        title="Delete session"
                        onClick={() => void handleDelete(session)}
                      >
                        <IconTrash size={12} />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
            {hasMoreSessions && !sessionSearch.trim() && (
              <button
                className="agent-popover-footer-btn"
                onClick={() => void loadMoreSessions()}
                disabled={loadingSessions}
              >
                Load more sessions
              </button>
            )}
          </div>
        )}
      </div>

      <div className="agent-subtoolbar-actions">
        <span
          className={`forge-ready-light state-${statusState}`}
          title={`Agent status: ${statusLabel(statusState)}`}
          role="status"
          aria-label={`Agent status: ${statusLabel(statusState)}`}
        />
        <button
          className="agent-mini-btn"
          title="Fork session"
          onClick={() => void forkSession()}
        >
          <IconGitFork size={12} />
        </button>
        {hasRevert && (
          <>
            <button className="agent-mini-btn" onClick={() => void revertCommit()}>
              Commit revert
            </button>
            <button className="agent-mini-btn" onClick={() => void revertClear()}>
              Clear
            </button>
          </>
        )}
      </div>
    </div>
  );
}
