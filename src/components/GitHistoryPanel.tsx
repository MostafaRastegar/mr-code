'use client';
import { invoke } from '../lib/tauri';

import { useCallback, useEffect, useState } from 'react';

import { workspaceStore } from '../stores/workspace';
import { useStoreSelector } from '../lib/hooks';
import './GitHistoryPanel.css';

interface GitCommit {
  id: string;
  author: string;
  email: string;
  message: string;
  timestamp: number;
  parent_ids: string[];
}

function formatDate(timestamp: number): string {
  const date = new Date(timestamp * 1000);
  const now = new Date();
  const diffMs = now.getTime() - date.getTime();
  const diffDays = Math.floor(diffMs / (1000 * 60 * 60 * 24));

  if (diffDays === 0) {
    const diffHours = Math.floor(diffMs / (1000 * 60 * 60));
    if (diffHours === 0) {
      const diffMinutes = Math.floor(diffMs / (1000 * 60));
      return `${diffMinutes} minute${diffMinutes !== 1 ? 's' : ''} ago`;
    }
    return `${diffHours} hour${diffHours !== 1 ? 's' : ''} ago`;
  } else if (diffDays < 7) {
    return `${diffDays} day${diffDays !== 1 ? 's' : ''} ago`;
  } else {
    return date.toLocaleDateString();
  }
}

function getCommitShortId(id: string): string {
  return id.substring(0, 7);
}

function getFirstLine(message: string): string {
  return message.split('\n')[0];
}

export default function GitHistoryPanel() {
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const [commits, setCommits] = useState<GitCommit[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [limit, setLimit] = useState(50);
  const [selectedCommit, setSelectedCommit] = useState<GitCommit | null>(null);

  const loadHistory = useCallback(async (repoPath: string | null, nextLimit: number) => {
    if (!repoPath) {
      setError('No workspace folder opened');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const result = await invoke<GitCommit[]>('git_log', {
        repoPath,
        limit: nextLimit,
      });
      setCommits(result);
    } catch (e) {
      setError(e as string);
      setCommits([]);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHistory(rootPath, limit);
  }, [rootPath, loadHistory]);

  function selectCommit(commit: GitCommit) {
    setSelectedCommit((current) => (current?.id === commit.id ? null : commit));
  }

  async function loadMore() {
    const nextLimit = limit + 50;
    setLimit(nextLimit);
    await loadHistory(rootPath, nextLimit);
  }

  return (
    <div className="git-history-panel">
      <div className="panel-header">
        <h3>COMMIT HISTORY</h3>
        <button
          className="refresh-btn"
          onClick={() => void loadHistory(rootPath, limit)}
          title="Refresh"
        >
          <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
            <path d="M13.65 2.35A8 8 0 102.35 13.65 8 8 0 1013.65 2.35zM8 14A6 6 0 118 2a6 6 0 010 12z" />
            <path d="M8 4v4l3 1.5" />
          </svg>
        </button>
      </div>

      <div className="panel-content">
        {loading && commits.length === 0 ? (
          <div className="loading-state">
            <p>Loading commits...</p>
          </div>
        ) : error ? (
          <div className="error-state">
            <span className="error-icon">⚠</span>
            <p>{error}</p>
          </div>
        ) : commits.length === 0 ? (
          <div className="empty-state">
            <span className="empty-icon">📝</span>
            <p>No commits yet</p>
            <p className="hint">Make your first commit to see history</p>
          </div>
        ) : (
          <>
            <div className="commits-list">
              {commits.map((commit) => (
                <button
                  key={commit.id}
                  className={`commit-item${selectedCommit?.id === commit.id ? ' selected' : ''}`}
                  type="button"
                  onClick={() => selectCommit(commit)}
                >
                  <div className="commit-header">
                    <span className="commit-id">{getCommitShortId(commit.id)}</span>
                    <span className="commit-author">{commit.author}</span>
                    <span className="commit-date">{formatDate(commit.timestamp)}</span>
                  </div>
                  <div className="commit-message">{getFirstLine(commit.message)}</div>
                  {selectedCommit?.id === commit.id && (
                    <div className="commit-details">
                      <div className="detail-row">
                        <span className="label">Author:</span>
                        <span className="value">
                          {commit.author} &lt;{commit.email}&gt;
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="label">Date:</span>
                        <span className="value">
                          {new Date(commit.timestamp * 1000).toLocaleString()}
                        </span>
                      </div>
                      <div className="detail-row">
                        <span className="label">SHA:</span>
                        <span className="value commit-sha">{commit.id}</span>
                      </div>
                      {commit.parent_ids.length > 0 && (
                        <div className="detail-row">
                          <span className="label">Parents:</span>
                          <span className="value">
                            {commit.parent_ids.map((id) => getCommitShortId(id)).join(', ')}
                          </span>
                        </div>
                      )}
                      <div className="commit-full-message">{commit.message}</div>
                    </div>
                  )}
                </button>
              ))}
            </div>

            {commits.length >= limit && (
              <div className="load-more">
                <button
                  className="load-more-btn"
                  onClick={() => void loadMore()}
                  disabled={loading}
                >
                  {loading ? 'Loading...' : 'Load More'}
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );
}
