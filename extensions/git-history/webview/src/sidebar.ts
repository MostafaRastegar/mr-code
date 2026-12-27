import type {
  BlameInfo,
  CommitInfo,
  SidebarHostMessage,
  SidebarMessage,
  SidebarSnapshot,
  WorkingTreeFile,
} from '../../shared/types';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();

let snapshot: SidebarSnapshot | null = null;
let draftMessage = '';
const collapsed: Record<string, boolean> = {
  explore: false,
  changes: false,
  branches: false,
  tags: false,
  commits: false,
};

const root = document.getElementById('root') as HTMLElement;
root.innerHTML = `
<div class="sb">
  <header class="sb-header" id="sb-header"></header>
  <div class="sb-scroll" id="sb-scroll"></div>
  <div class="toast-container" id="toasts"></div>
</div>`;

const headerEl = document.getElementById('sb-header') as HTMLElement;
const scrollEl = document.getElementById('sb-scroll') as HTMLElement;
const toastsEl = document.getElementById('toasts') as HTMLElement;

function post(message: SidebarMessage): void {
  vscode.postMessage(message);
}

function esc(value: string | number | null | undefined): string {
  return String(value ?? '').replace(/[&<>"']/g, (ch) => {
    switch (ch) {
      case '&':
        return '&amp;';
      case '<':
        return '&lt;';
      case '>':
        return '&gt;';
      case '"':
        return '&quot;';
      default:
        return '&#39;';
    }
  });
}

function shortHash(hash: string | undefined): string {
  return hash ? hash.slice(0, 7) : '';
}

function relativeDate(iso: string | undefined): string {
  if (!iso) {
    return '';
  }
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) {
    return '';
  }
  const seconds = Math.max(0, Math.round((Date.now() - time) / 1000));
  if (seconds < 45) {
    return 'just now';
  }
  const minutes = Math.round(seconds / 60);
  if (minutes < 60) {
    return `${minutes}m ago`;
  }
  const hours = Math.round(minutes / 60);
  if (hours < 24) {
    return `${hours}h ago`;
  }
  const days = Math.round(hours / 24);
  if (days < 7) {
    return `${days}d ago`;
  }
  const weeks = Math.round(days / 7);
  if (weeks < 5) {
    return `${weeks}w ago`;
  }
  const months = Math.round(days / 30);
  if (months < 12) {
    return `${months}mo ago`;
  }
  return `${Math.round(days / 365)}y ago`;
}

function fullDate(iso: string | undefined): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

function statusBadge(file: WorkingTreeFile): string {
  if (file.untracked) {
    return 'U';
  }
  if (file.unmerged) {
    return '!';
  }
  const raw = file.indexStatus !== '.' ? file.indexStatus : file.worktreeStatus;
  if (raw === 'R') {
    return 'R';
  }
  if (raw === 'C') {
    return 'C';
  }
  if (raw === 'A') {
    return 'A';
  }
  if (raw === 'D') {
    return 'D';
  }
  return 'M';
}

function statusClass(file: WorkingTreeFile): string {
  if (file.untracked) {
    return 'untracked';
  }
  if (file.unmerged) {
    return 'conflict';
  }
  const raw = file.indexStatus !== '.' ? file.indexStatus : file.worktreeStatus;
  if (raw === 'A') {
    return 'added';
  }
  if (raw === 'D') {
    return 'deleted';
  }
  return 'modified';
}

function showToast(kind: 'info' | 'error', message: string): void {
  const node = document.createElement('div');
  node.className = `toast ${kind}`;
  node.textContent = message;
  toastsEl.appendChild(node);
  window.setTimeout(() => {
    node.remove();
  }, 3600);
}

function renderHeader(): void {
  if (!snapshot) {
    headerEl.innerHTML = `
      <div class="header-top">
        <div class="repo-title">Git History</div>
        <button class="icon-btn" data-action="refresh" title="Refresh">↻</button>
      </div>`;
    return;
  }
  if (!snapshot.available) {
    headerEl.innerHTML = `
      <div class="header-top">
        <div class="repo-title">Git History</div>
        <button class="icon-btn" data-action="refresh" title="Refresh">↻</button>
      </div>
      <div class="repo-sub">No repository</div>`;
    return;
  }
  const status = snapshot.status;
  const branch = status?.detached ? 'detached HEAD' : status?.branch || 'HEAD';
  const ahead = status?.ahead ? `<span class="sync-count" title="Ahead">↑${status.ahead}</span>` : '';
  const behind = status?.behind
    ? `<span class="sync-count" title="Behind">↓${status.behind}</span>`
    : '';
  const changed = status && !status.clean;
  const statusChip = changed
    ? `<span class="status-chip dirty" title="Working tree changes">● ${status!.files.length} changed</span>`
    : `<span class="status-chip clean" title="Working tree clean">● clean</span>`;
  headerEl.innerHTML = `
    <div class="header-top">
      <div class="repo-title" title="${esc(snapshot.repoRoot)}">${esc(
        snapshot.repoName || 'Git History'
      )}</div>
      <div class="header-actions">
        <button class="icon-btn${snapshot.inlineBlame ? ' active' : ''}" data-action="toggle-blame" title="Toggle inline blame">◐</button>
        <button class="icon-btn" data-action="refresh" title="Refresh">↻</button>
      </div>
    </div>
    <div class="header-meta">
      <span class="branch-chip" title="${esc(status?.upstream || branch)}">⎇ ${esc(branch)}</span>
      ${ahead}${behind}
      ${statusChip}
    </div>`;
}

function sectionHeader(id: string, title: string, count?: number, extra = ''): string {
  const isCollapsed = collapsed[id];
  const countHtml = typeof count === 'number' ? `<span class="count">${count}</span>` : '';
  return `<div class="section-head">
    <button class="section-toggle" data-action="toggle-section" data-section="${esc(id)}" title="${
      isCollapsed ? 'Expand' : 'Collapse'
    }">
      <span class="chevron">${isCollapsed ? '▸' : '▾'}</span>
      <span class="section-title">${esc(title)}</span>
      ${countHtml}
    </button>
    <div class="section-actions">${extra}</div>
  </div>`;
}

function blameCardHtml(): string {
  if (!snapshot) {
    return '';
  }
  const current = snapshot.currentLine;
  if (!current || !current.blame) {
    return `<section class="card blame-card idle">
      <div class="blame-head">
        <span class="card-title">Current line</span>
        <button class="tiny-btn" data-action="toggle-blame">${
          snapshot.inlineBlame ? 'Inline blame on' : 'Inline blame off'
        }</button>
      </div>
      <div class="blame-empty">${
        snapshot.available
          ? 'Click a line in an editor to see its last commit and author.'
          : 'Open a file in a Git repository to see line blame.'
      }</div>
    </section>`;
  }
  const blame: BlameInfo = current.blame;
  const avatar = blame.avatarUrl
    ? `<img class="avatar" src="${esc(blame.avatarUrl)}" alt="" onerror="this.classList.add('avatar-failed')">`
    : `<span class="avatar avatar-fallback">${esc((blame.author || '?').charAt(0).toUpperCase())}</span>`;
  const when = relativeDate(blame.date);
  const buttons = blame.hash
    ? `<button class="tiny-btn" data-action="commit-open" data-hash="${esc(
        blame.hash
      )}">Commit</button>
       <button class="tiny-btn" data-action="view" data-view="lineHistory">Line History</button>`
    : `<span class="uncommitted-label">Uncommitted</span>`;
  return `<section class="card blame-card">
    <div class="blame-head">
      <span class="card-title">${esc(current.file)}:${current.line}</span>
      <button class="tiny-btn${snapshot.inlineBlame ? ' active' : ''}" data-action="toggle-blame" title="Toggle inline blame">◐</button>
    </div>
    <div class="blame-body">
      ${avatar}
      <div class="blame-main">
        <div class="blame-author">${esc(blame.author || 'Unknown')}${
    blame.hash ? ` <code>${esc(blame.shortHash)}</code>` : ''
  }${when ? ` <span class="muted">· ${esc(when)}</span>` : ''}</div>
        <div class="blame-summary" title="${esc(blame.summary)}">${esc(blame.summary)}</div>
      </div>
    </div>
    <div class="blame-actions">${buttons}</div>
  </section>`;
}

function exploreHtml(): string {
  if (!snapshot || !snapshot.available) {
    return '';
  }
  const buttons: Array<[string, string, string]> = [
    ['history', 'History', 'View git log'],
    ['fileHistory', 'File History', 'History of the active file'],
    ['lineHistory', 'Line History', 'History of the current line'],
    ['authorHistory', 'Author History', 'Commits by author'],
    ['compareBranches', 'Compare Branches', 'Compare two branches'],
    ['compareCommits', 'Compare Commits', 'Compare two commits'],
    ['compareFiles', 'Compare Files', 'Compare a file across commits'],
  ];
  const explore = buttons
    .map(
      ([view, label, title]) =>
        `<button class="pill-btn" data-action="view" data-view="${view}" title="${esc(
          title
        )}">${esc(label)}</button>`
    )
    .join('');
  const commands: Array<[string, string, string]> = [
    ['git.createBranch', 'New Branch', 'Create a branch at a commit'],
    ['git.createTag', 'New Tag', 'Create a tag at a commit'],
    ['git.mergeBranch', 'Merge', 'Merge a branch into the current branch'],
    ['git.rebaseBranch', 'Rebase', 'Rebase onto another branch'],
    ['git.cherryPickCommit', 'Cherry-pick', 'Cherry-pick a commit'],
    ['git.revertCommit', 'Revert', 'Revert a commit'],
    ['git.resetCommit', 'Reset', 'Reset to a commit'],
  ];
  const operations = commands
    .map(
      ([command, label, title]) =>
        `<button class="pill-btn secondary" data-action="command" data-command="${esc(
          command
        )}" title="${esc(title)}">${esc(label)}</button>`
    )
    .join('');
  return `<section class="section">
    ${sectionHeader('explore', 'Explore & Control')}
    ${
      collapsed.explore
        ? ''
        : `<div class="explore-body">
      <div class="group-label">History & Compare</div>
      <div class="pill-grid">${explore}</div>
      <div class="group-label">Git Operations</div>
      <div class="pill-grid">${operations}</div>
    </div>`
    }
  </section>`;
}

function fileRowHtml(file: WorkingTreeFile, group: 'staged' | 'changes'): string {
  const badge = statusBadge(file);
  const badgeCls = statusClass(file);
  const stats =
    file.additions !== null || file.deletions !== null
      ? `<span class="file-stats"><span class="add">+${file.additions ?? 0}</span> <span class="del">-${file.deletions ?? 0}</span></span>`
      : '';
  const actions =
    group === 'staged'
      ? `<button class="file-action" data-action="unstage" data-file="${esc(
          file.path
        )}" title="Unstage">−</button>`
      : `<button class="file-action" data-action="stage" data-file="${esc(
          file.path
        )}" title="Stage">+</button>
         <button class="file-action danger" data-action="discard" data-file="${esc(
           file.path
         )}" data-untracked="${file.untracked ? 'true' : 'false'}" title="${
           file.untracked ? 'Delete untracked file' : 'Discard changes'
         }">↺</button>`;
  const oldPath = file.oldPath
    ? `<span class="file-old" title="Renamed from ${esc(file.oldPath)}">← ${esc(file.oldPath)}</span>`
    : '';
  return `<div class="file-row">
    <button class="file-open" data-action="open-file" data-file="${esc(file.path)}" title="Open ${esc(
    file.path
  )}">
      <span class="status-dot ${badgeCls}">${badge}</span>
      <span class="file-path">${esc(file.path)}</span>
      ${oldPath}
    </button>
    ${stats}
    <span class="file-actions">${actions}</span>
  </div>`;
}

function changesHtml(): string {
  if (!snapshot || !snapshot.available || !snapshot.status) {
    return '';
  }
  const status = snapshot.status;
  const staged = status.files.filter((file) => file.staged);
  const changes = status.files.filter((file) => file.unstaged);
  const extra =
    (staged.length > 0
      ? `<button class="tiny-btn" data-action="unstage-all" title="Unstage all changes">Unstage all</button>`
      : '') +
    (changes.length > 0
      ? `<button class="tiny-btn" data-action="stage-all" title="Stage all changes">Stage all</button>
         <button class="tiny-btn danger" data-action="discard-all" title="Discard all changes">Discard all</button>`
      : '');
  const stageAllCommit = status.stagedCount === 0 && !status.clean;
  const commitLabel = stageAllCommit ? 'Stage All & Commit' : 'Commit';
  const commitDisabled = status.clean || !draftMessage.trim();
  const body = collapsed.changes
    ? ''
    : `<div class="changes-body">
        <div class="commit-box">
          <textarea id="commit-message" class="commit-input" rows="2" placeholder="Commit message...">${esc(
            draftMessage
          )}</textarea>
          <button class="btn primary commit-btn" data-action="commit-submit" data-stage-all="${
            stageAllCommit ? 'true' : 'false'
          }" ${commitDisabled ? 'disabled' : ''}>${commitLabel}</button>
        </div>
        ${
          status.clean
            ? `<div class="empty">Working tree clean — nothing to commit.</div>`
            : `${
                staged.length > 0
                  ? `<div class="group-label">Staged changes <span class="count">${staged.length}</span></div>
                     <div class="file-list">${staged.map((file) => fileRowHtml(file, 'staged')).join('')}</div>`
                  : ''
              }
              ${
                changes.length > 0
                  ? `<div class="group-label">Changes <span class="count">${changes.length}</span></div>
                     <div class="file-list">${changes.map((file) => fileRowHtml(file, 'changes')).join('')}</div>`
                  : ''
              }`
        }
      </div>`;
  return `<section class="section">
    ${sectionHeader('changes', 'Working Tree', status.files.length, extra)}
    ${body}
  </section>`;
}

function syncHtml(): string {
  if (!snapshot || !snapshot.available || !snapshot.status) {
    return '';
  }
  const remotes = snapshot.remotes || [];
  const upstream = snapshot.status.upstream;
  if (remotes.length === 0) {
    return `<section class="section sync-section">
      <div class="sync-row">
        <span class="muted">No remotes configured</span>
      </div>
    </section>`;
  }
  const label = upstream ? upstream : `origin/${snapshot.status.branch}`;
  return `<section class="section sync-section">
    <div class="sync-row">
      <span class="sync-label" title="Upstream">⇅ ${esc(label)}</span>
      <div class="sync-actions">
        <button class="tiny-btn" data-action="sync" data-sync="fetch" title="git fetch --prune">Fetch</button>
        <button class="tiny-btn" data-action="sync" data-sync="pull" title="git pull">Pull</button>
        <button class="tiny-btn" data-action="sync" data-sync="push" title="git push">Push</button>
      </div>
    </div>
  </section>`;
}

function branchesHtml(): string {
  if (!snapshot || !snapshot.available) {
    return '';
  }
  const branches = snapshot.branches || [];
  const local = branches.filter((branch) => branch.kind === 'local');
  const remote = branches.filter((branch) => branch.kind === 'remote');
  const ordered = [...local, ...remote];
  const extra = `<button class="tiny-btn" data-action="command" data-command="git.createBranch">+ New</button>`;
  const rows = ordered
    .map((branch) => {
      const current = branch.current;
      const label = branch.kind === 'remote' ? branch.shortName : branch.shortName;
      const kind = branch.kind === 'remote' ? 'remote' : 'local';
      return `<button class="branch-row${current ? ' current' : ''}" data-action="checkout" data-branch="${esc(
        branch.shortName
      )}" title="${esc(branch.name)} · ${esc(shortHash(branch.hash))} · ${esc(
        branch.subject
      )}">
        <span class="branch-dot">${current ? '●' : '○'}</span>
        <span class="branch-name">${esc(label)}</span>
        <span class="branch-kind">${esc(kind)}</span>
        <span class="branch-hash">${esc(shortHash(branch.hash))}</span>
      </button>`;
    })
    .join('');
  const body = collapsed.branches
    ? ''
    : `<div class="branch-list">${
        rows || `<div class="empty">No branches found.</div>`
      }</div>`;
  return `<section class="section">
    ${sectionHeader('branches', 'Branches', ordered.length, extra)}
    ${body}
  </section>`;
}

function tagsHtml(): string {
  if (!snapshot || !snapshot.available) {
    return '';
  }
  const tags = snapshot.tags || [];
  const extra = `<button class="tiny-btn" data-action="command" data-command="git.createTag">+ New</button>`;
  const body = collapsed.tags
    ? ''
    : `<div class="tag-list">${
        tags.length > 0
          ? tags
              .map(
                (tag) =>
                  `<div class="tag-row" title="${esc(tag.subject)}">
                    <span class="tag-icon">⚑</span>
                    <span class="tag-name">${esc(tag.name)}</span>
                    <span class="branch-hash">${esc(shortHash(tag.hash))}</span>
                  </div>`
              )
              .join('')
          : `<div class="empty">No tags found.</div>`
      }</div>`;
  return `<section class="section">
    ${sectionHeader('tags', 'Tags', tags.length, extra)}
    ${body}
  </section>`;
}

function commitRowHtml(commit: CommitInfo): string {
  const refs = (commit.refs || [])
    .filter((ref) => ref.type !== 'head')
    .slice(0, 2)
    .map((ref) => `<span class="ref-badge ${esc(ref.type)}">${esc(ref.name)}</span>`)
    .join('');
  return `<button class="commit-row" data-action="commit-open" data-hash="${esc(
    commit.hash
  )}" title="${esc(commit.hash)} · ${esc(fullDate(commit.authorDate))}">
    <span class="commit-hash">${esc(commit.shortHash)}</span>
    <span class="commit-main">
      <span class="commit-subject">${esc(commit.subject || '(no subject)')}</span>
      <span class="commit-meta">${esc(commit.author)} · ${esc(
    relativeDate(commit.authorDate)
  )}${refs ? ` ${refs}` : ''}</span>
    </span>
  </button>`;
}

function commitsHtml(): string {
  if (!snapshot || !snapshot.available) {
    return '';
  }
  const commits = snapshot.commits || [];
  const extra = `<button class="tiny-btn" data-action="view" data-view="history">History</button>`;
  const body = collapsed.commits
    ? ''
    : `<div class="commit-list">${
        commits.length > 0
          ? commits.map(commitRowHtml).join('')
          : `<div class="empty">No commits found.</div>`
      }</div>`;
  return `<section class="section">
    ${sectionHeader('commits', 'Recent Commits', undefined, extra)}
    ${body}
  </section>`;
}

function renderScroll(): void {
  if (!snapshot) {
    scrollEl.innerHTML = '';
    return;
  }
  if (!snapshot.available) {
    scrollEl.innerHTML = `<section class="card unavailable">
      <div class="unavailable-title">Git History</div>
      <div class="unavailable-text">${esc(
        snapshot.error || 'Open a folder inside a Git repository.'
      )}</div>
    </section>`;
    return;
  }
  scrollEl.innerHTML = [
    blameCardHtml(),
    exploreHtml(),
    changesHtml(),
    syncHtml(),
    branchesHtml(),
    tagsHtml(),
    commitsHtml(),
  ].join('');
  updateCommitButton();
}

function render(): void {
  const scrollTop = scrollEl.scrollTop;
  const active = document.activeElement as HTMLElement | null;
  const activeId = active?.id ?? null;
  const selectionStart =
    active && activeId && 'selectionStart' in active
      ? (active as HTMLTextAreaElement).selectionStart
      : null;
  const selectionEnd =
    active && activeId && 'selectionEnd' in active
      ? (active as HTMLTextAreaElement).selectionEnd
      : null;
  renderHeader();
  renderScroll();
  scrollEl.scrollTop = scrollTop;
  if (activeId) {
    const restored = document.getElementById(activeId);
    if (restored) {
      restored.focus();
      if (
        restored instanceof HTMLTextAreaElement &&
        selectionStart !== null &&
        selectionEnd !== null
      ) {
        try {
          restored.setSelectionRange(selectionStart, selectionEnd);
        } catch {
          // ignore
        }
      }
    }
  }
}

function updateCommitButton(): void {
  const button = scrollEl.querySelector<HTMLButtonElement>('[data-action="commit-submit"]');
  if (!button) {
    return;
  }
  const clean = !snapshot?.available || !snapshot.status || snapshot.status.clean;
  button.disabled = clean || !draftMessage.trim();
  const stageAll = snapshot?.status
    ? snapshot.status.stagedCount === 0 && !snapshot.status.clean
    : false;
  button.dataset.stageAll = stageAll ? 'true' : 'false';
  button.textContent = stageAll ? 'Stage All & Commit' : 'Commit';
}

function handleAction(el: HTMLElement): void {
  const action = el.dataset.action;
  switch (action) {
    case 'refresh':
      post({ type: 'refresh' });
      return;
    case 'toggle-blame':
      post({ type: 'toggleInlineBlame' });
      return;
    case 'toggle-section': {
      const id = el.dataset.section;
      if (id) {
        collapsed[id] = !collapsed[id];
        renderGettingFocus(el);
      }
      return;
    }
    case 'view': {
      const view = el.dataset.view as
        | 'history'
        | 'fileHistory'
        | 'lineHistory'
        | 'authorHistory'
        | 'compareBranches'
        | 'compareCommits'
        | 'compareFiles'
        | undefined;
      if (view) {
        post({ type: 'view', view });
      }
      return;
    }
    case 'command': {
      const command = el.dataset.command;
      if (command) {
        post({ type: 'command', command });
      }
      return;
    }
    case 'commit-open': {
      const hash = el.dataset.hash;
      if (hash) {
        post({ type: 'commit', hash });
      }
      return;
    }
    case 'open-file': {
      const file = el.dataset.file;
      if (file) {
        post({ type: 'openFile', file });
      }
      return;
    }
    case 'stage': {
      const file = el.dataset.file;
      if (file) {
        post({ type: 'stage', file });
      }
      return;
    }
    case 'unstage': {
      const file = el.dataset.file;
      if (file) {
        post({ type: 'unstage', file });
      }
      return;
    }
    case 'discard': {
      const file = el.dataset.file;
      if (file) {
        post({ type: 'discard', file, untracked: el.dataset.untracked === 'true' });
      }
      return;
    }
    case 'discard-all':
      post({ type: 'discardAll' });
      return;
    case 'stage-all':
      post({ type: 'stageAll' });
      return;
    case 'unstage-all':
      post({ type: 'unstageAll' });
      return;
    case 'commit-submit': {
      const input = document.getElementById('commit-message') as HTMLTextAreaElement | null;
      const message = (input?.value ?? draftMessage).trim();
      if (!message) {
        showToast('error', 'Commit message is required');
        return;
      }
      draftMessage = message;
      post({
        type: 'commitChanges',
        message,
        stageAll: el.dataset.stageAll === 'true',
      });
      return;
    }
    case 'sync': {
      const syncAction = el.dataset.sync as 'fetch' | 'pull' | 'push' | undefined;
      if (syncAction) {
        post({ type: 'sync', action: syncAction });
      }
      return;
    }
    case 'checkout': {
      const branch = el.dataset.branch;
      if (branch) {
        post({ type: 'checkout', branch });
      }
      return;
    }
  }
}

function renderGettingFocus(el: HTMLElement): void {
  const section = el.dataset.section;
  render();
  if (section) {
    const next = scrollEl.querySelector<HTMLElement>(
      `[data-action="toggle-section"][data-section="${section}"]`
    );
    next?.focus();
  }
}

root.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  if (!target) {
    return;
  }
  const actionEl = target.closest<HTMLElement>('[data-action]');
  if (actionEl) {
    handleAction(actionEl);
  }
});

root.addEventListener('input', (event) => {
  const target = event.target as HTMLTextAreaElement | null;
  if (target && target.id === 'commit-message') {
    draftMessage = target.value;
    updateCommitButton();
  }
});

root.addEventListener('keydown', (event) => {
  const target = event.target as HTMLElement | null;
  if (
    target &&
    target.id === 'commit-message' &&
    event instanceof KeyboardEvent &&
    event.key === 'Enter' &&
    (event.ctrlKey || event.metaKey)
  ) {
    event.preventDefault();
    const button = scrollEl.querySelector<HTMLButtonElement>('[data-action="commit-submit"]');
    if (button && !button.disabled) {
      handleAction(button);
    }
  }
});

root.addEventListener(
  'error',
  (event) => {
    const target = event.target as HTMLElement | null;
    if (target && target.classList && target.classList.contains('avatar')) {
      target.classList.add('avatar-failed');
    }
  },
  true
);

window.addEventListener('message', (event: MessageEvent<SidebarHostMessage>) => {
  const message = event.data;
  if (!message || typeof message !== 'object') {
    return;
  }
  if (message.type === 'snapshot') {
    snapshot = message.snapshot;
    render();
    return;
  }
  if (message.type === 'toast') {
    showToast(message.kind === 'error' ? 'error' : 'info', message.message);
    return;
  }
  if (message.type === 'committed') {
    draftMessage = '';
    const input = document.getElementById('commit-message') as HTMLTextAreaElement | null;
    if (input) {
      input.value = '';
    }
    updateCommitButton();
  }
});

render();
post({ type: 'ready' });
