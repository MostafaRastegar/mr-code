import { execFile } from 'node:child_process';
import { createHash } from 'node:crypto';
import * as vscode from 'vscode';
import type {
  BlameInfo,
  BranchInfo,
  CommitDetails,
  CommitInfo,
  ComparePayload,
  FileChange,
  RefInfo,
  RepoStatus,
  TagInfo,
  WorkingTreeFile,
} from '../shared/types';
import { EMPTY_TREE, WORKTREE } from '../shared/types';

export type { BranchInfo, TagInfo } from '../shared/types';

const FIELD = '\x1f';
const RECORD = '\x1e';

const LOG_FORMAT = [
  '%H',
  '%h',
  '%P',
  '%an',
  '%ae',
  '%aI',
  '%cn',
  '%ce',
  '%cI',
  '%D',
  '%s',
  '%b',
].join(FIELD) + RECORD;

export class GitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'GitError';
  }
}

export interface LogOptions {
  limit: number;
  all?: boolean;
  file?: string;
  author?: string;
  range?: string;
}

export interface LogResult {
  commits: CommitInfo[];
  truncated: boolean;
}

function gitBinary(): string {
  const configured = vscode.workspace
    .getConfiguration('git-history')
    .get<string>('gitPath', 'git');
  return configured.trim() || 'git';
}

function gitEnv(): NodeJS.ProcessEnv {
  return {
    ...process.env,
    GIT_PAGER: 'cat',
    GIT_TERMINAL_PROMPT: '0',
    GIT_EDITOR: 'true',
    GIT_SEQUENCE_EDITOR: 'true',
  };
}

export function getWorkspaceRoot(): string | undefined {
  return vscode.workspace.workspaceFolders?.[0]?.uri.fsPath;
}

export async function runGit(cwd: string, args: string[]): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(
      gitBinary(),
      args,
      {
        cwd,
        env: gitEnv(),
        maxBuffer: 64 * 1024 * 1024,
        encoding: 'utf8',
        windowsHide: true,
      },
      (error, stdout, stderr) => {
        if (error) {
          const code = (error as NodeJS.ErrnoException).code;
          if (code === 'ENOENT') {
            reject(new GitError(`Git executable not found: ${gitBinary()}`));
            return;
          }
          const detail = (stderr || error.message || '').trim();
          reject(new GitError(detail || `git ${args[0]} failed`));
          return;
        }
        resolve(stdout);
      }
    );
  });
}

export async function getRepoRoot(cwd: string): Promise<string> {
  try {
    const out = await runGit(cwd, ['rev-parse', '--show-toplevel']);
    return out.trim();
  } catch (error) {
    throw new GitError(
      `Not a git repository: ${error instanceof Error ? error.message : String(error)}`
    );
  }
}

export function toRepoRelative(root: string, absolutePath: string): string {
  const normalizedRoot = root.replace(/\\/g, '/').replace(/\/+$/, '');
  const normalizedFile = absolutePath.replace(/\\/g, '/');
  if (normalizedFile.startsWith(normalizedRoot + '/')) {
    return normalizedFile.slice(normalizedRoot.length + 1);
  }
  const relative = normalizedFile.slice(normalizedRoot.length).replace(/^\/+/, '');
  return relative;
}

function parseRefToken(token: string): RefInfo {
  const value = token.trim();
  if (value === 'HEAD') {
    return { name: 'HEAD', type: 'head' };
  }
  if (value.startsWith('HEAD -> ')) {
    const target = value.slice('HEAD -> '.length);
    if (target.startsWith('refs/remotes/')) {
      return { name: target.slice('refs/remotes/'.length), type: 'remote' };
    }
    if (target.startsWith('refs/heads/')) {
      return { name: target.slice('refs/heads/'.length), type: 'branch' };
    }
    if (target.startsWith('refs/tags/')) {
      return { name: target.slice('refs/tags/'.length), type: 'tag' };
    }
    return { name: target.replace(/^refs\//, ''), type: 'branch' };
  }
  if (value.startsWith('tag: ')) {
    return { name: value.slice('tag: '.length).replace(/^refs\/tags\//, ''), type: 'tag' };
  }
  if (value.startsWith('refs/heads/')) {
    return { name: value.slice('refs/heads/'.length), type: 'branch' };
  }
  if (value.startsWith('refs/remotes/')) {
    return { name: value.slice('refs/remotes/'.length), type: 'remote' };
  }
  if (value.startsWith('refs/tags/')) {
    return { name: value.slice('refs/tags/'.length), type: 'tag' };
  }
  if (value.startsWith('refs/')) {
    return { name: value.replace(/^refs\//, ''), type: 'other' };
  }
  return { name: value, type: 'other' };
}

function parseRefs(decoration: string): RefInfo[] {
  if (!decoration.trim()) {
    return [];
  }
  return decoration
    .split(',')
    .map(parseRefToken)
    .filter(
      (ref) =>
        ref.name.length > 0 &&
        !(ref.type === 'remote' && ref.name.endsWith('/HEAD'))
    );
}

interface RemoteInfo {
  kind: 'github' | 'other';
}

const remoteCache = new Map<string, RemoteInfo>();

async function getRemoteInfo(root: string): Promise<RemoteInfo> {
  const cached = remoteCache.get(root);
  if (cached) {
    return cached;
  }
  let kind: RemoteInfo['kind'] = 'other';
  try {
    const url = (await runGit(root, ['remote', 'get-url', 'origin'])).trim();
    if (/github\.com[:/]/i.test(url)) {
      kind = 'github';
    }
  } catch {
    kind = 'other';
  }
  const info: RemoteInfo = { kind };
  remoteCache.set(root, info);
  return info;
}

function gravatarUrl(email: string): string {
  const hash = createHash('md5').update(email.trim().toLowerCase()).digest('hex');
  return `https://www.gravatar.com/avatar/${hash}?d=identicon&s=80&r=g`;
}

async function avatarUrlFor(root: string, name: string, email: string): Promise<string> {
  const remote = await getRemoteInfo(root);
  if (remote.kind === 'github') {
    const match =
      /^\d+\+([^@]+)@users\.noreply\.github\.com$/i.exec(email.trim()) ||
      /^([^@+]+)@users\.noreply\.github\.com$/i.exec(email.trim());
    if (match) {
      return `https://github.com/${encodeURIComponent(match[1])}.png?size=80`;
    }
  }
  if (email.trim()) {
    return gravatarUrl(email);
  }
  const fallback = name.trim() || 'unknown';
  return `https://www.gravatar.com/avatar/${createHash('md5').update(fallback).digest('hex')}?d=identicon&s=80&r=g`;
}

function parseLogRecord(raw: string): Omit<CommitInfo, 'avatarUrl'> | null {
  const record = raw.replace(/^[\r\n]+/, '').replace(/[\r\n]+$/, '');
  if (!record) {
    return null;
  }
  const parts = record.split(FIELD);
  if (parts.length < 12) {
    return null;
  }
  const [
    hash,
    shortHash,
    parents,
    author,
    authorEmail,
    authorDate,
    committer,
    committerEmail,
    commitDate,
    decoration,
    subject,
  ] = parts;
  const body = parts.slice(11).join(FIELD).trim();
  return {
    hash,
    shortHash,
    parents: parents.trim() ? parents.trim().split(/\s+/) : [],
    author,
    authorEmail,
    authorDate,
    committer,
    committerEmail,
    commitDate,
    refs: parseRefs(decoration),
    subject,
    body,
  };
}

async function attachAvatars(root: string, commits: CommitInfo[]): Promise<CommitInfo[]> {
  const showAvatars = vscode.workspace
    .getConfiguration('git-history')
    .get<boolean>('showAvatars', true);
  if (!showAvatars) {
    return commits;
  }
  return Promise.all(
    commits.map(async (commit) => ({
      ...commit,
      avatarUrl: await avatarUrlFor(root, commit.author, commit.authorEmail),
    }))
  );
}

function parseLogOutput(stdout: string): Omit<CommitInfo, 'avatarUrl'>[] {
  const commits: Omit<CommitInfo, 'avatarUrl'>[] = [];
  for (const raw of stdout.split(RECORD)) {
    const parsed = parseLogRecord(raw);
    if (parsed) {
      commits.push(parsed);
    }
  }
  return commits;
}

export async function getLog(
  root: string,
  options: LogOptions
): Promise<LogResult> {
  const limit = Math.max(1, options.limit);
  const args = [
    'log',
    `--format=${LOG_FORMAT}`,
    '--decorate=full',
    '--date=iso-strict',
    `--max-count=${limit + 1}`,
  ];
  if (options.all && !options.file) {
    args.push('--all');
  }
  if (options.author) {
    args.push('--fixed-strings', '--regexp-ignore-case', `--author=${options.author}`);
  }
  if (options.range) {
    args.push(options.range);
  }
  if (options.file) {
    args.push('--follow');
  }
  if (options.file) {
    args.push('--', options.file);
  }
  const stdout = await runGit(root, args);
  const parsed = parseLogOutput(stdout);
  const truncated = parsed.length > limit;
  const commits = (truncated ? parsed.slice(0, limit) : parsed).map((c) => ({ ...c }));
  return { commits: await attachAvatars(root, commits as CommitInfo[]), truncated };
}

export async function getCommitInfo(root: string, hash: string): Promise<CommitInfo> {
  const stdout = await runGit(root, [
    'show',
    '-s',
    `--format=${LOG_FORMAT}`,
    '--decorate=full',
    '--date=iso-strict',
    hash,
  ]);
  const parsed = parseLogOutput(stdout);
  if (parsed.length === 0) {
    throw new GitError(`Commit not found: ${hash}`);
  }
  const withAvatar = await attachAvatars(root, [{ ...parsed[0] } as CommitInfo]);
  return withAvatar[0];
}

function parseNumstatZ(output: string): FileChange[] {
  const tokens = output.split('\0');
  const files: FileChange[] = [];
  let index = 0;
  while (index < tokens.length) {
    const token = tokens[index++];
    if (!token) {
      continue;
    }
    const parts = token.split('\t');
    if (parts.length < 3) {
      continue;
    }
    const additions = parts[0] === '-' ? null : Number(parts[0]);
    const deletions = parts[1] === '-' ? null : Number(parts[1]);
    const pathPart = parts.slice(2).join('\t');
    if (pathPart === '') {
      const oldPath = tokens[index++] ?? '';
      const newPath = tokens[index++] ?? '';
      files.push({
        path: newPath,
        oldPath,
        additions: Number.isNaN(additions as number) ? null : additions,
        deletions: Number.isNaN(deletions as number) ? null : deletions,
      });
    } else {
      files.push({
        path: pathPart,
        additions: Number.isNaN(additions as number) ? null : additions,
        deletions: Number.isNaN(deletions as number) ? null : deletions,
      });
    }
  }
  return files;
}

function parseNameStatusZ(output: string): Map<string, string> {
  const tokens = output.split('\0');
  const statuses = new Map<string, string>();
  let index = 0;
  while (index < tokens.length) {
    const statusToken = tokens[index++];
    if (!statusToken) {
      continue;
    }
    const code = statusToken.charAt(0);
    if (code === 'R' || code === 'C') {
      index++;
      const newPath = tokens[index++] ?? '';
      if (newPath) {
        statuses.set(newPath, statusToken);
      }
    } else {
      const path = tokens[index++] ?? '';
      if (path) {
        statuses.set(path, statusToken);
      }
    }
  }
  return statuses;
}

function diffBaseArgs(left: string, right: string): string[] {
  if (right === WORKTREE) {
    return [left];
  }
  return [left, right];
}

export async function getDiffFiles(
  root: string,
  left: string,
  right: string
): Promise<FileChange[]> {
  const range = diffBaseArgs(left, right);
  const [numstatOut, statusOut] = await Promise.all([
    runGit(root, ['diff', '--numstat', '-z', '-M', ...range]),
    runGit(root, ['diff', '--name-status', '-z', '-M', ...range]),
  ]);
  const files = parseNumstatZ(numstatOut);
  const statuses = parseNameStatusZ(statusOut);
  return files
    .map((file) => ({
      ...file,
      status: statuses.get(file.path) ?? 'M',
    }))
    .sort((a, b) => a.path.localeCompare(b.path));
}

export async function getCommitDetails(root: string, hash: string): Promise<CommitDetails> {
  const commit = await getCommitInfo(root, hash);
  const parent = commit.parents[0] ?? EMPTY_TREE;
  const files = await getDiffFiles(root, parent, hash);
  return { commit, files };
}

export async function getDiff(
  root: string,
  left: string,
  right: string,
  file?: string
): Promise<string> {
  const args = ['diff', '--no-color', '--no-ext-diff', '--unified=3', ...diffBaseArgs(left, right)];
  if (file) {
    args.push('--', file);
  }
  return runGit(root, args);
}

export async function getFileAtRevision(
  root: string,
  revision: string,
  file: string
): Promise<string> {
  return runGit(root, ['show', `${revision}:${file}`]);
}

export async function getBranches(root: string): Promise<BranchInfo[]> {
  const format = [
    '%(refname)',
    '%(refname:short)',
    '%(objectname)',
    '%(committerdate:iso-strict)',
    '%(subject)',
  ].join('%09');
  const [out, currentBranch] = await Promise.all([
    runGit(root, ['for-each-ref', `--format=${format}`, 'refs/heads', 'refs/remotes']),
    getCurrentBranch(root),
  ]);
  const branches: BranchInfo[] = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [refname, shortName, hash, date, subject = ''] = line.split('\t');
    if (!refname || refname.endsWith('/HEAD')) {
      continue;
    }
    const kind: BranchInfo['kind'] = refname.startsWith('refs/remotes/') ? 'remote' : 'local';
    branches.push({
      name: refname,
      shortName,
      hash,
      date,
      subject,
      kind,
      current: kind === 'local' && shortName === currentBranch,
    });
  }
  branches.sort((a, b) => {
    if (a.current !== b.current) {
      return a.current ? -1 : 1;
    }
    if (a.kind !== b.kind) {
      return a.kind === 'local' ? -1 : 1;
    }
    return a.shortName.localeCompare(b.shortName);
  });
  return branches;
}

export async function getTags(root: string): Promise<TagInfo[]> {
  const format = ['%(refname:short)', '%(objectname)', '%(creatordate:iso-strict)', '%(subject)'].join(
    '%09'
  );
  const out = await runGit(root, [
    'for-each-ref',
    `--format=${format}`,
    '--sort=-creatordate',
    'refs/tags',
  ]);
  const tags: TagInfo[] = [];
  for (const line of out.split('\n')) {
    if (!line.trim()) {
      continue;
    }
    const [name, hash, date, subject = ''] = line.split('\t');
    if (name) {
      tags.push({ name, hash, date, subject });
    }
  }
  return tags;
}

export async function getCurrentBranch(root: string): Promise<string> {
  try {
    const out = await runGit(root, ['rev-parse', '--abbrev-ref', 'HEAD']);
    return out.trim() || 'HEAD';
  } catch {
    return 'HEAD';
  }
}

export async function getBlameForLine(
  root: string,
  file: string,
  line: number
): Promise<BlameInfo> {
  const out = await runGit(root, [
    'blame',
    '--line-porcelain',
    '-L',
    `${line},${line}`,
    'HEAD',
    '--',
    file,
  ]);
  const lines = out.split('\n');
  const header = lines[0]?.split(' ') ?? [];
  const hash = header[0] ?? '';
  const originalLine = Number(header[1] ?? line);
  let author = '';
  let email = '';
  let authorTime = 0;
  let summary = '';
  let originalFile = file;
  for (const entry of lines.slice(1)) {
    if (entry.startsWith('author ')) {
      author = entry.slice('author '.length);
    } else if (entry.startsWith('author-mail ')) {
      email = entry.slice('author-mail '.length).replace(/^<|>$/g, '');
    } else if (entry.startsWith('author-time ')) {
      authorTime = Number(entry.slice('author-time '.length));
    } else if (entry.startsWith('summary ')) {
      summary = entry.slice('summary '.length);
    } else if (entry.startsWith('filename ')) {
      originalFile = entry.slice('filename '.length);
    }
  }
  if (!hash || /^0+$/.test(hash)) {
    throw new GitError('No blame information for this line');
  }
  const date = authorTime ? new Date(authorTime * 1000).toISOString() : '';
  const showAvatars = vscode.workspace
    .getConfiguration('git-history')
    .get<boolean>('showAvatars', true);
  return {
    hash,
    shortHash: hash.slice(0, 7),
    author,
    email,
    date,
    summary,
    line,
    originalLine,
    originalFile,
    avatarUrl: showAvatars ? await avatarUrlFor(root, author, email) : undefined,
  };
}

export async function getLineHistory(
  root: string,
  file: string,
  line: number,
  limit: number
): Promise<LogResult> {
  const prefix = '@@@GITHISTORY@@@';
  const out = await runGit(root, [
    'log',
    '-L',
    `${line},${line}:${file}`,
    '--no-color',
    `--format=${prefix}${LOG_FORMAT}`,
  ]);
  const parsed: Omit<CommitInfo, 'avatarUrl'>[] = [];
  for (const rawLine of out.split('\n')) {
    if (!rawLine.startsWith(prefix)) {
      continue;
    }
    const record = rawLine.slice(prefix.length);
    const parsedCommit = parseLogRecord(record);
    if (parsedCommit) {
      parsed.push(parsedCommit);
    }
  }
  const truncated = parsed.length > limit;
  const commits = (truncated ? parsed.slice(0, limit) : parsed).map((c) => ({ ...c }));
  return { commits: await attachAvatars(root, commits as CommitInfo[]), truncated };
}

export async function getComparePayload(
  root: string,
  left: string,
  right: string,
  limit: number
): Promise<ComparePayload> {
  const files = await getDiffFiles(root, left, right);
  const rangeArgs = [
    'log',
    `--format=${LOG_FORMAT}`,
    '--decorate=full',
    '--date=iso-strict',
    `--max-count=${limit + 1}`,
    `${left}..${right}`,
  ];
  let commits: CommitInfo[] = [];
  try {
    const out = await runGit(root, rangeArgs);
    const parsed = parseLogOutput(out).slice(0, limit);
    commits = await attachAvatars(root, parsed.map((c) => ({ ...c })) as CommitInfo[]);
  } catch {
    commits = [];
  }
  return { left, right, files, commits };
}

function validateRefName(value: string, kind: string): string {
  const name = value.trim();
  if (!name) {
    throw new GitError(`${kind} name is required`);
  }
  if (name.startsWith('-') || /[\s~^:?*\[\\]/.test(name) || name.includes('..')) {
    throw new GitError(`Invalid ${kind} name: ${name}`);
  }
  return name;
}

function validateCommitHash(hash: string): string {
  const value = hash.trim();
  if (!/^[0-9a-fA-F]{4,40}$/.test(value)) {
    throw new GitError(`Invalid commit hash: ${hash}`);
  }
  return value;
}

export async function cherryPick(root: string, hash: string): Promise<void> {
  await runGit(root, ['cherry-pick', validateCommitHash(hash)]);
}

export async function revertCommit(root: string, hash: string): Promise<void> {
  await runGit(root, ['revert', '--no-edit', validateCommitHash(hash)]);
}

export async function resetCommit(
  root: string,
  hash: string,
  mode: 'soft' | 'hard'
): Promise<void> {
  await runGit(root, ['reset', mode === 'hard' ? '--hard' : '--soft', validateCommitHash(hash)]);
}

export async function createBranch(root: string, name: string, hash: string): Promise<void> {
  await runGit(root, [
    'branch',
    validateRefName(name, 'Branch'),
    validateCommitHash(hash),
  ]);
}

export async function createTag(root: string, name: string, hash: string): Promise<void> {
  await runGit(root, ['tag', validateRefName(name, 'Tag'), validateCommitHash(hash)]);
}

export async function mergeBranch(root: string, branch: string): Promise<void> {
  await runGit(root, ['merge', validateRefName(branch, 'Branch')]);
}

export async function rebaseBranch(root: string, branch: string): Promise<void> {
  await runGit(root, ['rebase', validateRefName(branch, 'Branch')]);
}

export async function checkoutBranch(root: string, branch: string): Promise<void> {
  await runGit(root, ['checkout', validateRefName(branch, 'Branch')]);
}

export async function getInlineBlame(
  root: string,
  file: string,
  line: number
): Promise<BlameInfo> {
  const out = await runGit(root, [
    'blame',
    '--line-porcelain',
    '-L',
    `${line},${line}`,
    '--',
    file,
  ]);
  const lines = out.split('\n');
  const header = lines[0]?.split(' ') ?? [];
  const hash = header[0] ?? '';
  const originalLine = Number(header[1] ?? line);
  let author = '';
  let email = '';
  let authorTime = 0;
  let summary = '';
  let originalFile = file;
  for (const entry of lines.slice(1)) {
    if (entry.startsWith('author ')) {
      author = entry.slice('author '.length);
    } else if (entry.startsWith('author-mail ')) {
      email = entry.slice('author-mail '.length).replace(/^<|>$/g, '');
    } else if (entry.startsWith('author-time ')) {
      authorTime = Number(entry.slice('author-time '.length));
    } else if (entry.startsWith('summary ')) {
      summary = entry.slice('summary '.length);
    } else if (entry.startsWith('filename ')) {
      originalFile = entry.slice('filename '.length);
    }
  }
  if (!hash || /^0+$/.test(hash)) {
    return {
      hash: '',
      shortHash: '',
      author: author || 'You',
      email: '',
      date: authorTime ? new Date(authorTime * 1000).toISOString() : '',
      summary: 'Uncommitted changes',
      line,
      originalLine,
      originalFile,
    };
  }
  const date = authorTime ? new Date(authorTime * 1000).toISOString() : '';
  const showAvatars = vscode.workspace
    .getConfiguration('git-history')
    .get<boolean>('showAvatars', true);
  return {
    hash,
    shortHash: hash.slice(0, 7),
    author,
    email,
    date,
    summary,
    line,
    originalLine,
    originalFile,
    avatarUrl: showAvatars ? await avatarUrlFor(root, author, email) : undefined,
  };
}

function parseNumstatMap(output: string): Map<string, { additions: number; deletions: number }> {
  const map = new Map<string, { additions: number; deletions: number }>();
  for (const file of parseNumstatZ(output)) {
    if (file.additions === null && file.deletions === null) {
      continue;
    }
    map.set(file.path, {
      additions: file.additions ?? 0,
      deletions: file.deletions ?? 0,
    });
  }
  return map;
}

function statusEntry(
  xy: string,
  path: string,
  oldPath: string | undefined,
  untracked: boolean,
  unmerged: boolean
): WorkingTreeFile {
  const indexStatus = xy.charAt(0) || '.';
  const worktreeStatus = xy.charAt(1) || '.';
  return {
    path,
    oldPath,
    indexStatus,
    worktreeStatus,
    staged: !untracked && !unmerged && indexStatus !== '.',
    unstaged: untracked || unmerged || worktreeStatus !== '.',
    untracked,
    unmerged,
    additions: null,
    deletions: null,
  };
}

export async function getStatus(root: string): Promise<RepoStatus> {
  const [statusOut, worktreeStats, indexStats] = await Promise.all([
    runGit(root, ['status', '--porcelain=v2', '--branch', '-z']),
    runGit(root, ['diff', '--numstat', '-z']).catch(() => ''),
    runGit(root, ['diff', '--cached', '--numstat', '-z']).catch(() => ''),
  ]);
  const worktreeMap = parseNumstatMap(worktreeStats);
  const indexMap = parseNumstatMap(indexStats);
  let branch = 'HEAD';
  let detached = false;
  let upstream: string | undefined;
  let ahead = 0;
  let behind = 0;
  const files: WorkingTreeFile[] = [];
  const tokens = statusOut.split('\0');
  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (!token) {
      continue;
    }
    if (token.startsWith('# branch.head ')) {
      const value = token.slice('# branch.head '.length).trim();
      if (value === '(detached)') {
        detached = true;
      } else if (value) {
        branch = value;
      }
      continue;
    }
    if (token.startsWith('# branch.upstream ')) {
      upstream = token.slice('# branch.upstream '.length).trim();
      continue;
    }
    if (token.startsWith('# branch.ab ')) {
      const match = /\+(\d+)\s+-(\d+)/.exec(token);
      if (match) {
        ahead = Number(match[1]);
        behind = Number(match[2]);
      }
      continue;
    }
    if (token.startsWith('? ')) {
      files.push(statusEntry('??', token.slice(2), undefined, true, false));
      continue;
    }
    if (token.startsWith('! ')) {
      continue;
    }
    if (token.startsWith('1 ')) {
      const match = /^1 ([^ ]{2}) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ ([\s\S]*)$/.exec(token);
      if (match) {
        files.push(statusEntry(match[1], match[2], undefined, false, false));
      }
      continue;
    }
    if (token.startsWith('2 ')) {
      const match =
        /^2 ([^ ]{2}) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ ([\s\S]*)$/.exec(token);
      const oldPath = tokens[++i];
      if (match) {
        files.push(statusEntry(match[1], match[2], oldPath, false, false));
      }
      continue;
    }
    if (token.startsWith('u ')) {
      const match =
        /^u ([^ ]{2}) [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ [^ ]+ ([\s\S]*)$/.exec(token);
      if (match) {
        files.push(statusEntry(match[1], match[2], undefined, false, true));
      }
    }
  }
  for (const file of files) {
    if (file.untracked) {
      continue;
    }
    const worktree = worktreeMap.get(file.path);
    const index = indexMap.get(file.path);
    const additions = (worktree?.additions ?? 0) + (index?.additions ?? 0);
    const deletions = (worktree?.deletions ?? 0) + (index?.deletions ?? 0);
    if (worktree || index) {
      file.additions = additions;
      file.deletions = deletions;
    }
  }
  files.sort((a, b) => a.path.localeCompare(b.path));
  const stagedCount = files.filter((file) => file.staged).length;
  const untrackedCount = files.filter((file) => file.untracked).length;
  const unstagedCount = files.filter((file) => file.unstaged && !file.untracked).length;
  return {
    branch,
    detached,
    upstream,
    ahead,
    behind,
    files,
    stagedCount,
    unstagedCount,
    untrackedCount,
    clean: files.length === 0,
  };
}

export async function getRemotes(root: string): Promise<string[]> {
  try {
    const out = await runGit(root, ['remote']);
    return out
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean);
  } catch {
    return [];
  }
}

function validateRepoPath(file: string): string {
  const value = file.trim();
  if (!value || value.startsWith('/') || value.includes('\0')) {
    throw new GitError(`Invalid file path: ${file}`);
  }
  const normalized = value.replace(/\\/g, '/');
  if (normalized.split('/').includes('..')) {
    throw new GitError(`Invalid file path: ${file}`);
  }
  return normalized;
}

export async function stageFile(root: string, file: string): Promise<void> {
  await runGit(root, ['add', '--', validateRepoPath(file)]);
}

export async function unstageFile(root: string, file: string): Promise<void> {
  const target = validateRepoPath(file);
  try {
    await runGit(root, ['reset', '-q', 'HEAD', '--', target]);
  } catch {
    await runGit(root, ['rm', '--cached', '-q', '--', target]);
  }
}

export async function stageAll(root: string): Promise<void> {
  await runGit(root, ['add', '-A']);
}

export async function unstageAll(root: string): Promise<void> {
  try {
    await runGit(root, ['reset', '-q', 'HEAD']);
  } catch {
    await runGit(root, ['rm', '-r', '--cached', '-q', '.']);
  }
}

export async function discardFile(root: string, file: string, untracked = false): Promise<void> {
  const target = validateRepoPath(file);
  if (untracked) {
    await runGit(root, ['clean', '-f', '--', target]);
  } else {
    await runGit(root, ['checkout', '--', target]);
  }
}

export async function discardAll(root: string): Promise<void> {
  await runGit(root, ['reset', '--hard', 'HEAD']);
  await runGit(root, ['clean', '-fd']);
}

export async function commitChanges(
  root: string,
  message: string,
  stageAllChanges = false
): Promise<void> {
  const text = message.trim();
  if (!text) {
    throw new GitError('Commit message is required');
  }
  if (stageAllChanges) {
    await runGit(root, ['add', '-A']);
  }
  await runGit(root, ['commit', '-m', text]);
}

export async function fetchRepo(root: string): Promise<void> {
  await runGit(root, ['fetch', '--prune']);
}

export async function pullRepo(root: string): Promise<void> {
  await runGit(root, ['pull']);
}

export async function pushRepo(root: string): Promise<void> {
  await runGit(root, ['push']);
}
