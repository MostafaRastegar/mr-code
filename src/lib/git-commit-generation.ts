import { invoke, listen } from './tauri';
import { get } from './store';
import { agentStore } from '../stores/agent';
import { ensureAgent } from './agent/controller';
import { agentApi } from './agent/api';

export interface GitChangeInput {
  path: string;
  status: string;
  staged: boolean;
}

export interface CommitSuggestion {
  message: string;
  files: string[];
}

export type CommitGenerationPhase =
  | 'preparing'
  | 'starting-agent'
  | 'thinking'
  | 'finishing';

export interface CommitGenerationInput {
  repoPath: string;
  branch: string;
  changes: GitChangeInput[];
}

export interface CommitGenerationHandle {
  promise: Promise<CommitSuggestion[] | null>;
  stop: () => void;
}

const MAX_FILES_WITH_DIFF = 120;
const MAX_DIFF_CHARS_PER_FILE = 6000;
const MAX_TOTAL_DIFF_CHARS = 60000;
const GENERATION_TIMEOUT_MS = 180_000;
const AGENT_READY_TIMEOUT_MS = 30_000;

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

async function waitForAgentReady(isStopped: () => boolean): Promise<void> {
  const deadline = Date.now() + AGENT_READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (isStopped()) return;
    const state = get(agentStore);
    if (state.status.state === 'ready') return;
    if (!state.starting && state.status.state !== 'starting') {
      throw new Error(
        state.error ||
          state.detection?.error ||
          state.status.error ||
          'OpenCode agent is not available'
      );
    }
    await sleep(250);
  }
  throw new Error('Timed out waiting for OpenCode agent to start');
}

async function buildCommitPrompt(
  input: CommitGenerationInput,
  isStopped: () => boolean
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

  const diffSections: string[] = [];
  let totalDiffChars = 0;

  const detailedChanges = changes.slice(0, MAX_FILES_WITH_DIFF);
  const diffs = await Promise.all(
    detailedChanges.map(async ([normalizedPath, change]) => {
      const parts: string[] = [];
      for (const staged of [true, false]) {
        if (isStopped()) return { path: normalizedPath, change, text: '' };
        try {
          const diff = await invoke<{ diff_text?: string }>('git_get_diff', {
            repoPath: input.repoPath,
            filePath: change.path,
            staged,
          });
          const diffText = diff?.diff_text?.trim();
          if (diffText) {
            parts.push(`[${staged ? 'staged' : 'unstaged'} diff]\n${diffText}`);
          }
        } catch {
          // File may be untracked or have no diff for this side.
        }
      }
      if (parts.length === 0 && change.status === 'added') {
        try {
          const content = await invoke<string>('read_file', {
            path: `${input.repoPath.replace(/\/+$/, '')}/${change.path}`,
          });
          if (typeof content === 'string' && content.trim()) {
            parts.push(`[new file content]\n${content}`);
          }
        } catch {
          // Ignore unreadable files; path is still listed.
        }
      }
      return { path: normalizedPath, change, text: parts.join('\n\n') };
    })
  );

  for (const item of diffs) {
    if (isStopped()) break;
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

  const filesList = changes
    .map(
      ([normalizedPath, change]) =>
        `- ${normalizedPath} [${change.status}${change.staged ? ', staged' : ''}]`
    )
    .join('\n');

  const skippedDiffs = changes.length - detailedChanges.length;
  const truncationNote =
    skippedDiffs > 0
      ? `\n(Diffs for ${skippedDiffs} additional files were omitted due to size; rely on their paths and statuses.)\n`
      : '';

  return `You are preparing a git commit plan for the repository on branch "${input.branch}".

Analyze ALL working-tree changes below and split them into logical semantic commits following Conventional Commits (feat, fix, refactor, perf, docs, style, test, build, ci, chore). Group related files that belong to the same logical change into one commit, and separate unrelated changes into distinct commits.

IMPORTANT RULES:
- Do NOT call any tools. Do NOT read, modify, stage, or commit any files. Only produce the commit plan as text.
- Every changed file listed below must appear in exactly one commit group.
- Use only the exact relative file paths from the list below.
- Each commit message must be a concise Conventional Commit, lowercase subject, imperative mood, no trailing period, subject line <= 72 characters. Add a body after a blank line only when it helps explain the change.
- Order commits from foundational to dependent changes.
- If there is only one logical change, return one commit.
- Respond with ONLY valid JSON (no markdown code fences, no commentary) in exactly this shape:
{"commits":[{"message":"feat(scope): summary","files":["path/one","path/two"]}]}

Changed files (${changes.length}):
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

async function fetchAssistantText(sessionId: string): Promise<string> {
  try {
    const response = await agentApi.getMessages(sessionId);
    const list = (response?.data ?? []) as unknown[];
    for (let index = list.length - 1; index >= 0; index -= 1) {
      const message = asRecord(list[index]);
      if (!message) continue;
      const role = message.role ?? message.type;
      if (role !== 'assistant') continue;
      const text = extractMessageText(message);
      if (text.trim()) return text;
    }
  } catch {
    // Fall back to streamed text.
  }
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
    if (start >= 0 && end > start) {
      parsed = tryParseJson(text.slice(start, end + 1));
    }
  }
  if (parsed === undefined) {
    const start = text.indexOf('[');
    const end = text.lastIndexOf(']');
    if (start >= 0 && end > start) {
      parsed = tryParseJson(text.slice(start, end + 1));
    }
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
    if (fallbackMessage) {
      return [{ message: fallbackMessage, files: changedPaths.slice() }];
    }
    return [];
  }

  const remaining = changedPaths.filter((path) => !used.has(path));
  if (remaining.length > 0) {
    suggestions[suggestions.length - 1].files.push(...remaining);
  }
  return suggestions;
}

export function generateCommitSuggestions(
  input: CommitGenerationInput,
  onProgress?: (phase: CommitGenerationPhase) => void
): CommitGenerationHandle {
  let stopped = false;
  let done = false;
  let sessionId: string | null = null;
  let timeout: ReturnType<typeof setTimeout> | null = null;
  let failWaiting: ((error: Error) => void) | null = null;
  const cleanupFns: Array<() => void> = [];

  let resolveOuter: (value: CommitSuggestion[] | null) => void = () => {};
  let rejectOuter: (error: unknown) => void = () => {};

  const cleanup = () => {
    if (timeout) {
      clearTimeout(timeout);
      timeout = null;
    }
    const fail = failWaiting;
    failWaiting = null;
    for (const fn of cleanupFns.splice(0)) {
      try {
        fn();
      } catch {
        // Ignore listener cleanup failures.
      }
    }
    if (fail) {
      try {
        fail(new Error('Commit generation stopped'));
      } catch {
        // Ignore.
      }
    }
  };

  const finish = (value?: CommitSuggestion[] | null, error?: unknown) => {
    if (done) return;
    done = true;
    cleanup();
    if (sessionId) {
      const id = sessionId;
      void agentApi.deleteSession(id).catch(() => {});
    }
    if (error !== undefined) rejectOuter(error);
    else resolveOuter(value ?? null);
  };

  const promise = new Promise<CommitSuggestion[] | null>((resolve, reject) => {
    resolveOuter = resolve;
    rejectOuter = reject;
  });

  const abortAndDisposeSession = (id: string) => {
    void agentApi
      .abortSession(id)
      .catch(() => {})
      .finally(() => {
        void agentApi.deleteSession(id).catch(() => {});
      });
  };

  const stop = () => {
    if (done) return;
    stopped = true;
    const id = sessionId;
    sessionId = null;
    if (id) abortAndDisposeSession(id);
    finish(null);
  };

  void (async () => {
    try {
      if (input.changes.length === 0) {
        finish([]);
        return;
      }

      onProgress?.('preparing');
      const prompt = await buildCommitPrompt(input, () => stopped);
      if (stopped) return;

      onProgress?.('starting-agent');
      await ensureAgent();
      if (stopped) return;
      await waitForAgentReady(() => stopped);
      if (stopped) return;

      const response = await agentApi.createSession({
        title: 'Generate commit messages',
        agent: get(agentStore).selectedAgent || undefined,
      });
      const created = asRecord((response as Record<string, unknown> | undefined)?.data ?? response);
      const sid = typeof created?.id === 'string' ? created.id : '';
      if (!sid) throw new Error('Failed to create agent session');
      sessionId = sid;

      if (stopped) {
        void agentApi.abortSession(sid).catch(() => {});
        void agentApi.deleteSession(sid).catch(() => {});
        return;
      }

      let streamedText = '';
      let completionSettled = false;
      let resolveCompletion: (text: string) => void = () => {};
      let rejectCompletion: (error: Error) => void = () => {};
      const completion = new Promise<string>((resolve, reject) => {
        resolveCompletion = resolve;
        rejectCompletion = reject;
      });
      failWaiting = rejectCompletion;

      const eventUnlisten = await listen<unknown>('agent://event', (event) => {
        if (done || stopped || completionSettled) return;
        const payload = asRecord(event?.payload);
        if (!payload) return;
        const eventType = typeof payload.type === 'string' ? payload.type : '';
        const data = asRecord(payload.data ?? payload) ?? payload;
        const eventSessionId =
          (typeof data.sessionID === 'string' && data.sessionID) ||
          (typeof data.sessionId === 'string' && data.sessionId) ||
          (typeof payload.sessionID === 'string' && payload.sessionID) ||
          '';
        if (eventSessionId !== sid) return;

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
      cleanupFns.push(eventUnlisten);

      const permissionUnlisten = await listen<unknown>('agent://permission', (event) => {
        if (done || stopped) return;
        const permission = asRecord(event?.payload);
        if (!permission) return;
        const permissionSid =
          (typeof permission.sessionID === 'string' && permission.sessionID) ||
          (typeof permission.sessionId === 'string' && permission.sessionId) ||
          (typeof permission.session_id === 'string' && permission.session_id) ||
          '';
        const permissionId = typeof permission.id === 'string' ? permission.id : '';
        if (permissionSid === sid && permissionId) {
          void agentApi
            .respondPermission(
              sid,
              permissionId,
              'reject',
              'Commit message generation only analyzes diffs and does not use tools.'
            )
            .catch(() => {});
        }
      });
      cleanupFns.push(permissionUnlisten);

      timeout = setTimeout(() => {
        if (done || stopped) return;
        const id = sessionId;
        sessionId = null;
        if (id) abortAndDisposeSession(id);
        finish(undefined, new Error('Commit message generation timed out'));
      }, GENERATION_TIMEOUT_MS);

      await agentApi.sendPrompt(sid, prompt);
      if (stopped) return;

      const streamed = await completion;
      if (stopped) return;
      onProgress?.('finishing');

      let finalText = (await fetchAssistantText(sid)) || streamed;
      if (!finalText.trim()) {
        await sleep(300);
        if (!stopped) {
          finalText = (await fetchAssistantText(sid)) || streamed;
        }
      }
      if (!finalText.trim()) {
        throw new Error('Agent returned an empty response');
      }

      const suggestions = parseCommitPlan(
        finalText,
        input.changes.map((change) => change.path)
      );
      if (suggestions.length === 0) {
        throw new Error('Agent did not return any commit suggestions');
      }
      finish(suggestions);
    } catch (error) {
      if (stopped || done) return;
      const message = error instanceof Error ? error.message : String(error);
      finish(undefined, new Error(message));
    }
  })();

  return { promise, stop };
}
