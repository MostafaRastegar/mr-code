import { execFile } from 'node:child_process';
import { promises as fs } from 'node:fs';
import { promisify } from 'node:util';
import type { AgentManager } from './opencode/manager';
import type { AgentStatus } from './opencode/manager';

const execFileAsync = promisify(execFile);

export interface GitChangeInput {
  path: string;
  status: string;
  staged: boolean;
}

export interface CommitSuggestion {
  message: string;
  files: string[];
}

export interface CommitGenerationInput {
  repoPath: string;
  branch: string;
  changes: GitChangeInput[];
}

export interface CommitGenerationOptions {
  workspaceRoot?: string | null;
  binaryPath?: string | null;
  singleCommit?: boolean;
}

export type CommitGenerationPhase =
  | 'preparing'
  | 'starting-agent'
  | 'thinking'
  | 'finishing';

const MAX_FILES_WITH_DIFF = 120;
const MAX_FILES_LISTED = 200;
const MAX_DIFF_CHARS_PER_FILE = 6000;
const MAX_TOTAL_DIFF_CHARS = 60000;
const MAX_GIT_DIFF_CONCURRENCY = 6;
const GENERATION_TIMEOUT_MS = 180_000;
const activeGenerationStops = new Set<() => void>();

export function stopActiveCommitGenerations(): void {
  for (const stop of Array.from(activeGenerationStops)) {
    try {
      stop();
    } catch {
      // ignore
    }
  }
  activeGenerationStops.clear();
}

function normalizeGitPath(path: string): string {
  return path.trim().replace(/\\/g, '/').replace(/^\.\//, '');
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function runGit(repoPath: string, args: string[]): Promise<string> {
  try {
    const { stdout } = await execFileAsync('git', ['-C', repoPath, ...args], {
      maxBuffer: 16 * 1024 * 1024,
      windowsHide: true,
    });
    return stdout ?? '';
  } catch (error) {
    const candidate = error as { stdout?: string; message?: string };
    if (typeof candidate.stdout === 'string' && candidate.stdout.trim()) {
      return candidate.stdout;
    }
    throw new Error(candidate.message ?? String(error));
  }
}

async function mapWithConcurrency<T, R>(
  items: T[],
  limit: number,
  worker: (item: T) => Promise<R>
): Promise<R[]> {
  const results = new Array<R>(items.length);
  let nextIndex = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (true) {
      const index = nextIndex;
      nextIndex += 1;
      if (index >= items.length) return;
      results[index] = await worker(items[index]);
    }
  });
  await Promise.all(runners);
  return results;
}

async function readFilePrefix(filePath: string, maxBytes: number): Promise<string> {
  const handle = await fs.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(maxBytes + 1);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const truncated = bytesRead > maxBytes;
    const text = buffer.subarray(0, Math.min(bytesRead, maxBytes)).toString('utf8');
    return truncated ? `${text}\n... [truncated]` : text;
  } finally {
    await handle.close();
  }
}

function statusFromPorcelain(char: string): string {
  switch (char) {
    case 'A':
      return 'added';
    case 'D':
      return 'deleted';
    case 'R':
      return 'renamed';
    case 'C':
      return 'added';
    case 'M':
      return 'modified';
    case '?':
      return 'untracked';
    case 'U':
      return 'conflicted';
    default:
      return 'modified';
  }
}

export async function detectGitChanges(repoPath: string): Promise<{
  repoPath: string;
  branch: string;
  changes: GitChangeInput[];
}> {
  let branch = '';
  try {
    branch = (await runGit(repoPath, ['rev-parse', '--abbrev-ref', 'HEAD'])).trim();
  } catch {
    branch = '';
  }
  const statusText = await runGit(repoPath, ['status', '--porcelain', '--untracked-files=all']);
  const changes: GitChangeInput[] = [];
  for (const line of statusText.split(/\r?\n/)) {
    if (line.length < 4) continue;
    const x = line[0];
    const y = line[1];
    let path = line.slice(3).trim();
    const renameIndex = path.lastIndexOf(' -> ');
    if (renameIndex >= 0) path = path.slice(renameIndex + 4).trim();
    if (!path) continue;
    if (x !== ' ' && x !== '?') {
      changes.push({ path, status: statusFromPorcelain(x), staged: true });
    }
    if (y !== ' ') {
      changes.push({
        path,
        status: statusFromPorcelain(y === '?' ? '?' : y),
        staged: false,
      });
    }
  }
  return { repoPath, branch, changes };
}

async function buildCommitPrompt(
  input: CommitGenerationInput,
  singleCommit = false
): Promise<string> {
  const uniqueChanges = new Map<string, GitChangeInput>();
  for (const change of input.changes) {
    const key = normalizeGitPath(change.path);
    const existing = uniqueChanges.get(key);
    if (!existing) {
      uniqueChanges.set(key, change);
    } else if (change.staged && !existing.staged) {
      uniqueChanges.set(key, change);
    }
  }
  const changes = Array.from(uniqueChanges.entries());
  const detailedChanges = changes.slice(0, MAX_FILES_WITH_DIFF);
  const diffs = await mapWithConcurrency(
    detailedChanges,
    MAX_GIT_DIFF_CONCURRENCY,
    async ([normalizedPath, change]) => {
      const parts: string[] = [];
      try {
        const diff = await runGit(input.repoPath, ['diff', 'HEAD', '--', change.path]);
        const text = diff.trim();
        if (text) parts.push(`[diff]\n${text}`);
      } catch {
        for (const staged of [true, false]) {
          try {
            const diff = await runGit(input.repoPath, [
              'diff',
              ...(staged ? ['--cached'] : []),
              '--',
              change.path,
            ]);
            const text = diff.trim();
            if (text) parts.push(`[${staged ? 'staged' : 'unstaged'} diff]\n${text}`);
          } catch {
            // ignore missing diff
          }
        }
      }
      if (parts.length === 0 && (change.status === 'added' || change.status === 'untracked')) {
        try {
          const content = await readFilePrefix(
            `${input.repoPath.replace(/[\\/]+$/, '')}/${change.path.replace(/^[\\/]+/, '')}`,
            MAX_DIFF_CHARS_PER_FILE
          );
          if (content.trim()) parts.push(`[new file content]\n${content}`);
        } catch {
          // ignore unreadable file
        }
      }
      return { path: normalizedPath, change, text: parts.join('\n\n') };
    }
  );

  const diffSections: string[] = [];
  let totalDiffChars = 0;
  for (const item of diffs) {
    if (!item.text.trim()) continue;
    if (totalDiffChars >= MAX_TOTAL_DIFF_CHARS) break;
    let text = item.text;
    if (text.length > MAX_DIFF_CHARS_PER_FILE) {
      text = `${text.slice(0, MAX_DIFF_CHARS_PER_FILE)}\n... [diff truncated]`;
    }
    const remaining = MAX_TOTAL_DIFF_CHARS - totalDiffChars;
    if (text.length > remaining) {
      text = `${text.slice(0, remaining)}\n... [diff truncated]`;
    }
    totalDiffChars += text.length;
    diffSections.push(
      `### ${item.path} (${item.change.status}, ${
        item.change.staged ? 'staged' : 'unstaged'
      })\n${text}`
    );
  }

  const listedChanges = changes.slice(0, MAX_FILES_LISTED);
  const filesList = listedChanges
    .map(
      ([normalizedPath, change]) =>
        `- ${normalizedPath} [${change.status}${change.staged ? ', staged' : ''}]`
    )
    .join('\n');
  const skippedDiffs = changes.length - detailedChanges.length;
  const skippedFiles = changes.length - listedChanges.length;
  const truncationNote =
    (skippedDiffs > 0
      ? `\n(Diffs for ${skippedDiffs} additional files were omitted due to size; rely on their paths and statuses.)\n`
      : '') +
    (skippedFiles > 0
      ? `\n(${skippedFiles} more changed files are not listed. Only include the listed file paths in your JSON; unlisted files are assigned automatically.)\n`
      : '');

  const instruction = singleCommit
    ? `You are writing a git commit message for the repository on branch "${input.branch}".

Analyze ALL changes below and produce exactly ONE Conventional Commit message that summarizes them, following Conventional Commits (feat, fix, refactor, perf, docs, style, test, build, ci, chore).

IMPORTANT RULES:
- Do NOT call any tools. Do NOT read, modify, stage, or commit any files. Only produce the commit message as text.
- Every changed file listed below must appear in the single commit group.
- Use only the exact relative file paths from the list below.
- The message must be a concise Conventional Commit, lowercase subject, imperative mood, no trailing period, subject line <= 72 characters. Add a body after a blank line only when it helps explain the change.
- Respond with ONLY valid JSON (no markdown code fences, no commentary) in exactly this shape:
{"commits":[{"message":"feat(scope): summary","files":["path/one","path/two"]}]}`
    : `You are preparing a git commit plan for the repository on branch "${input.branch}".

Analyze ALL working-tree changes below and split them into logical semantic commits following Conventional Commits (feat, fix, refactor, perf, docs, style, test, build, ci, chore). Group related files that belong to the same logical change into one commit, and separate unrelated changes into distinct commits.

IMPORTANT RULES:
- Do NOT call any tools. Do NOT read, modify, stage, or commit any files. Only produce the commit plan as text.
- Every changed file listed below must appear in exactly one commit group.
- Use only the exact relative file paths from the list below.
- Each commit message must be a concise Conventional Commit, lowercase subject, imperative mood, no trailing period, subject line <= 72 characters. Add a body after a blank line only when it helps explain the change.
- Order commits from foundational to dependent changes.
- If there is only one logical change, return one commit.
- Respond with ONLY valid JSON (no markdown code fences, no commentary) in exactly this shape:
{"commits":[{"message":"feat(scope): summary","files":["path/one","path/two"]}]}`;

  return `${instruction}

Changed files (${changes.length}${listedChanges.length < changes.length ? `, showing ${listedChanges.length}` : ''}):
${filesList}
${truncationNote}
Diffs:
${diffSections.length > 0 ? diffSections.join('\n\n') : '(No diff text available; infer grouping from file paths and statuses.)'}
`;
}

function extractMessageText(message: Record<string, unknown>): string {
  const content = message.content;
  if (Array.isArray(content)) {
    const textParts = content
      .filter((part) => {
        const record = asRecord(part);
        return record && record.type === 'text' && typeof record.text === 'string';
      })
      .map((part) => (part as Record<string, unknown>).text as string)
      .filter(Boolean);
    if (textParts.length > 0) return textParts.join('\n');
  }
  if (typeof content === 'string' && content.trim()) return content;
  if (typeof message.text === 'string' && message.text.trim()) return message.text;
  return '';
}

function tryParseJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export function parseCommitPlan(rawText: string, changedPaths: string[]): CommitSuggestion[] {
  const validPaths = new Map<string, string>();
  for (const path of changedPaths) {
    validPaths.set(normalizeGitPath(path), path);
  }
  let text = rawText.trim();
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) text = fence[1].trim();

  let parsed = tryParseJson(text);
  if (parsed === undefined) {
    const start = text.indexOf('{');
    const end = text.lastIndexOf('}');
    if (start >= 0 && end > start) parsed = tryParseJson(text.slice(start, end + 1));
  }
  if (parsed === undefined) {
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start >= 0 && end > start) parsed = tryParseJson(text.slice(start, end + 1));
  }

  const rawCommits: unknown[] = [];
  if (Array.isArray(parsed)) {
    rawCommits.push(...parsed);
  } else {
    const record = asRecord(parsed);
    if (record) {
      if (Array.isArray(record.commits)) rawCommits.push(...record.commits);
      else if (Array.isArray(record.suggestions)) rawCommits.push(...record.suggestions);
    }
  }

  const used = new Set<string>();
  const suggestions: CommitSuggestion[] = [];
  for (const item of rawCommits) {
    const record = asRecord(item);
    if (!record) continue;
    const messageSource =
      typeof record.message === 'string'
        ? record.message
        : typeof record.commit === 'string'
          ? record.commit
          : typeof record.title === 'string'
            ? record.title
            : '';
    const message = messageSource.trim();
    const filesSource = Array.isArray(record.files)
      ? record.files
      : Array.isArray(record.paths)
        ? record.paths
        : [];
    const files: string[] = [];
    for (const file of filesSource) {
      if (typeof file !== 'string') continue;
      const actual = validPaths.get(normalizeGitPath(file));
      if (!actual || used.has(actual) || files.includes(actual)) continue;
      files.push(actual);
      used.add(actual);
    }
    if (message && files.length > 0) {
      suggestions.push({ message, files });
    }
  }

  if (suggestions.length === 0) {
    const fallbackMessage = rawText
      .trim()
      .replace(/^```[a-zA-Z]*\s*/, '')
      .replace(/```$/, '')
      .trim();
    if (fallbackMessage) return [{ message: fallbackMessage, files: changedPaths.slice() }];
    return [];
  }

  const remaining = changedPaths.filter((path) => !used.has(path));
  if (remaining.length > 0) {
    suggestions[suggestions.length - 1].files.push(...remaining);
  }
  return suggestions;
}

async function ensureAgentReady(
  manager: AgentManager,
  workspaceRoot: string,
  binaryPath: string | null
): Promise<void> {
  const current = manager.getStatus();
  if (current.state === 'ready' && (current.workspace ?? null) === workspaceRoot) return;
  if (current.state === 'starting') {
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      await sleep(250);
      const status = manager.getStatus();
      if (status.state === 'ready') return;
      if (status.state === 'error' || status.state === 'stopped') {
        if (status.state === 'stopped') break;
        throw new Error(status.error ?? 'OpenCode agent failed to start');
      }
    }
  }
  const detection = await manager.detect(binaryPath);
  if (!detection.available) {
    throw new Error(detection.error ?? 'OpenCode agent is not available');
  }
  await manager.startServer(workspaceRoot, binaryPath);
}

async function fetchAssistantText(manager: AgentManager, sessionId: string): Promise<string> {
  try {
    const response = asRecord(await manager.getMessages(sessionId));
    const list = Array.isArray(response?.data) ? (response.data as unknown[]) : [];
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const message = asRecord(list[index]);
      if (!message) continue;
      const role = message.role ?? message.type;
      if (role !== 'assistant') continue;
      const text = extractMessageText(message);
      if (text.trim()) return text;
    }
  } catch {
    // fall back to streamed text
  }
  return '';
}

export async function generateCommitSuggestions(
  input: CommitGenerationInput,
  manager: AgentManager,
  options: CommitGenerationOptions = {},
  onProgress?: (phase: CommitGenerationPhase) => void
): Promise<CommitSuggestion[]> {
  if (input.changes.length === 0) return [];
  const workspaceRoot = options.workspaceRoot ?? input.repoPath;
  const binaryPath = options.binaryPath ?? null;

  onProgress?.('preparing');
  const prompt = await buildCommitPrompt(input, Boolean(options.singleCommit));

  onProgress?.('starting-agent');
  await ensureAgentReady(manager, workspaceRoot, binaryPath);

  const createdResponse = asRecord(
    await manager.createSession({ title: 'Generate commit messages' })
  );
  const created = asRecord(createdResponse?.data ?? createdResponse);
  const sessionId = typeof created?.id === 'string' ? created.id : '';
  if (!sessionId) throw new Error('Failed to create agent session');

  let streamedText = '';
  let completionSettled = false;
  let resolveCompletion: (text: string) => void = () => {};
  let rejectCompletion: (error: Error) => void = () => {};
  const completion = new Promise<string>((resolve, reject) => {
    resolveCompletion = resolve;
    rejectCompletion = reject;
  });
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let unsubscribe: (() => void) | null = null;
  let done = false;
  const stopGeneration = () => {
    if (completionSettled) return;
    completionSettled = true;
    rejectCompletion(new Error('Commit message generation stopped'));
  };
  activeGenerationStops.add(stopGeneration);

  const cleanup = () => {
    done = true;
    activeGenerationStops.delete(stopGeneration);
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
    }
    if (unsubscribe) {
      try {
        unsubscribe();
      } catch {
        // ignore
      }
      unsubscribe = null;
    }
    void manager.abortSession(sessionId).catch(() => {});
    void manager.deleteSession(sessionId).catch(() => {});
  };

  try {
    unsubscribe = manager.onEvent((event, payload) => {
      if (done || completionSettled) return;
      if (event === 'agent://permission') {
        const permission = asRecord(payload);
        if (!permission) return;
        const permissionSessionId =
          (typeof permission.sessionID === 'string' && permission.sessionID) ||
          (typeof permission.sessionId === 'string' && permission.sessionId) ||
          (typeof permission.session_id === 'string' && permission.session_id) ||
          '';
        const permissionId = typeof permission.id === 'string' ? permission.id : '';
        if (permissionSessionId === sessionId && permissionId) {
          void manager
            .respondPermission(
              sessionId,
              permissionId,
              'reject',
              'Commit message generation only analyzes diffs and does not use tools.'
            )
            .catch(() => {});
        }
        return;
      }
      if (event !== 'agent://event') return;
      const record = asRecord(payload);
      if (!record) return;
      const eventType = typeof record.type === 'string' ? record.type : '';
      const data = asRecord(record.data ?? record) ?? record;
      const eventSessionId =
        (typeof data.sessionID === 'string' && data.sessionID) ||
        (typeof data.sessionId === 'string' && data.sessionId) ||
        (typeof data.session_id === 'string' && data.session_id) ||
        (typeof record.sessionID === 'string' && record.sessionID) ||
        '';
      if (eventSessionId && eventSessionId !== sessionId) return;

      if (eventType === 'session.text.delta') {
        const delta = typeof data.delta === 'string' ? data.delta : '';
        if (delta) streamedText += delta;
        return;
      }
      if (eventType === 'session.text.ended') {
        const fullText = typeof data.text === 'string' ? data.text : '';
        if (fullText && !streamedText.trim()) streamedText = fullText;
        return;
      }
      if (eventType === 'session.execution.started') {
        onProgress?.('thinking');
        return;
      }
      const isError = eventType === 'session.error';
      const finished =
        isError ||
        eventType.includes('idle') ||
        eventType.includes('execution.succeeded') ||
        eventType.includes('execution.failed') ||
        eventType.includes('execution.aborted') ||
        eventType.includes('execution.interrupted');
      if (!finished) return;
      completionSettled = true;
      if (isError) {
        const message =
          (typeof data.message === 'string' && data.message) ||
          (typeof data.error === 'string' && data.error) ||
          'Agent failed to generate commit messages';
        rejectCompletion(new Error(message));
      } else {
        resolveCompletion(streamedText);
      }
    });

    timeout = setTimeout(() => {
      if (completionSettled) return;
      completionSettled = true;
      rejectCompletion(new Error('Commit message generation timed out'));
    }, GENERATION_TIMEOUT_MS);

    await manager.sendPrompt(sessionId, prompt);
    const streamed = await completion;
    onProgress?.('finishing');

    let finalText = (await fetchAssistantText(manager, sessionId)) || streamed;
    if (!finalText.trim()) {
      await sleep(300);
      finalText = (await fetchAssistantText(manager, sessionId)) || streamed;
    }
    if (!finalText.trim()) throw new Error('Agent returned an empty response');

    const suggestions = parseCommitPlan(
      finalText,
      input.changes.map((change) => change.path)
    );
    if (suggestions.length === 0) {
      throw new Error('Agent did not return any commit suggestions');
    }
    return suggestions;
  } finally {
    cleanup();
  }
}

export type { AgentStatus };
