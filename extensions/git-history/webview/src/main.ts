import type {
  BlameInfo,
  CommitDetails,
  CommitInfo,
  FileChange,
  GitAction,
  HistoryPayload,
  HostMessage,
  WebviewMessage,
} from '../../shared/types';
import { EMPTY_TREE, WORKTREE } from '../../shared/types';

declare function acquireVsCodeApi(): { postMessage(message: unknown): void };

const vscode = acquireVsCodeApi();

const ROW = 54;
const LANE = 14;
const PALETTE = [
  '#4fc1ff',
  '#c586c0',
  '#dcdcaa',
  '#4ec9b0',
  '#ce9178',
  '#569cd6',
  '#b5cea8',
  '#d7ba7d',
];

interface DiffState {
  requestId: number;
  file: string;
  leftLabel: string;
  rightLabel: string;
  loading: boolean;
  diff?: string;
  error?: string;
}

interface GraphEdge {
  fromRow: number;
  toRow: number;
  fromLane: number;
  toLane: number;
}

interface GraphLayout {
  lanes: number[];
  edges: GraphEdge[];
  width: number;
  height: number;
}

let payload: HistoryPayload | null = null;
let selectedHash: string | null = null;
let details: CommitDetails | null = null;
let detailsError: string | null = null;
let detailsLoading = false;
let detailsRequestHash: string | null = null;
let diffState: DiffState | null = null;
let diffRequestId = 0;
let filterText = '';
let toastTimer: number | undefined;

const root = document.getElementById('root') as HTMLElement;
root.innerHTML = `
<div class="app">
  <header class="toolbar" id="toolbar"></header>
  <div class="main">
    <section class="left" id="left">
      <div class="list-scroll" id="list-scroll">
        <div class="commit-list" id="list"></div>
      </div>
    </section>
    <section class="right" id="right"></section>
  </div>
  <div class="toast-container" id="toasts"></div>
</div>`;

const toolbar = document.getElementById('toolbar') as HTMLElement;
const list = document.getElementById('list') as HTMLElement;
const right = document.getElementById('right') as HTMLElement;
const toasts = document.getElementById('toasts') as HTMLElement;

function post(message: WebviewMessage): void {
  vscode.postMessage(message);
}

function esc(value: string | undefined | null): string {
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

function shortRef(ref: string): string {
  if (ref === WORKTREE) {
    return 'Working Tree';
  }
  if (ref === EMPTY_TREE) {
    return '∅';
  }
  if (/^[0-9a-f]{40}$/i.test(ref)) {
    return ref.slice(0, 7);
  }
  return ref;
}

function baseName(file: string): string {
  const parts = file.split('/');
  return parts[parts.length - 1] || file;
}

function formatDate(iso: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  const pad = (value: number) => String(value).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(
    date.getHours()
  )}:${pad(date.getMinutes())}`;
}

function formatFullDate(iso: string): string {
  if (!iso) {
    return '';
  }
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) {
    return iso;
  }
  return date.toLocaleString();
}

function initials(name: string, email: string): string {
  const source = (name || email || '?').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length === 0) {
    return '?';
  }
  if (parts.length === 1) {
    return parts[0].slice(0, 2).toUpperCase();
  }
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

function avatarHtml(name: string, email: string, url: string | undefined): string {
  const title = email ? `${name} <${email}>` : name;
  const image = url
    ? `<img class="avatar" src="${esc(url)}" alt="" loading="lazy">`
    : '';
  return `<span class="avatar-wrap" title="${esc(title)}">${image}<span class="avatar-initials">${esc(
    initials(name, email)
  )}</span></span>`;
}

function statusChar(status: string | undefined): string {
  return status && status.length > 0 ? status.charAt(0).toUpperCase() : 'M';
}

function refsHtml(commit: CommitInfo): string {
  const refs = commit.refs || [];
  if (refs.length === 0) {
    return '';
  }
  const shown = refs.slice(0, 2);
  const hidden = refs.length - shown.length;
  const badges = shown
    .map(
      (ref) =>
        `<span class="ref ref-${esc(ref.type)}" title="${esc(ref.name)}">${esc(ref.name)}</span>`
    )
    .join('');
  return `<span class="refs">${badges}${
    hidden > 0 ? `<span class="ref ref-more" title="${esc(
      refs
        .slice(2)
        .map((ref) => ref.name)
        .join(', ')
    )}">+${hidden}</span>` : ''
  }</span>`;
}

function visibleCommits(): CommitInfo[] {
  if (!payload) {
    return [];
  }
  const needle = filterText.trim().toLowerCase();
  if (!needle) {
    return payload.commits;
  }
  return payload.commits.filter((commit) => {
    return (
      commit.subject.toLowerCase().includes(needle) ||
      commit.author.toLowerCase().includes(needle) ||
      commit.authorEmail.toLowerCase().includes(needle) ||
      commit.hash.includes(needle) ||
      commit.shortHash.includes(needle) ||
      commit.refs.some((ref) => ref.name.toLowerCase().includes(needle)) ||
      commit.body.toLowerCase().includes(needle)
    );
  });
}

function visibleFiles(files: FileChange[]): FileChange[] {
  const needle = filterText.trim().toLowerCase();
  if (!needle) {
    return files;
  }
  return files.filter(
    (file) =>
      file.path.toLowerCase().includes(needle) ||
      (file.oldPath || '').toLowerCase().includes(needle)
  );
}

function computeGraph(commits: CommitInfo[]): GraphLayout {
  const active: (string | null)[] = [];
  const lanes: number[] = new Array(commits.length).fill(0);
  const rowOf = new Map<string, number>();
  let maxLane = 0;

  commits.forEach((commit, row) => {
    let lane = active.indexOf(commit.hash);
    if (lane === -1) {
      lane = active.indexOf(null);
      if (lane === -1) {
        lane = active.length;
        active.push(null);
      }
    }
    active[lane] = null;
    lanes[row] = lane;
    maxLane = Math.max(maxLane, lane);
    rowOf.set(commit.hash, row);
    commit.parents.forEach((parent, index) => {
      if (active.includes(parent)) {
        return;
      }
      if (index === 0) {
        active[lane] = parent;
      } else {
        let slot = active.indexOf(null);
        if (slot === -1) {
          slot = active.length;
          active.push(null);
        }
        active[slot] = parent;
      }
    });
  });

  const edges: GraphEdge[] = [];
  commits.forEach((commit, row) => {
    commit.parents.forEach((parent) => {
      const target = rowOf.get(parent);
      if (target === undefined) {
        edges.push({ fromRow: row, toRow: -1, fromLane: lanes[row], toLane: lanes[row] });
      } else {
        edges.push({
          fromRow: row,
          toRow: target,
          fromLane: lanes[row],
          toLane: lanes[target],
        });
      }
    });
  });

  return {
    lanes,
    edges,
    width: Math.max(1, maxLane + 1) * LANE + 8,
    height: commits.length * ROW,
  };
}

function graphSvg(commits: CommitInfo[], layout: GraphLayout): string {
  const parts: string[] = [];
  for (const edge of layout.edges) {
    const x1 = edge.fromLane * LANE + LANE / 2 + 4;
    const y1 = edge.fromRow * ROW + ROW / 2;
    const color = PALETTE[edge.fromLane % PALETTE.length];
    let path: string;
    if (edge.toRow === -1) {
      path = `M ${x1} ${y1} L ${x1} ${y1 + ROW / 2}`;
    } else {
      const x2 = edge.toLane * LANE + LANE / 2 + 4;
      const y2 = edge.toRow * ROW + ROW / 2;
      if (Math.abs(x1 - x2) < 0.5) {
        path = `M ${x1} ${y1} L ${x2} ${y2}`;
      } else {
        const mid = (y1 + y2) / 2;
        path = `M ${x1} ${y1} C ${x1} ${mid}, ${x2} ${mid}, ${x2} ${y2}`;
      }
    }
    parts.push(
      `<path d="${path}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" opacity="0.85"/>`
    );
  }
  commits.forEach((commit, row) => {
    const x = layout.lanes[row] * LANE + LANE / 2 + 4;
    const y = row * ROW + ROW / 2;
    const color = PALETTE[layout.lanes[row] % PALETTE.length];
    const merge = commit.parents.length > 1;
    parts.push(
      `<circle cx="${x}" cy="${y}" r="${merge ? 4.6 : 3.6}" fill="${
        merge ? 'var(--vscode-editor-background, #1e1e1e)' : color
      }" stroke="${color}" stroke-width="1.8"/>`
    );
  });
  return `<svg class="graph-svg" width="${layout.width}" height="${layout.height}" viewBox="0 0 ${layout.width} ${layout.height}" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">${parts.join(
    ''
  )}</svg>`;
}

function renderToolbar(): void {
  if (!payload) {
    toolbar.innerHTML = '';
    return;
  }
  const controls: string[] = [];
  if (payload.mode === 'log' || payload.mode === 'author') {
    controls.push(
      `<label class="toggle"><input type="checkbox" id="all-branches" ${
        payload.allBranches ? 'checked' : ''
      }> All branches</label>`
    );
  }
  controls.push(
    `<input id="filter" class="search-input" type="search" placeholder="${
      payload.mode === 'compare' ? 'Filter files...' : 'Filter commits...'
    }" value="${esc(filterText)}">`
  );
  controls.push(
    `<button class="btn secondary" data-action="compare-branches" title="Compare two branches">Compare Branches</button>`,
    `<button class="btn secondary" data-action="compare-commits" title="Compare two commits">Compare Commits</button>`,
    `<button class="btn secondary" data-action="refresh" title="Refresh history">Refresh</button>`
  );
  if (payload.mode !== 'log') {
    controls.push(
      `<button class="btn secondary" data-action="back-log" title="Back to history">History</button>`
    );
  }

  let chip = '';
  if (payload.mode === 'file' && payload.file) {
    chip = `<span class="chip" title="${esc(payload.file)}">${esc(baseName(payload.file))}</span>`;
  } else if (payload.mode === 'line' && payload.file) {
    chip = `<span class="chip" title="${esc(payload.file)}">${esc(baseName(payload.file))}:${
      payload.line ?? ''
    }</span>`;
  } else if (payload.mode === 'author' && payload.author) {
    chip = `<span class="chip" title="${esc(payload.author)}">${esc(payload.author)}</span>`;
  } else if (payload.mode === 'compare' && payload.comparison) {
    chip = `<span class="chip">${esc(shortRef(payload.comparison.left))} ↔ ${esc(
      shortRef(payload.comparison.right)
    )}</span>`;
  }

  toolbar.innerHTML = `
    <div class="title-block">
      <div class="title-main">${esc(payload.title)}</div>
      <div class="title-sub">${esc(payload.repoName)} · ${esc(payload.currentBranch)}</div>
    </div>
    ${chip}
    <div class="toolbar-spacer"></div>
    <div class="toolbar-controls">${controls.join('')}</div>`;
}

function commitRowHtml(commit: CommitInfo, graphWidth: number): string {
  const selected = commit.hash === selectedHash ? ' selected' : '';
  const showAvatar = payload?.showAvatars !== false;
  const avatar = showAvatar ? avatarHtml(commit.author, commit.authorEmail, commit.avatarUrl) : '';
  return `<div class="commit-row${selected}" data-hash="${esc(commit.hash)}" style="height:${ROW}px">
    <div class="row-spacer" style="width:${graphWidth}px;flex:0 0 ${graphWidth}px"></div>
    <div class="commit-content">
      <div class="commit-top">
        ${avatar}
        <span class="commit-subject">${esc(commit.subject || '(no subject)')}</span>
        ${refsHtml(commit)}
      </div>
      <div class="commit-meta">
        <span class="hash-short">${esc(commit.shortHash)}</span>
        <span>·</span>
        <span class="author-name">${esc(commit.author)}</span>
        <span>·</span>
        <span class="commit-date" title="${esc(formatFullDate(commit.authorDate))}">${esc(
    formatDate(commit.authorDate)
  )}</span>
      </div>
    </div>
  </div>`;
}

function renderList(): void {
  if (!payload) {
    list.innerHTML = '';
    return;
  }
  const commits = visibleCommits();
  if (commits.length === 0) {
    list.style.minHeight = '';
    list.innerHTML = `<div class="empty">${
      filterText.trim() ? 'No commits match the current filter.' : 'No commits found.'
    }</div>`;
    return;
  }
  const layout = computeGraph(commits);
  const rows = commits.map((commit) => commitRowHtml(commit, layout.width)).join('');
  list.innerHTML = `${rows}${graphSvg(commits, layout)}`;
  list.style.minHeight = `${commits.length * ROW}px`;
}

function updateSelection(): void {
  for (const row of Array.from(list.querySelectorAll<HTMLElement>('.commit-row'))) {
    row.classList.toggle('selected', row.dataset.hash === selectedHash);
  }
}

function renderBlameCard(blame: BlameInfo): string {
  return `<div class="card blame-card">
    ${avatarHtml(blame.author, blame.email, blame.avatarUrl)}
    <div class="blame-info">
      <div class="blame-title">Line ${blame.line} · <code>${esc(blame.shortHash)}</code> · ${esc(
    blame.author
  )} · ${esc(formatDate(blame.date))}</div>
      <div class="blame-summary">${esc(blame.summary)}</div>
    </div>
  </div>`;
}

function fileRowHtml(
  file: FileChange,
  kind: 'commit' | 'compare'
): string {
  const status = statusChar(file.status);
  const add = file.additions === null ? '?' : file.additions;
  const del = file.deletions === null ? '?' : file.deletions;
  const action = kind === 'commit' ? 'file-diff' : 'compare-file-diff';
  const buttons =
    kind === 'commit'
      ? `<button class="btn tiny" data-action="open-file" data-file="${esc(
          file.path
        )}" title="Open this file at the selected commit">Open</button>
        <button class="btn tiny" data-action="file-worktree" data-file="${esc(
          file.path
        )}" title="Diff this file against the working tree">vs WT</button>`
      : '';
  return `<div class="file-row" data-action="${action}" data-file="${esc(file.path)}">
    <span class="status-badge status-${esc(status)}" title="${esc(file.status || 'M')}">${esc(
    status
  )}</span>
    <span class="file-path" title="${esc(file.path)}">${esc(file.path)}${
    file.oldPath ? `<span class="renamed"> ← ${esc(file.oldPath)}</span>` : ''
  }</span>
    <span class="file-stats"><span class="add">+${esc(String(add))}</span> <span class="del">-${esc(
    String(del)
  )}</span></span>
    ${buttons}
  </div>`;
}

function renderCommitDetails(commitDetails: CommitDetails): string {
  const commit = commitDetails.commit;
  const files = visibleFiles(commitDetails.files);
  const totalAdd = commitDetails.files.reduce((sum, file) => sum + (file.additions ?? 0), 0);
  const totalDel = commitDetails.files.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
  const showAvatar = payload?.showAvatars !== false;
  const backButton =
    payload?.mode === 'compare'
      ? `<button class="btn secondary" data-action="back-compare">← Comparison</button>`
      : '';
  const refs = commit.refs.length
    ? commit.refs
        .map(
          (ref) =>
            `<span class="ref ref-${esc(ref.type)}">${esc(ref.name)}</span>`
        )
        .join(' ')
    : '<span class="muted">—</span>';
  const parents = commit.parents.length
    ? commit.parents
        .map(
          (parent) =>
            `<button class="parent-chip" data-action="select-commit" data-hash="${esc(
              parent
            )}" title="Select parent commit ${esc(parent)}">${esc(parent.slice(0, 7))}</button>`
        )
        .join(' ')
    : '<span class="muted">— (root commit)</span>';
  const committerDifferent =
    commit.committer !== commit.author || commit.committerEmail !== commit.authorEmail;
  const filesHtml = files.length
    ? files.map((file) => fileRowHtml(file, 'commit')).join('')
    : `<div class="empty">${
        commitDetails.files.length ? 'No files match the filter.' : 'No file changes.'
      }</div>`;
  return `${backButton}
  <div class="card">
    <div class="detail-title">${esc(commit.subject || '(no subject)')}</div>
    ${
      commit.body
        ? `<pre class="commit-body">${esc(commit.body)}</pre>`
        : ''
    }
    <div class="meta-grid">
      <span class="meta-label">Commit</span>
      <span class="meta-value"><code>${esc(commit.hash)}</code>
        <button class="btn tiny" data-action="copy" data-text="${esc(commit.hash)}">Copy</button>
      </span>
      <span class="meta-label">Author</span>
      <span class="meta-value">${
        showAvatar ? avatarHtml(commit.author, commit.authorEmail, commit.avatarUrl) : ''
      } ${esc(commit.author)} <span class="muted">&lt;${esc(commit.authorEmail)}&gt;</span></span>
      <span class="meta-label">Date</span>
      <span class="meta-value" title="${esc(formatFullDate(commit.authorDate))}">${esc(
    formatDate(commit.authorDate)
  )}</span>
      ${
        committerDifferent
          ? `<span class="meta-label">Committer</span>
             <span class="meta-value">${esc(commit.committer)} <span class="muted">&lt;${esc(
              commit.committerEmail
            )}&gt;</span> · ${esc(formatDate(commit.commitDate))}</span>`
          : ''
      }
      <span class="meta-label">Refs</span>
      <span class="meta-value">${refs}</span>
      <span class="meta-label">Parents</span>
      <span class="meta-value">${parents}</span>
    </div>
    <div class="action-bar">
      <button class="btn secondary" data-action="view-author" data-author="${esc(
        commit.author
      )}" title="View history of this author">Author History</button>
      <button class="btn secondary" data-action="commit-action" data-kind="cherryPick" data-hash="${esc(
        commit.hash
      )}">Cherry-pick</button>
      <button class="btn secondary" data-action="commit-action" data-kind="revert" data-hash="${esc(
        commit.hash
      )}">Revert</button>
      <button class="btn secondary" data-action="commit-action" data-kind="resetSoft" data-hash="${esc(
        commit.hash
      )}">Reset --soft</button>
      <button class="btn danger" data-action="commit-action" data-kind="resetHard" data-hash="${esc(
        commit.hash
      )}">Reset --hard</button>
      <button class="btn secondary" data-action="commit-action" data-kind="createBranch" data-hash="${esc(
        commit.hash
      )}">Create Branch</button>
      <button class="btn secondary" data-action="commit-action" data-kind="createTag" data-hash="${esc(
        commit.hash
      )}">Create Tag</button>
    </div>
  </div>
  <div class="section-title">Files changed (${commitDetails.files.length})
    <span class="stats"><span class="add">+${totalAdd}</span> <span class="del">-${totalDel}</span></span>
  </div>
  <div class="file-list">${filesHtml}</div>`;
}

function renderCompareSummary(): string {
  const comparison = payload?.comparison;
  if (!payload || !comparison) {
    return `<div class="empty">Nothing to compare.</div>`;
  }
  const files = visibleFiles(comparison.files);
  const totalAdd = comparison.files.reduce((sum, file) => sum + (file.additions ?? 0), 0);
  const totalDel = comparison.files.reduce((sum, file) => sum + (file.deletions ?? 0), 0);
  const filesHtml = files.length
    ? files.map((file) => fileRowHtml(file, 'compare')).join('')
    : `<div class="empty">${
        comparison.files.length ? 'No files match the filter.' : 'No differences between the selected refs.'
      }</div>`;
  return `<div class="card">
    <div class="compare-head">
      <div class="compare-side"><span class="meta-label">Base</span> <code>${esc(
        comparison.left
      )}</code></div>
      <button class="btn secondary" data-action="compare-swap" title="Swap base and target">⇅ Swap</button>
      <div class="compare-side"><span class="meta-label">Target</span> <code>${esc(
        comparison.right
      )}</code></div>
    </div>
    <div class="muted">${comparison.files.length} file${
    comparison.files.length === 1 ? '' : 's'
  } changed · ${comparison.commits.length} commit${
    comparison.commits.length === 1 ? '' : 's'
  } in target not in base</div>
  </div>
  <div class="section-title">Files changed (${comparison.files.length})
    <span class="stats"><span class="add">+${totalAdd}</span> <span class="del">-${totalDel}</span></span>
  </div>
  <div class="file-list">${filesHtml}</div>
  <div class="hint">Click a file to view its diff. Click a commit on the left to inspect it.</div>`;
}

function renderDiffLines(diff: string): string {
  if (!diff.trim()) {
    return `<div class="empty">No changes in this file.</div>`;
  }
  const lines = diff.split('\n');
  const out: string[] = [];
  for (const line of lines) {
    let cls = 'ctx';
    let sign = ' ';
    let text = line;
    if (line.startsWith('@@')) {
      cls = 'hunk';
      sign = '';
      text = line;
    } else if (line.startsWith('diff --git ')) {
      cls = 'meta';
      sign = '';
      text = line.replace(/^diff --git /, '');
    } else if (line.startsWith('--- ') || line.startsWith('+++ ')) {
      cls = 'meta';
      sign = '';
      text = line;
    } else if (
      line.startsWith('index ') ||
      line.startsWith('new file') ||
      line.startsWith('deleted file') ||
      line.startsWith('old mode') ||
      line.startsWith('new mode') ||
      line.startsWith('similarity ') ||
      line.startsWith('rename ') ||
      line.startsWith('Binary files ')
    ) {
      cls = 'meta';
      sign = '';
      text = line;
    } else if (line.startsWith('+')) {
      cls = 'add';
      sign = '+';
      text = line.slice(1);
    } else if (line.startsWith('-')) {
      cls = 'del';
      sign = '-';
      text = line.slice(1);
    } else if (line.startsWith('\\')) {
      cls = 'meta';
      sign = '';
      text = line;
    } else if (line.startsWith(' ')) {
      cls = 'ctx';
      sign = ' ';
      text = line.slice(1);
    }
    out.push(
      `<div class="diff-line ${cls}"><span class="diff-sign">${esc(sign)}</span><span class="diff-text">${esc(
        text
      )}</span></div>`
    );
  }
  return out.join('');
}

function renderDiffView(state: DiffState): string {
  const body = state.loading
    ? `<div class="empty">Loading diff…</div>`
    : state.error
    ? `<div class="error-box">${esc(state.error)}</div>`
    : renderDiffLines(state.diff || '');
  return `<div class="diff-header">
    <button class="btn secondary" data-action="close-diff">← Back</button>
    <span class="diff-file" title="${esc(state.file)}">${esc(state.file)}</span>
    <span class="diff-refs">${esc(state.leftLabel)} → ${esc(state.rightLabel)}</span>
  </div>
  <div class="diff-view">${body}</div>`;
}

function renderRight(): void {
  if (!payload) {
    right.innerHTML = `<div class="empty">Loading…</div>`;
    return;
  }
  const parts: string[] = [];
  const banner =
    payload.mode === 'line' && payload.blame && !diffState
      ? renderBlameCard(payload.blame)
      : '';
  if (diffState) {
    parts.push(banner);
    parts.push(renderDiffView(diffState));
    right.innerHTML = parts.join('');
    return;
  }
  if (selectedHash) {
    parts.push(banner);
    if (detailsLoading) {
      parts.push(`<div class="empty">Loading commit details…</div>`);
    } else if (detailsError) {
      parts.push(`<div class="error-box">${esc(detailsError)}</div>`);
    } else if (details) {
      parts.push(renderCommitDetails(details));
    } else {
      parts.push(`<div class="empty">Loading commit details…</div>`);
    }
    right.innerHTML = parts.join('');
    return;
  }
  if (payload.mode === 'compare') {
    right.innerHTML = renderCompareSummary();
    return;
  }
  parts.push(banner);
  parts.push(`<div class="empty">Select a commit to view its details.</div>`);
  right.innerHTML = parts.join('');
}

function selectCommit(hash: string): void {
  selectedHash = hash;
  details = null;
  detailsError = null;
  detailsLoading = true;
  detailsRequestHash = hash;
  diffState = null;
  updateSelection();
  renderRight();
  post({ type: 'selectCommit', hash });
  const row = list.querySelector<HTMLElement>('.commit-row.selected');
  if (row && typeof row.scrollIntoView === 'function') {
    row.scrollIntoView({ block: 'nearest' });
  }
}

function clearDetailsForCompare(): void {
  selectedHash = null;
  details = null;
  detailsError = null;
  detailsLoading = false;
  detailsRequestHash = null;
  diffState = null;
  updateSelection();
  renderRight();
}

function showToast(kind: 'info' | 'error', message: string): void {
  const item = document.createElement('div');
  item.className = `toast toast-${kind}`;
  item.textContent = message;
  toasts.appendChild(item);
  if (toastTimer !== undefined) {
    window.clearTimeout(toastTimer);
  }
  toastTimer = window.setTimeout(() => {
    item.classList.add('toast-hide');
    window.setTimeout(() => item.remove(), 250);
  }, 4500);
}

function requestCommitFileDiff(hash: string, file: string): void {
  const requestId = ++diffRequestId;
  diffState = {
    requestId,
    file,
    leftLabel: `${hash.slice(0, 7)}^`,
    rightLabel: hash.slice(0, 7),
    loading: true,
  };
  renderRight();
  post({ type: 'showFileDiff', hash, file, requestId });
}

function requestCompareDiff(left: string, right: string, file: string): void {
  const requestId = ++diffRequestId;
  diffState = {
    requestId,
    file,
    leftLabel: shortRef(left),
    rightLabel: shortRef(right),
    loading: true,
  };
  renderRight();
  post({ type: 'showDiff', left, right, file, requestId });
}

function requestWorkingTreeDiff(hash: string, file: string): void {
  const requestId = ++diffRequestId;
  diffState = {
    requestId,
    file,
    leftLabel: hash.slice(0, 7),
    rightLabel: 'Working Tree',
    loading: true,
  };
  renderRight();
  post({ type: 'showDiff', left: hash, right: WORKTREE, file, requestId });
}

function handleActionElement(el: HTMLElement): void {
  const action = el.dataset.action;
  switch (action) {
    case 'refresh':
      post({ type: 'refresh' });
      return;
    case 'compare-branches':
      post({ type: 'compare', kind: 'branches' });
      return;
    case 'compare-commits':
      post({ type: 'compare', kind: 'commits' });
      return;
    case 'back-log':
      post({ type: 'view', view: 'log' });
      return;
    case 'back-compare':
      clearDetailsForCompare();
      return;
    case 'compare-swap':
      post({ type: 'swapCompare' });
      return;
    case 'close-diff':
      diffState = null;
      renderRight();
      return;
    case 'select-commit': {
      const hash = el.dataset.hash;
      if (!hash) {
        return;
      }
      const exists = payload?.commits.some((commit) => commit.hash === hash);
      if (exists) {
        selectCommit(hash);
      } else {
        showToast('info', 'Parent commit is not in the loaded history');
      }
      return;
    }
    case 'view-author': {
      const author = el.dataset.author;
      if (author) {
        post({ type: 'view', view: 'author', author });
      }
      return;
    }
    case 'copy': {
      const text = el.dataset.text || '';
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(
          () => showToast('info', 'Copied to clipboard'),
          () => showToast('error', 'Failed to copy')
        );
      }
      return;
    }
    case 'commit-action': {
      const kind = el.dataset.kind;
      const hash = el.dataset.hash;
      if (kind) {
        post({
          type: 'action',
          action: kind as GitAction,
          hash,
        });
      }
      return;
    }
    case 'file-diff': {
      const file = el.dataset.file;
      const hash = details?.commit.hash;
      if (file && hash) {
        requestCommitFileDiff(hash, file);
      }
      return;
    }
    case 'file-worktree': {
      const file = el.dataset.file;
      const hash = details?.commit.hash;
      if (file && hash) {
        requestWorkingTreeDiff(hash, file);
      }
      return;
    }
    case 'open-file': {
      const file = el.dataset.file;
      const hash = details?.commit.hash;
      if (file && hash) {
        post({ type: 'openFileAtCommit', hash, file });
      }
      return;
    }
    case 'compare-file-diff': {
      const file = el.dataset.file;
      const comparison = payload?.comparison;
      if (file && comparison) {
        requestCompareDiff(comparison.left, comparison.right, file);
      }
      return;
    }
  }
}

root.addEventListener('click', (event) => {
  const target = event.target as HTMLElement | null;
  if (!target) {
    return;
  }
  const actionEl = target.closest<HTMLElement>('[data-action]');
  if (actionEl) {
    handleActionElement(actionEl);
    return;
  }
  const row = target.closest<HTMLElement>('.commit-row');
  if (row && row.dataset.hash) {
    selectCommit(row.dataset.hash);
  }
});

root.addEventListener('input', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && target.id === 'filter') {
    filterText = (target as HTMLInputElement).value;
    renderList();
    if (payload?.mode === 'compare' && !selectedHash) {
      renderRight();
    }
  }
});

root.addEventListener('change', (event) => {
  const target = event.target as HTMLElement | null;
  if (target && target.id === 'all-branches') {
    post({ type: 'setAllBranches', value: (target as HTMLInputElement).checked });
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

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  if (!message || typeof message !== 'object') {
    return;
  }
  switch (message.type) {
    case 'data': {
      const incoming = message.payload;
      if (!incoming) {
        return;
      }
      payload = incoming;
      details = null;
      detailsError = null;
      detailsRequestHash = null;
      detailsLoading = false;
      diffState = null;
      if (incoming.mode === 'compare') {
        selectedHash = null;
      } else {
        const focusHash =
          incoming.focusHash &&
          incoming.commits.some((commit) => commit.hash === incoming.focusHash)
            ? incoming.focusHash
            : null;
        const stillThere =
          selectedHash !== null &&
          incoming.commits.some((commit) => commit.hash === selectedHash);
        if (focusHash) {
          selectedHash = focusHash;
        } else if (!stillThere) {
          selectedHash = incoming.commits.length > 0 ? incoming.commits[0].hash : null;
        }
        if (selectedHash) {
          detailsLoading = true;
          detailsRequestHash = selectedHash;
        }
      }
      renderToolbar();
      renderList();
      renderRight();
      if (selectedHash) {
        post({ type: 'selectCommit', hash: selectedHash });
      }
      return;
    }
    case 'details': {
      if (message.hash !== detailsRequestHash) {
        return;
      }
      detailsLoading = false;
      if (message.error) {
        detailsError = message.error;
        details = null;
      } else {
        detailsError = null;
        details = message.details ?? null;
      }
      if (!diffState) {
        renderRight();
      }
      return;
    }
    case 'diff': {
      if (!diffState) {
        if (message.error) {
          return;
        }
        diffState = {
          requestId: message.requestId,
          file: message.file,
          leftLabel: message.leftLabel,
          rightLabel: message.rightLabel,
          loading: false,
          diff: message.diff,
        };
        renderRight();
        return;
      }
      if (message.requestId !== diffState.requestId) {
        return;
      }
      diffState = {
        requestId: message.requestId,
        file: message.file,
        leftLabel: message.leftLabel,
        rightLabel: message.rightLabel,
        loading: false,
        diff: message.diff,
        error: message.error,
      };
      renderRight();
      return;
    }
    case 'toast': {
      showToast(message.kind, message.message);
      return;
    }
  }
});

post({ type: 'ready' });
