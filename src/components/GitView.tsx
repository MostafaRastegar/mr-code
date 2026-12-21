'use client';
import { invoke, listen } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';


import { workspaceStore } from '../stores/workspace';
import { useStoreSelector } from '../lib/hooks';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { showDiff } from '../stores/diffViewer';
import BranchSwitcher from './BranchSwitcher';
import './GitView.css';

interface GitChange {
  path: string;
  status: string;
  staged: boolean;
}

interface GitStatus {
  branch: string;
  changes: GitChange[];
  ahead: number;
  behind: number;
}

export default function GitView() {
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;

  const [gitStatus, setGitStatus] = useState<GitStatus | null>(null);
  const [commitMessage, setCommitMessage] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [branchSwitcherVisible, setBranchSwitcherVisible] = useState(false);

  const fileChangeUnlistenRef = useRef<(() => void) | null>(null);
  const debounceTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const loadGitStatusRef = useRef<() => Promise<void>>(async () => {});

  // Debounce time for file change events (ms)
  const DEBOUNCE_MS = 500;

  const stagedChanges = gitStatus?.changes.filter((c) => c.staged) || [];
  const unstagedChanges = gitStatus?.changes.filter((c) => !c.staged) || [];

  const loadGitStatus = async () => {
    const repoPath = rootPathRef.current;
    if (!repoPath) {
      setError('No workspace folder opened');
      return;
    }

    try {
      setLoading(true);
      setError(null);
      const status = await invoke<GitStatus>('git_status', { repoPath });
      setGitStatus(status);
    } catch (e) {
      setError(String(e));
      setGitStatus(null);
    } finally {
      setLoading(false);
    }
  };
  loadGitStatusRef.current = loadGitStatus;

  // Debounced refresh to avoid too many updates
  function debouncedRefresh() {
    if (debounceTimerRef.current) {
      clearTimeout(debounceTimerRef.current);
    }
    debounceTimerRef.current = setTimeout(() => {
      loadGitStatusRef.current();
      debounceTimerRef.current = null;
    }, DEBOUNCE_MS);
  }

  useEffect(() => {
    if (rootPath) {
      loadGitStatusRef.current();
    }
  }, [rootPath]);

  useEffect(() => {
    loadGitStatusRef.current();

    let cancelled = false;
    let pollInterval: ReturnType<typeof setInterval> | null = null;

    // Listen for file changes instead of polling
    listen('file-changed', (event: any) => {
      const { path } = event.payload;
      // Refresh on any file change, or specifically on .git changes
      if (path && (path.includes('.git') || !path.includes('node_modules'))) {
        debouncedRefresh();
      }
    })
      .then((unlisten) => {
        if (cancelled) {
          unlisten();
        } else {
          fileChangeUnlistenRef.current = unlisten;
        }
      })
      .catch((e) => {
        console.error('[GitView] Failed to set up file watcher:', e);
        // Fallback to polling if file watching fails
        pollInterval = setInterval(() => loadGitStatusRef.current(), 5000);
        fileChangeUnlistenRef.current = () => {
          if (pollInterval) clearInterval(pollInterval);
        };
      });

    return () => {
      cancelled = true;
      // Clean up event listener
      if (fileChangeUnlistenRef.current) {
        fileChangeUnlistenRef.current();
        fileChangeUnlistenRef.current = null;
      }
      if (pollInterval) {
        clearInterval(pollInterval);
      }
      // Clear any pending debounce
      if (debounceTimerRef.current) {
        clearTimeout(debounceTimerRef.current);
        debounceTimerRef.current = null;
      }
    };
  }, []);

  function getStatusIcon(status: string): string {
    switch (status) {
      case 'added':
        return '✚';
      case 'modified':
        return '●';
      case 'deleted':
        return '✖';
      case 'renamed':
        return '➜';
      case 'conflicted':
        return '⚠';
      default:
        return '?';
    }
  }

  function getStatusColor(status: string): string {
    switch (status) {
      case 'added':
        return 'var(--color-git-added)';
      case 'modified':
        return 'var(--color-git-modified)';
      case 'deleted':
        return 'var(--color-git-deleted)';
      case 'renamed':
        return 'var(--color-git-untracked)';
      case 'conflicted':
        return 'var(--color-git-conflict)';
      default:
        return 'var(--text-secondary)';
    }
  }

  async function handleCommit() {
    if (!commitMessage.trim() || stagedChanges.length === 0) return;
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      const commitId = await invoke<string>('git_commit', {
        repoPath,
        message: commitMessage,
      });
      console.log('[Git] Commit created:', commitId);
      setCommitMessage('');
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Commit failed:', e);
      setError(`Commit failed: ${e}`);
    }
  }

  async function stageFile(filePath: string) {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      await invoke('git_stage_file', {
        repoPath,
        filePath,
      });
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Stage failed:', e);
      setError(`Stage failed: ${e}`);
    }
  }

  async function unstageFile(filePath: string) {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      await invoke('git_unstage_file', {
        repoPath,
        filePath,
      });
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Unstage failed:', e);
      setError(`Unstage failed: ${e}`);
    }
  }

  async function stageAll() {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      await invoke('git_stage_all', {
        repoPath,
      });
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Stage all failed:', e);
      setError(`Stage all failed: ${e}`);
    }
  }

  async function handlePush() {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      const result = await invoke<string>('git_push', {
        repoPath,
      });
      console.log('[Git] Push:', result);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Push failed:', e);
      setError(`Push failed: ${e}`);
    }
  }

  async function handlePull() {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      const result = await invoke<string>('git_pull', {
        repoPath,
      });
      console.log('[Git] Pull:', result);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Pull failed:', e);
      setError(`Pull failed: ${e}`);
    }
  }

  async function handleSync() {
    // Pull then push
    await handlePull();
    await handlePush();
  }

  async function discardFile(filePath: string) {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    const confirmed = await showConfirmPrompt(`Discard changes to ${filePath}?`, {
      level: 'warning',
      confirmLabel: 'Discard',
      cancelLabel: 'Cancel',
    });
    if (!confirmed) return;

    try {
      await invoke('git_discard_file', {
        repoPath,
        filePath,
      });
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Discard failed:', e);
      setError(`Discard failed: ${e}`);
    }
  }

  async function viewDiff(filePath: string, staged: boolean) {
    const repoPath = rootPathRef.current;
    if (!repoPath) return;

    try {
      const _diff = await invoke<{
        old_path: string;
        new_path: string;
        diff_text: string;
        additions: number;
        deletions: number;
      }>('git_get_diff', {
        repoPath,
        filePath,
        staged,
      });

      let originalContent = '';
      let modifiedContent = '';

      try {
        modifiedContent = await invoke<string>('read_file', { path: filePath });
      } catch {
        modifiedContent = '';
      }

      if (staged) {
        try {
          originalContent = await invoke<string>('git_get_file_at_head', {
            repoPath,
            filePath,
          });
        } catch {
          originalContent = '';
        }
      } else {
        try {
          originalContent = await invoke<string>('read_file', { path: `${repoPath}/${filePath}` });
        } catch {
          originalContent = '';
        }
      }

      const ext = filePath.split('.').pop() || '';
      const langMap: Record<string, string> = {
        ts: 'typescript',
        tsx: 'typescript',
        js: 'javascript',
        jsx: 'javascript',
        json: 'json',
        md: 'markdown',
        rs: 'rust',
        py: 'python',
        css: 'css',
        html: 'html',
        scss: 'scss',
        less: 'less',
        yaml: 'yaml',
        yml: 'yaml',
        xml: 'xml',
        sh: 'shell',
        go: 'go',
        java: 'java',
        rb: 'ruby',
        svelte: 'html',
        vue: 'html',
      };

      showDiff({
        filePath,
        originalContent,
        modifiedContent,
        language: langMap[ext] || 'plaintext',
      });
    } catch (e) {
      console.error('[Git] Get diff failed:', e);
      setError(`Get diff failed: ${e}`);
    }
  }

  return (
    <>
      <div className="git-view" role="navigation" aria-label="Git">
        <div className="git-header">
          <h3>SOURCE CONTROL</h3>
          <button
            className="refresh-btn"
            onClick={() => loadGitStatusRef.current()}
            title="Refresh"
          >
            <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
              <path d="M13.65 2.35A8 8 0 102.35 13.65 8 8 0 1013.65 2.35zM8 14A6 6 0 118 2a6 6 0 010 12z" />
              <path d="M8 4v4l3 1.5" />
            </svg>
          </button>
        </div>

        <div className="git-content">
          {loading ? (
            <div className="loading-state">
              <p>Loading...</p>
            </div>
          ) : error ? (
            <div className="error-state">
              <span className="error-icon">⚠</span>
              <p>{error}</p>
              <p className="hint">Open a git repository to use source control</p>
            </div>
          ) : gitStatus ? (
            <>
              {/* Branch Info */}
              <div className="branch-info">
                <button
                  className="branch-name"
                  onClick={() => setBranchSwitcherVisible(true)}
                  title="Switch branch"
                >
                  <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M11.75 2.5a.75.75 0 100 1.5.75.75 0 000-1.5zm-2.25.75a2.25 2.25 0 113 2.122V6A2.5 2.5 0 0110 8.5H6a1 1 0 00-1 1v1.128a2.251 2.251 0 11-1.5 0V5.372a2.25 2.25 0 111.5 0v1.836A2.492 2.492 0 016 7h4a1 1 0 001-1v-.628A2.25 2.25 0 019.5 3.25zM4.25 12a.75.75 0 100 1.5.75.75 0 000-1.5zM3.5 3.25a.75.75 0 111.5 0 .75.75 0 01-1.5 0z" />
                  </svg>
                  {gitStatus.branch}
                  <svg width="10" height="10" viewBox="0 0 16 16" fill="currentColor">
                    <path d="M4.427 7.427l3.396 3.396a.25.25 0 00.354 0l3.396-3.396A.25.25 0 0011.396 7H4.604a.25.25 0 00-.177.427z" />
                  </svg>
                </button>
                <div className="branch-actions">
                  {gitStatus.ahead > 0 || gitStatus.behind > 0 ? (
                    <div className="sync-status">
                      {gitStatus.ahead > 0 && (
                        <span className="ahead">↑{gitStatus.ahead}</span>
                      )}
                      {gitStatus.behind > 0 && (
                        <span className="behind">↓{gitStatus.behind}</span>
                      )}
                    </div>
                  ) : null}
                  <button
                    className="action-btn"
                    onClick={handleSync}
                    title="Sync (Pull & Push)"
                  >
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 2.5a5.5 5.5 0 0 1 5.5 5.5.75.75 0 0 0 1.5 0 7 7 0 1 0-7 7 .75.75 0 0 0 0-1.5A5.5 5.5 0 1 1 8 2.5z" />
                      <path d="M13.25 8.75a.75.75 0 0 0 0-1.5h-3.5a.75.75 0 0 0-.75.75v3.5a.75.75 0 0 0 1.5 0V9.56l2.22 2.22a.75.75 0 1 0 1.06-1.06l-2.22-2.22h1.69z" />
                    </svg>
                  </button>
                  <button className="action-btn" onClick={handlePull} title="Pull">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 12.5a.75.75 0 0 1-.75-.75V3.56L5.03 5.78a.75.75 0 0 1-1.06-1.06l3.5-3.5a.75.75 0 0 1 1.06 0l3.5 3.5a.75.75 0 0 1-1.06 1.06L8.75 3.56v8.19a.75.75 0 0 1-.75.75z" />
                      <path d="M3.5 9.75a.75.75 0 0 1 .75.75v1.75c0 .138.112.25.25.25h6.5a.25.25 0 0 0 .25-.25V10.5a.75.75 0 0 1 1.5 0v1.75A1.75 1.75 0 0 1 11 14H4.5A1.75 1.75 0 0 1 2.75 12.25V10.5a.75.75 0 0 1 .75-.75z" />
                    </svg>
                  </button>
                  <button className="action-btn" onClick={handlePush} title="Push">
                    <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
                      <path d="M8 1a.75.75 0 0 1 .75.75v8.19l2.22-2.22a.75.75 0 1 1 1.06 1.06l-3.5 3.5a.75.75 0 0 1-1.06 0l-3.5-3.5a.75.75 0 0 1 1.06-1.06l2.22 2.22V1.75A.75.75 0 0 1 8 1z" />
                      <path d="M3.5 9.75a.75.75 0 0 1 .75.75v1.75c0 .138.112.25.25.25h6.5a.25.25 0 0 0 .25-.25V10.5a.75.75 0 0 1 1.5 0v1.75A1.75 1.75 0 0 1 11 14H4.5A1.75 1.75 0 0 1 2.75 12.25V10.5a.75.75 0 0 1 .75-.75z" />
                    </svg>
                  </button>
                </div>
              </div>

              {/* Commit Message */}
              {stagedChanges.length > 0 && (
                <div className="commit-section">
                  <textarea
                    value={commitMessage}
                    onChange={(e) => setCommitMessage(e.target.value)}
                    placeholder="Commit message (Ctrl+Enter to commit)"
                    className="commit-message"
                    rows={3}
                    onKeyDown={(e) => {
                      if (e.ctrlKey && e.key === 'Enter') {
                        handleCommit();
                      }
                    }}
                  />
                  <button
                    className="commit-btn"
                    disabled={!commitMessage.trim()}
                    onClick={handleCommit}
                  >
                    Commit ({stagedChanges.length})
                  </button>
                </div>
              )}

              {/* Changes */}
              <div className="changes-container">
                {stagedChanges.length > 0 && (
                  <div className="changes-section">
                    <div className="section-header">
                      <span className="section-title">
                        Staged Changes ({stagedChanges.length})
                      </span>
                    </div>
                    <div className="changes-list">
                      {stagedChanges.map((change) => (
                        <div className="change-item" key={change.path}>
                          <span
                            className="status-icon"
                            style={{ color: getStatusColor(change.status) }}
                          >
                            {getStatusIcon(change.status)}
                          </span>
                          <button
                            className="change-path"
                            title={change.path}
                            type="button"
                            onClick={() => viewDiff(change.path, true)}
                          >
                            {change.path}
                          </button>
                          <div className="file-actions">
                            <button
                              className="file-action-btn"
                              onClick={() => viewDiff(change.path, true)}
                              title="View Diff"
                            >
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M1.5 1.75V13.5h13.75a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75V1.75a.75.75 0 0 1 1.5 0zm14.28 2.53-5.25 5.25a.75.75 0 0 1-1.06 0L7 7.06 4.28 9.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.25-3.25a.75.75 0 0 1 1.06 0L10 7.94l4.72-4.72a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042z" />
                              </svg>
                            </button>
                            <button
                              className="file-action-btn"
                              onClick={() => unstageFile(change.path)}
                              title="Unstage"
                            >
                              −
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {unstagedChanges.length > 0 && (
                  <div className="changes-section">
                    <div className="section-header">
                      <span className="section-title">
                        Changes ({unstagedChanges.length})
                      </span>
                      <button className="stage-all-btn" onClick={stageAll} title="Stage All">
                        <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                          <path d="M8 2a.75.75 0 0 1 .75.75v4.5h4.5a.75.75 0 0 1 0 1.5h-4.5v4.5a.75.75 0 0 1-1.5 0v-4.5h-4.5a.75.75 0 0 1 0-1.5h4.5v-4.5A.75.75 0 0 1 8 2z" />
                        </svg>
                      </button>
                    </div>
                    <div className="changes-list">
                      {unstagedChanges.map((change) => (
                        <div className="change-item" key={change.path}>
                          <span
                            className="status-icon"
                            style={{ color: getStatusColor(change.status) }}
                          >
                            {getStatusIcon(change.status)}
                          </span>
                          <button
                            className="change-path"
                            title={change.path}
                            type="button"
                            onClick={() => viewDiff(change.path, false)}
                          >
                            {change.path}
                          </button>
                          <div className="file-actions">
                            <button
                              className="file-action-btn"
                              onClick={() => viewDiff(change.path, false)}
                              title="View Diff"
                            >
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M1.5 1.75V13.5h13.75a.75.75 0 0 1 0 1.5H.75a.75.75 0 0 1-.75-.75V1.75a.75.75 0 0 1 1.5 0zm14.28 2.53-5.25 5.25a.75.75 0 0 1-1.06 0L7 7.06 4.28 9.78a.751.751 0 0 1-1.042-.018.751.751 0 0 1-.018-1.042l3.25-3.25a.75.75 0 0 1 1.06 0L10 7.94l4.72-4.72a.751.751 0 0 1 1.042.018.751.751 0 0 1 .018 1.042z" />
                              </svg>
                            </button>
                            <button
                              className="file-action-btn"
                              onClick={() => stageFile(change.path)}
                              title="Stage"
                            >
                              +
                            </button>
                            <button
                              className="file-action-btn discard-btn"
                              onClick={() => discardFile(change.path)}
                              title="Discard Changes"
                            >
                              <svg width="12" height="12" viewBox="0 0 16 16" fill="currentColor">
                                <path d="M11 1.75V3h2.25a.75.75 0 0 1 0 1.5H2.75a.75.75 0 0 1 0-1.5H5V1.75C5 .784 5.784 0 6.75 0h2.5C10.216 0 11 .784 11 1.75zM4.496 6.675l.66 6.6a.25.25 0 0 0 .249.225h5.19a.25.25 0 0 0 .249-.225l.66-6.6a.75.75 0 0 1 1.492.149l-.66 6.6A1.748 1.748 0 0 1 10.595 15h-5.19a1.75 1.75 0 0 1-1.741-1.575l-.66-6.6a.75.75 0 1 1 1.492-.15zM6.5 1.75V3h3V1.75a.25.25 0 0 0-.25-.25h-2.5a.25.25 0 0 0-.25.25z" />
                              </svg>
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {gitStatus.changes.length === 0 && (
                  <div className="no-changes">
                    <span className="no-changes-icon">✓</span>
                    <p>No changes</p>
                    <p className="hint">Your working tree is clean</p>
                  </div>
                )}
              </div>
            </>
          ) : null}
        </div>
      </div>

      <BranchSwitcher
        visible={branchSwitcherVisible}
        onClose={() => {
          setBranchSwitcherVisible(false);
          loadGitStatusRef.current();
        }}
        onVisibleChange={setBranchSwitcherVisible}
      />
    </>
  );
}
