'use client';
import { invoke } from '../lib/tauri';

import { useEffect, useRef, useState } from 'react';


import { workspaceStore } from '../stores/workspace';
import { useStoreSelector } from '../lib/hooks';
import { get } from '../lib/store';
import { showConfirmPrompt } from '../stores/windowPrompt';
import { showDiff } from '../stores/diffViewer';
import { WindowEventName } from '../lib/contracts/events';
import { gitStatusStore, refreshGitStatus, type GitChange } from '../stores/git';
import { buildGitChangesTree, countTreeFiles, type GitTreeNode } from '../lib/git-changes-tree';
import { extensionCommands } from '../lib/contracts/commands';

export interface CommitSuggestion {
  message: string;
  files: string[];
}

type CommitGenerationPhase = 'preparing' | 'starting-agent' | 'thinking' | 'finishing';

interface CommitGenerationHandle {
  promise: Promise<CommitSuggestion[] | null>;
  stop: () => void;
}
import BranchSwitcher from './BranchSwitcher';
import {
  IconAlertTriangle,
  IconArrowDown,
  IconArrowRight,
  IconArrowUp,
  IconArrowsUpDown,
  IconCheck,
  IconChevronDown,
  IconCircleFilled,
  IconChevronRight,
  IconCloudUpload,
  IconFileDiff,
  IconFolder,
  IconGitBranch,
  IconGitCommit,
  IconList,
  IconListTree,
  IconLoader2,
  IconMinus,
  IconPlayerStop,
  IconPlus,
  IconQuestionMark,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconX,
} from '@tabler/icons-react';
import './GitView.css';

interface CommitSuggestionItem extends CommitSuggestion {
  id: string;
  busy: 'stage' | 'commit' | null;
  error: string | null;
}

const GIT_TREE_VIEW_STORAGE_KEY = 'mrcode-git-changes-tree-view';

const GENERATION_PHASE_LABELS: Record<CommitGenerationPhase, string> = {
  preparing: 'Preparing changes...',
  'starting-agent': 'Starting agent...',
  thinking: 'Thinking about semantic commits...',
  finishing: 'Finalizing commit plan...',
};

export default function GitView() {
  const rootPath = useStoreSelector(workspaceStore, (s) => s.rootPath);
  const rootPathRef = useRef(rootPath);
  rootPathRef.current = rootPath;

  const gitStatus = useStoreSelector(gitStatusStore, (s) => s.status);
  const loading = useStoreSelector(gitStatusStore, (s) => s.loading);
  const loadError = useStoreSelector(gitStatusStore, (s) => s.error);
  const [commitMessage, setCommitMessage] = useState('');
  const [actionError, setActionError] = useState<string | null>(null);
  const [remoteAction, setRemoteAction] = useState<'pull' | 'push' | 'sync' | 'upstream' | null>(null);
  const [branchSwitcherVisible, setBranchSwitcherVisible] = useState(false);
  const [changesTreeView, setChangesTreeView] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    try {
      return window.localStorage.getItem(GIT_TREE_VIEW_STORAGE_KEY) === '1';
    } catch {
      return false;
    }
  });
  const [collapsedTreeDirs, setCollapsedTreeDirs] = useState<Set<string>>(() => new Set());
  const [commitSuggestions, setCommitSuggestions] = useState<CommitSuggestionItem[]>([]);
  const [generating, setGenerating] = useState(false);
  const [generationPhase, setGenerationPhase] = useState<CommitGenerationPhase | null>(
    null
  );
  const [generationError, setGenerationError] = useState<string | null>(null);
  const generationRef = useRef<CommitGenerationHandle | null>(null);
  const generationRequestRef = useRef(0);
  const suggestionCounterRef = useRef(0);
  const error = actionError ?? loadError;

  const loadGitStatusRef = useRef<() => Promise<void>>(async () => {});

  const stagedChanges = gitStatus?.changes.filter((c) => c.staged) || [];
  const unstagedChanges = gitStatus?.changes.filter((c) => !c.staged) || [];
  const aheadCount = gitStatus?.ahead ?? 0;
  const behindCount = gitStatus?.behind ?? 0;

  const loadGitStatus = async () => {
    setActionError(null);
    await refreshGitStatus(rootPathRef.current);
  };
  loadGitStatusRef.current = loadGitStatus;

  useEffect(() => {
    generationRef.current?.stop();
    generationRef.current = null;
    generationRequestRef.current += 1;
    setGenerating(false);
    setGenerationPhase(null);
    setGenerationError(null);
    setCommitSuggestions([]);
    if (rootPath) {
      void loadGitStatusRef.current();
    }
  }, [rootPath]);

  useEffect(
    () => () => {
      generationRef.current?.stop();
      generationRef.current = null;
    },
    []
  );

  useEffect(() => {
    const handleRefreshWorkspace = () => {
      void loadGitStatusRef.current();
    };
    window.addEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    return () => {
      window.removeEventListener(WindowEventName.refreshWorkspace, handleRefreshWorkspace);
    };
  }, []);

  function getStatusIcon(status: string) {
    switch (status) {
      case 'added':
        return IconPlus;
      case 'modified':
        return IconCircleFilled;
      case 'deleted':
        return IconMinus;
      case 'renamed':
        return IconArrowRight;
      case 'conflicted':
        return IconAlertTriangle;
      default:
        return IconQuestionMark;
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
      setActionError(`Commit failed: ${e}`);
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
      setActionError(`Stage failed: ${e}`);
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
      setActionError(`Unstage failed: ${e}`);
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
      setActionError(`Stage all failed: ${e}`);
    }
  }

  async function handlePush() {
    const repoPath = rootPathRef.current;
    if (!repoPath || remoteAction) return;

    setRemoteAction('push');
    try {
      const result = await invoke<string>('git_push', {
        repoPath,
      });
      console.log('[Git] Push:', result);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Push failed:', e);
      setActionError(`Push failed: ${e}`);
    } finally {
      setRemoteAction(null);
    }
  }

  async function handleSetUpstream() {
    const repoPath = rootPathRef.current;
    const currentStatus = get(gitStatusStore).status;
    if (!repoPath || !currentStatus?.branch || remoteAction) return;

    setRemoteAction('upstream');
    try {
      const result = await invoke<string>('git_set_upstream', {
        repoPath,
        branchName: currentStatus.branch,
      });
      console.log('[Git] Set upstream:', result);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Set upstream failed:', e);
      setActionError(`Set upstream failed: ${e}`);
    } finally {
      setRemoteAction(null);
    }
  }

  async function handlePull() {
    const repoPath = rootPathRef.current;
    if (!repoPath || remoteAction) return;

    setRemoteAction('pull');
    try {
      const result = await invoke<string>('git_pull', {
        repoPath,
      });
      console.log('[Git] Pull:', result);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Pull failed:', e);
      setActionError(`Pull failed: ${e}`);
    } finally {
      setRemoteAction(null);
    }
  }

  async function handleSync() {
    const repoPath = rootPathRef.current;
    if (!repoPath || remoteAction) return;

    setRemoteAction('sync');
    try {
      const pullResult = await invoke<string>('git_pull', {
        repoPath,
      });
      console.log('[Git] Pull:', pullResult);
      const pushResult = await invoke<string>('git_push', {
        repoPath,
      });
      console.log('[Git] Push:', pushResult);
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Sync failed:', e);
      setActionError(`Sync failed: ${e}`);
    } finally {
      setRemoteAction(null);
    }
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
      setActionError(`Discard failed: ${e}`);
    }
  }

  async function discardAll() {
    const repoPath = rootPathRef.current;
    if (!repoPath || !gitStatus || gitStatus.changes.length === 0) return;

    const confirmed = await showConfirmPrompt(
      'Discard all changes? This reverts tracked files and removes untracked files.',
      {
        level: 'warning',
        confirmLabel: 'Discard All',
        cancelLabel: 'Cancel',
      }
    );
    if (!confirmed) return;

    try {
      await invoke('git_discard_all', { repoPath });
      await loadGitStatusRef.current();
    } catch (e) {
      console.error('[Git] Discard all failed:', e);
      setActionError(`Discard all failed: ${e}`);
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
        modifiedContent = await invoke<string>('read_file', { path: `${repoPath}/${filePath}` });
      } catch {
        modifiedContent = '';
      }

      try {
        originalContent = await invoke<string>('git_get_file_at_head', {
          repoPath,
          filePath,
        });
      } catch {
        originalContent = '';
      }

      const ext = filePath.split('.').pop() || '';
      const langMap: Record<string, string> = {
        ts: 'typescript',
        tsx: 'typescriptreact',
        js: 'javascript',
        jsx: 'javascriptreact',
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
      setActionError(`Get diff failed: ${e}`);
    }
  }

  async function generateCommitMessages() {
    const repoPath = rootPathRef.current;
    const status = get(gitStatusStore).status;
    if (!repoPath || !status || status.changes.length === 0 || generationRef.current) return;
    const requestId = generationRequestRef.current + 1;
    generationRequestRef.current = requestId;
    setGenerationError(null);
    setActionError(null);
    setGenerating(true);
    setGenerationPhase('thinking');
    setCommitSuggestions([]);

    const handle: CommitGenerationHandle = {
      promise: extensionCommands
        .executeCommand<CommitSuggestion[]>('mrc-agent.generateCommitMessages', [
          {
            repoPath,
            branch: status.branch,
            changes: status.changes.map((change) => ({
              path: change.path,
              status: change.status,
              staged: change.staged,
            })),
          },
        ])
        .then((result) => (Array.isArray(result) ? result : [])),
      stop: () => {
        void extensionCommands
          .executeCommand('mrc-agent.stopCommitGeneration')
          .catch(() => {});
      },
    };
    generationRef.current = handle;

    try {
      const result = await handle.promise;
      if (generationRef.current !== handle) return;
      if (result) {
        setCommitSuggestions(
          result.map((suggestion) => ({
            ...suggestion,
            id: `suggestion-${++suggestionCounterRef.current}`,
            busy: null,
            error: null,
          }))
        );
      }
    } catch (e) {
      if (generationRef.current !== handle) return;
      const message = e instanceof Error ? e.message : String(e);
      if (!/stopped/i.test(message)) {
        setGenerationError(`Could not generate commit messages: ${message}`);
      }
    } finally {
      if (generationRef.current === handle) {
        generationRef.current = null;
        setGenerating(false);
        setGenerationPhase(null);
      }
    }
  }

  function stopCommitGeneration() {
    const handle = generationRef.current;
    generationRef.current = null;
    generationRequestRef.current += 1;
    handle?.stop();
    setGenerating(false);
    setGenerationPhase(null);
  }

  async function stageChangedFiles(repoPath: string, files: string[]): Promise<string[]> {
    const current = get(gitStatusStore).status;
    const existingPaths = new Set((current?.changes ?? []).map((change) => change.path));
    const filtered = files.filter((file) => existingPaths.has(file));
    if (filtered.length === 0) return [];
    const group = new Set(filtered);
    for (const change of current?.changes ?? []) {
      if (change.staged && !group.has(change.path)) {
        await invoke('git_unstage_file', {
          repoPath,
          filePath: change.path,
        });
      }
    }
    for (const file of filtered) {
      await invoke('git_stage_file', {
        repoPath,
        filePath: file,
      });
    }
    await refreshGitStatus(repoPath);
    return filtered;
  }

  function updateSuggestion(id: string, patch: Partial<CommitSuggestionItem>) {
    setCommitSuggestions((prev) =>
      prev.map((item) => (item.id === id ? { ...item, ...patch } : item))
    );
  }

  function dismissSuggestion(id: string) {
    setCommitSuggestions((prev) => prev.filter((item) => item.id !== id));
  }

  async function stageSuggestion(id: string) {
    const repoPath = rootPathRef.current;
    const suggestion = commitSuggestions.find((item) => item.id === id);
    if (!repoPath || !suggestion || suggestion.busy) return;
    updateSuggestion(id, { busy: 'stage', error: null });
    try {
      const staged = await stageChangedFiles(repoPath, suggestion.files);
      if (staged.length === 0) {
        throw new Error('No remaining changes match this suggestion');
      }
      setCommitSuggestions((prev) =>
        prev.map((item) =>
          item.id === id ? { ...item, files: staged, busy: null, error: null } : item
        )
      );
      setCommitMessage(suggestion.message);
    } catch (e) {
      updateSuggestion(id, {
        busy: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  async function commitSuggestion(id: string) {
    const repoPath = rootPathRef.current;
    const suggestion = commitSuggestions.find((item) => item.id === id);
    if (!repoPath || !suggestion || suggestion.busy || !suggestion.message.trim()) return;
    updateSuggestion(id, { busy: 'commit', error: null });
    try {
      const staged = await stageChangedFiles(repoPath, suggestion.files);
      if (staged.length === 0) {
        throw new Error('No remaining changes match this suggestion');
      }
      await invoke<string>('git_commit', {
        repoPath,
        message: suggestion.message.trim(),
      });
      setCommitMessage('');
      setCommitSuggestions((prev) => prev.filter((item) => item.id !== id));
      await refreshGitStatus(repoPath);
    } catch (e) {
      updateSuggestion(id, {
        busy: null,
        error: e instanceof Error ? e.message : String(e),
      });
    }
  }

  function toggleTreeView() {
    setChangesTreeView((current) => {
      const next = !current;
      try {
        window.localStorage.setItem(GIT_TREE_VIEW_STORAGE_KEY, next ? '1' : '0');
      } catch {
        // storage unavailable
      }
      return next;
    });
  }

  function toggleTreeDir(key: string) {
    setCollapsedTreeDirs((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  function renderChangeItem(change: GitChange, staged: boolean, depth = 0) {
    const StatusIcon = getStatusIcon(change.status);
    return (
      <div
        className="change-item"
        key={change.path}
        style={depth > 0 ? { paddingLeft: 12 + depth * 14 } : undefined}
      >
        <span className="status-icon" style={{ color: getStatusColor(change.status) }}>
          <StatusIcon size={14} stroke={2} />
        </span>
        <button
          className="change-path"
          title={change.path}
          type="button"
          onClick={() => viewDiff(change.path, staged)}
        >
          {depth > 0 ? change.path.split(/[\\/]/).pop() || change.path : change.path}
        </button>
        <div className="file-actions">
          <button
            className="file-action-btn"
            onClick={() => viewDiff(change.path, staged)}
            title="View Diff"
          >
            <IconFileDiff size={13} />
          </button>
          {staged ? (
            <button
              className="file-action-btn"
              onClick={() => unstageFile(change.path)}
              title="Unstage"
            >
              <IconMinus size={13} />
            </button>
          ) : (
            <>
              <button
                className="file-action-btn"
                onClick={() => stageFile(change.path)}
                title="Stage"
              >
                <IconPlus size={13} />
              </button>
              <button
                className="file-action-btn discard-btn"
                onClick={() => discardFile(change.path)}
                title="Discard Changes"
              >
                <IconTrash size={13} />
              </button>
            </>
          )}
        </div>
      </div>
    );
  }

  function renderTreeNodes(nodes: GitTreeNode[], staged: boolean, depth = 0): React.ReactNode {
    return nodes.map((node) => {
      if (node.type === 'file') {
        return renderChangeItem(node.change, staged, depth + 1);
      }
      const key = `${staged ? 'staged' : 'unstaged'}:${node.path}`;
      const collapsed = collapsedTreeDirs.has(key);
      return (
        <div className="change-tree-group" key={`folder:${staged ? 's' : 'u'}:${node.path}`}>
          <div
            className="change-folder"
            style={{ paddingLeft: 12 + depth * 14 }}
          >
            <button
              className="change-folder-toggle"
              type="button"
              onClick={() => toggleTreeDir(key)}
              title={node.path}
              aria-expanded={!collapsed}
            >
              {collapsed ? (
                <IconChevronRight size={13} />
              ) : (
                <IconChevronDown size={13} />
              )}
              <IconFolder size={13} />
              <span className="change-folder-name">{node.name}</span>
              <span className="change-folder-count">{countTreeFiles(node.children)}</span>
            </button>
          </div>
          {!collapsed && renderTreeNodes(node.children, staged, depth + 1)}
        </div>
      );
    });
  }

  return (
    <>
      <div className="git-view" role="navigation" aria-label="Git">
        <div className="git-header">
          <h3>SOURCE CONTROL</h3>
          <div className="git-header-actions">
            <button
              className={`refresh-btn${changesTreeView ? ' active' : ''}`}
              onClick={toggleTreeView}
              title={changesTreeView ? 'Show changes as flat list' : 'Show changes as tree'}
              aria-pressed={changesTreeView}
            >
              {changesTreeView ? <IconList size={14} /> : <IconListTree size={14} />}
            </button>
            <button
              className="refresh-btn"
              onClick={() => loadGitStatusRef.current()}
              title="Refresh"
            >
              <IconRefresh size={14} />
            </button>
          </div>
        </div>

        <div className="git-content">
          {loading ? (
            <div className="loading-state">
              <p>Loading...</p>
            </div>
          ) : error ? (
            <div className="error-state">
              <span className="error-icon">
                <IconAlertTriangle size={15} />
              </span>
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
                  <IconGitBranch size={14} />
                  {gitStatus.branch}
                  <IconChevronDown size={12} />
                </button>
                <div className="branch-actions">
                  {gitStatus.has_upstream === false && (
                    <button
                      className="action-btn upstream-action-btn"
                      onClick={() => void handleSetUpstream()}
                      title={
                        remoteAction === 'upstream'
                          ? 'Setting upstream...'
                          : 'Set Upstream (push to origin)'
                      }
                      disabled={remoteAction !== null}
                      aria-busy={remoteAction === 'upstream'}
                      aria-label={`Set upstream for ${gitStatus.branch}`}
                    >
                      {remoteAction === 'upstream' ? (
                        <IconLoader2 size={14} className="action-btn-spinner" />
                      ) : (
                        <IconCloudUpload size={14} />
                      )}
                    </button>
                  )}
                  <button
                    className="action-btn"
                    onClick={() => void handleSync()}
                    title={
                      remoteAction === 'sync'
                        ? 'Syncing...'
                        : `Sync (Pull ${behindCount}, Push ${aheadCount})`
                    }
                    disabled={remoteAction !== null}
                    aria-busy={remoteAction === 'sync'}
                  >
                    {remoteAction === 'sync' ? (
                      <IconLoader2 size={14} className="action-btn-spinner" />
                    ) : (
                      <IconArrowsUpDown size={14} />
                    )}
                  </button>
                  <button
                    className="action-btn"
                    onClick={() => void handlePull()}
                    title={
                      remoteAction === 'pull'
                        ? 'Pulling...'
                        : behindCount > 0
                          ? `Pull (${behindCount} behind)`
                          : 'Pull'
                    }
                    disabled={remoteAction !== null}
                    aria-busy={remoteAction === 'pull'}
                  >
                    {remoteAction === 'pull' ? (
                      <IconLoader2 size={14} className="action-btn-spinner" />
                    ) : (
                      <IconArrowDown size={14} />
                    )}
                    {behindCount > 0 && (
                      <span className="action-btn-count behind" aria-label={`${behindCount} to pull`}>
                        {behindCount}
                      </span>
                    )}
                  </button>
                  <button
                    className="action-btn"
                    onClick={() => void handlePush()}
                    title={
                      remoteAction === 'push'
                        ? 'Pushing...'
                        : aheadCount > 0
                          ? `Push (${aheadCount} ahead)`
                          : 'Push'
                    }
                    disabled={remoteAction !== null}
                    aria-busy={remoteAction === 'push'}
                  >
                    {remoteAction === 'push' ? (
                      <IconLoader2 size={14} className="action-btn-spinner" />
                    ) : (
                      <IconArrowUp size={14} />
                    )}
                    {aheadCount > 0 && (
                      <span className="action-btn-count ahead" aria-label={`${aheadCount} to push`}>
                        {aheadCount}
                      </span>
                    )}
                  </button>
                </div>
              </div>

              {/* Commit Message */}
              <div className="commit-section">
                {generating && (
                  <div className="commit-generation-status" role="status" aria-live="polite">
                    <IconLoader2 size={14} className="commit-generation-spinner" />
                    <span className="commit-generation-text">
                      {GENERATION_PHASE_LABELS[generationPhase ?? 'thinking']}
                    </span>
                    <button
                      className="commit-stop-btn"
                      type="button"
                      onClick={stopCommitGeneration}
                      title="Stop generating commit messages"
                    >
                      <IconPlayerStop size={12} />
                      Stop
                    </button>
                  </div>
                )}

                {generationError && (
                  <div className="commit-generation-error" role="alert">
                    {generationError}
                  </div>
                )}

                {!generating && (
                  <button
                    className="generate-commit-btn"
                    type="button"
                    onClick={() => void generateCommitMessages()}
                    title="Ask the agent to split changes into semantic commits"
                  >
                    <IconSparkles size={14} />
                    {commitSuggestions.length > 0
                      ? 'Regenerate Commit Messages'
                      : 'Generate Commit Messages'}
                  </button>
                )}

                {commitSuggestions.length > 0 && (
                  <div className="commit-suggestions" role="list" aria-label="Suggested commits">
                    {commitSuggestions.map((suggestion, index) => (
                      <div className="commit-suggestion" key={suggestion.id} role="listitem">
                        <div className="commit-suggestion-header">
                          <span className="commit-suggestion-title">
                            <IconGitCommit size={13} />
                            Commit {index + 1}
                          </span>
                          <span className="commit-suggestion-count">
                            {suggestion.files.length}{' '}
                            {suggestion.files.length === 1 ? 'file' : 'files'}
                          </span>
                          <button
                            className="commit-suggestion-dismiss"
                            type="button"
                            onClick={() => dismissSuggestion(suggestion.id)}
                            disabled={Boolean(suggestion.busy)}
                            title="Dismiss suggestion"
                          >
                            <IconX size={12} />
                          </button>
                        </div>
                        <textarea
                          className="commit-suggestion-message"
                          value={suggestion.message}
                          onChange={(e) =>
                            updateSuggestion(suggestion.id, { message: e.target.value })
                          }
                          disabled={Boolean(suggestion.busy)}
                          rows={3}
                          placeholder="Commit message"
                        />
                        <div className="commit-suggestion-files">
                          {suggestion.files.map((file) => {
                            const change = gitStatus.changes.find(
                              (item) => item.path === file
                            );
                            return (
                              <span
                                className="commit-suggestion-file"
                                key={file}
                                title={file}
                              >
                                <span
                                  className="commit-suggestion-file-dot"
                                  style={{
                                    background: change
                                      ? getStatusColor(change.status)
                                      : 'var(--text-secondary)',
                                  }}
                                />
                                {file}
                              </span>
                            );
                          })}
                        </div>
                        {suggestion.error && (
                          <div className="commit-suggestion-error" role="alert">
                            {suggestion.error}
                          </div>
                        )}
                        <div className="commit-suggestion-actions">
                          <button
                            className="commit-suggestion-btn secondary"
                            type="button"
                            onClick={() => void stageSuggestion(suggestion.id)}
                            disabled={Boolean(suggestion.busy) || !suggestion.message.trim()}
                            title="Stage these files using this commit message"
                          >
                            {suggestion.busy === 'stage' ? (
                              <IconLoader2 size={12} className="commit-generation-spinner" />
                            ) : (
                              <IconPlus size={12} />
                            )}
                            Stage files
                          </button>
                          <button
                            className="commit-suggestion-btn primary"
                            type="button"
                            onClick={() => void commitSuggestion(suggestion.id)}
                            disabled={Boolean(suggestion.busy) || !suggestion.message.trim()}
                            title="Stage these files and create this commit"
                          >
                            {suggestion.busy === 'commit' ? (
                              <IconLoader2 size={12} className="commit-generation-spinner" />
                            ) : (
                              <IconCheck size={12} />
                            )}
                            Stage &amp; Commit
                          </button>
                        </div>
                      </div>
                    ))}
                    <p className="commit-suggestions-hint">
                      Nothing is committed automatically. Review and edit each message, then
                      choose Stage files or Stage &amp; Commit.
                    </p>
                  </div>
                )}

                {stagedChanges.length > 0 && (
                  <>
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
                  </>
                )}

                {stagedChanges.length === 0 &&
                  !generating &&
                  commitSuggestions.length === 0 && (
                    <p className="commit-empty-hint">
                      Stage files or generate semantic commit suggestions.
                    </p>
                  )}
              </div>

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
                      {changesTreeView
                        ? renderTreeNodes(buildGitChangesTree(stagedChanges), true)
                        : stagedChanges.map((change) => renderChangeItem(change, true))}
                    </div>
                  </div>
                )}

                {unstagedChanges.length > 0 && (
                  <div className="changes-section">
                    <div className="section-header">
                      <span className="section-title">
                        Changes ({unstagedChanges.length})
                      </span>
                      <div className="section-actions">
                        <button
                          className="stage-all-btn discard-all-btn"
                          onClick={() => void discardAll()}
                          title="Discard All Changes"
                        >
                          <IconTrash size={13} />
                        </button>
                        <button className="stage-all-btn" onClick={stageAll} title="Stage All">
                          <IconPlus size={13} />
                        </button>
                      </div>
                    </div>
                    <div className="changes-list">
                      {changesTreeView
                        ? renderTreeNodes(buildGitChangesTree(unstagedChanges), false)
                        : unstagedChanges.map((change) => renderChangeItem(change, false))}
                    </div>
                  </div>
                )}

                {gitStatus.changes.length === 0 && (
                  <div className="no-changes">
                    <span className="no-changes-icon">
                      <IconCheck size={26} stroke={1.75} />
                    </span>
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
