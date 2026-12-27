export type HistoryMode = 'log' | 'file' | 'line' | 'author' | 'compare';

export type RefType = 'head' | 'branch' | 'remote' | 'tag' | 'other';

export interface RefInfo {
  name: string;
  type: RefType;
}

export interface CommitInfo {
  hash: string;
  shortHash: string;
  parents: string[];
  author: string;
  authorEmail: string;
  authorDate: string;
  committer: string;
  committerEmail: string;
  commitDate: string;
  refs: RefInfo[];
  subject: string;
  body: string;
  avatarUrl?: string;
}

export interface FileChange {
  path: string;
  oldPath?: string;
  additions: number | null;
  deletions: number | null;
  status?: string;
}

export interface CommitDetails {
  commit: CommitInfo;
  files: FileChange[];
}

export interface BlameInfo {
  hash: string;
  shortHash: string;
  author: string;
  email: string;
  date: string;
  summary: string;
  line: number;
  originalLine: number;
  originalFile: string;
  avatarUrl?: string;
}

export interface ComparePayload {
  left: string;
  right: string;
  files: FileChange[];
  commits: CommitInfo[];
}

export interface HistoryPayload {
  mode: HistoryMode;
  title: string;
  commits: CommitInfo[];
  truncated: boolean;
  allBranches: boolean;
  file?: string;
  absoluteFile?: string;
  line?: number;
  author?: string;
  blame?: BlameInfo;
  comparison?: ComparePayload;
  repoRoot: string;
  repoName: string;
  currentBranch: string;
  showAvatars: boolean;
  maxEntries: number;
  focusHash?: string;
}

export type GitAction =
  | 'cherryPick'
  | 'revert'
  | 'resetSoft'
  | 'resetHard'
  | 'createBranch'
  | 'createTag'
  | 'merge'
  | 'rebase'
  | 'checkout';

export type HostMessage =
  | { type: 'data'; payload: HistoryPayload }
  | { type: 'details'; hash: string; details?: CommitDetails; error?: string }
  | {
      type: 'diff';
      requestId: number;
      file: string;
      leftLabel: string;
      rightLabel: string;
      diff?: string;
      error?: string;
    }
  | { type: 'toast'; kind: 'info' | 'error'; message: string };

export type WebviewMessage =
  | { type: 'ready' }
  | { type: 'refresh' }
  | { type: 'selectCommit'; hash: string }
  | { type: 'showFileDiff'; hash: string; file: string; requestId: number }
  | { type: 'showDiff'; left: string; right: string; file: string; requestId: number }
  | { type: 'openFileAtCommit'; hash: string; file: string }
  | { type: 'action'; action: GitAction; hash?: string; arg?: string }
  | { type: 'compare'; kind: 'branches' | 'commits' | 'files' }
  | { type: 'swapCompare' }
  | { type: 'view'; view: 'log' | 'file' | 'author'; file?: string; author?: string }
  | { type: 'setAllBranches'; value: boolean };

export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
export const WORKTREE = 'WORKTREE';

export interface BranchInfo {
  name: string;
  shortName: string;
  hash: string;
  date: string;
  subject: string;
  kind: 'local' | 'remote';
  current: boolean;
}

export interface TagInfo {
  name: string;
  hash: string;
  date: string;
  subject: string;
}

export interface WorkingTreeFile {
  path: string;
  oldPath?: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
  unstaged: boolean;
  untracked: boolean;
  unmerged: boolean;
  additions: number | null;
  deletions: number | null;
}

export interface RepoStatus {
  branch: string;
  detached: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
  files: WorkingTreeFile[];
  stagedCount: number;
  unstagedCount: number;
  untrackedCount: number;
  clean: boolean;
}

export interface BlameLineInfo {
  file: string;
  absoluteFile: string;
  line: number;
  blame: BlameInfo | null;
  uncommitted: boolean;
  text: string;
}

export interface SidebarSnapshot {
  available: boolean;
  repoRoot?: string;
  repoName?: string;
  status?: RepoStatus;
  commits: CommitInfo[];
  branches: BranchInfo[];
  tags: TagInfo[];
  remotes: string[];
  inlineBlame: boolean;
  currentLine?: BlameLineInfo | null;
  error?: string;
  generatedAt: number;
}

export type SidebarMessage =
  | { type: 'ready' }
  | { type: 'refresh' }
  | {
      type: 'view';
      view:
        | 'history'
        | 'fileHistory'
        | 'lineHistory'
        | 'authorHistory'
        | 'compareBranches'
        | 'compareCommits'
        | 'compareFiles';
    }
  | { type: 'commit'; hash: string }
  | { type: 'stage'; file: string }
  | { type: 'unstage'; file: string }
  | { type: 'discard'; file: string; untracked?: boolean }
  | { type: 'discardAll' }
  | { type: 'stageAll' }
  | { type: 'unstageAll' }
  | { type: 'commitChanges'; message: string; stageAll?: boolean }
  | { type: 'checkout'; branch: string }
  | { type: 'command'; command: string }
  | { type: 'sync'; action: 'fetch' | 'pull' | 'push' }
  | { type: 'toggleInlineBlame' }
  | { type: 'openFile'; file: string };

export type SidebarHostMessage =
  | { type: 'snapshot'; snapshot: SidebarSnapshot }
  | { type: 'toast'; kind: 'info' | 'error'; message: string }
  | { type: 'committed' };
