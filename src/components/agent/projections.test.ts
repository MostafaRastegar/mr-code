import { describe, expect, it } from 'vitest';
import type { AgentMessage, AgentPermission } from '../../stores/agent';
import {
  deriveChanges,
  deriveContextUsage,
  derivePlanSteps,
  formatTokenCount,
  getMessageTokenUsage,
} from './projections';

function assistant(id: string, parts: AgentMessage['content'], extra: Partial<AgentMessage> = {}): AgentMessage {
  return { id, type: 'assistant', content: parts, ...extra };
}

describe('agent projections', () => {
  it('reads token usage from top-level message tokens and falls back to info.tokens', () => {
    const topLevel = assistant('m1', [], {
      tokens: {
        input: 1000,
        output: 200,
        reasoning: 50,
        cache: { read: 4000, write: 10 },
      },
    });
    expect(getMessageTokenUsage(topLevel)).toEqual({
      input: 1000,
      output: 200,
      reasoning: 50,
      cacheRead: 4000,
      cacheWrite: 10,
      total: 5260,
    });

    const nested = assistant('m2', [], {
      info: { tokens: { input: 10, output: 5 } },
    });
    expect(getMessageTokenUsage(nested)?.total).toBe(15);
  });

  it('uses the latest assistant usage for context window statistics', () => {
    const messages: AgentMessage[] = [
      assistant('m1', [], { tokens: { input: 100, output: 20, cache: { read: 900 } } }),
      { id: 'u1', type: 'user', text: 'hello' },
      assistant('streaming', [{ type: 'text', text: 'working' }]),
      assistant('m2', [], { tokens: { input: 50, output: 10, reasoning: 5, cache: { read: 1950 } } }),
      { id: 'idle', type: 'idle' },
    ];
    const usage = deriveContextUsage(messages);
    expect(usage).toMatchObject({ input: 50, output: 10, reasoning: 5, cacheRead: 1950, total: 2015 });
  });

  it('derives plan steps from the latest todo list snapshot', () => {
    const messages: AgentMessage[] = [
      assistant('m1', [
        {
          type: 'tool',
          id: 'todo-1',
          name: 'todowrite',
          state: {
            status: 'completed',
            input: {
              todos: [
                { content: 'Old task', status: 'pending' },
              ],
            },
          },
        },
      ]),
      assistant('m2', [
        {
          type: 'tool',
          id: 'todo-2',
          name: 'todowrite',
          state: {
            status: 'completed',
            metadata: {
              todos: [
                { content: 'Inspect files', status: 'completed' },
                { content: 'Implement fix', status: 'in_progress' },
                { content: 'Run tests', status: 'pending' },
              ],
            },
          },
        },
        { type: 'tool', id: 'shell-1', name: 'shell', state: { status: 'completed', input: { command: 'ls' } } },
      ]),
    ];
    const steps = derivePlanSteps(messages);
    expect(steps.map((step) => [step.title, step.status])).toEqual([
      ['Inspect files', 'done'],
      ['Implement fix', 'running'],
      ['Run tests', 'pending'],
    ]);
    expect(derivePlanSteps([assistant('m3', [{ type: 'tool', name: 'shell', state: { input: { command: 'ls' } } }])])).toEqual([]);
  });

  it('extracts additions and deletions from edit tool metadata files', () => {
    const messages: AgentMessage[] = [
      assistant('m1', [
        {
          type: 'tool',
          id: 'edit-1',
          name: 'edit',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/a.ts', oldString: 'a', newString: 'b' },
            metadata: {
              files: [
                {
                  file: 'src/a.ts',
                  patch: '@@ -1 +1,2 @@\n-old\n+new\n+extra\n',
                  status: 'modified',
                  additions: 2,
                  deletions: 1,
                },
              ],
            },
          },
        },
        {
          type: 'tool',
          id: 'edit-2',
          name: 'edit',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/a.ts', oldString: 'x', newString: 'y' },
            metadata: {
              files: [
                {
                  file: '/workspace/src/a.ts',
                  patch: '@@ -2 +2 @@\n-x\n+y\n',
                  status: 'modified',
                  additions: 1,
                  deletions: 1,
                },
              ],
            },
          },
        },
        {
          type: 'tool',
          id: 'write-1',
          name: 'write',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/new.ts', content: 'one\ntwo\n' },
            content: [{ type: 'text', text: 'Created file successfully: src/new.ts' }],
          },
        },
      ]),
    ];
    const changes = deriveChanges(messages, [], null, '/workspace');
    expect(changes).toHaveLength(2);
    expect(changes.find((item) => item.path === 'src/a.ts')).toMatchObject({
      additions: 3,
      deletions: 2,
    });
    expect(changes.find((item) => item.path === 'src/new.ts')).toMatchObject({
      additions: 2,
      deletions: 0,
      status: 'added',
    });
  });

  it('normalizes permission files and avoids double counting completed edits', () => {
    const permission: AgentPermission = {
      id: 'per_1',
      sessionID: 'ses_1',
      action: 'edit',
      resources: ['file:///workspace/src/a.ts'],
      metadata: {
        files: [
          {
            file: 'file:///workspace/src/a.ts',
            patch: '@@ -1 +1 @@\n-old\n+new\n',
            additions: 1,
            deletions: 1,
          },
        ],
      },
    };
    const messages: AgentMessage[] = [
      assistant('m1', [
        {
          type: 'tool',
          id: 'edit-1',
          name: 'edit',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/a.ts' },
            metadata: {
              files: [
                {
                  file: 'src/a.ts',
                  patch: '@@ -1 +1 @@\n-old\n+new\n',
                  additions: 1,
                  deletions: 1,
                },
              ],
            },
          },
        },
      ]),
    ];
    const changes = deriveChanges(messages, [permission], 'ses_1', '/workspace');
    expect(changes).toHaveLength(1);
    expect(changes[0]).toMatchObject({
      path: 'src/a.ts',
      additions: 1,
      deletions: 1,
      permissionId: 'per_1',
      patch: '@@ -1 +1 @@\n-old\n+new\n',
    });
  });

  it('keeps change patches available for review and synthesizes edit patches without metadata', () => {
    const messages: AgentMessage[] = [
      assistant('m1', [
        {
          type: 'tool',
          id: 'edit-no-meta',
          name: 'edit',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/b.ts', oldString: 'old\nline', newString: 'new\nline' },
          },
        },
        {
          type: 'tool',
          id: 'write-no-meta',
          name: 'write',
          state: {
            status: 'completed',
            input: { path: '/workspace/src/c.ts', content: 'created\n' },
          },
        },
      ]),
    ];
    const changes = deriveChanges(messages, [], null, '/workspace');
    const edit = changes.find((item) => item.path === 'src/b.ts');
    expect(edit?.patch).toBe('@@ @@\n-old\n-line\n+new\n+line');
    expect(changes.find((item) => item.path === 'src/c.ts')?.additions).toBe(1);
  });

  it('formats token counts compactly', () => {
    expect(formatTokenCount(0)).toBe('0');
    expect(formatTokenCount(950)).toBe('950');
    expect(formatTokenCount(32000)).toBe('32k');
    expect(formatTokenCount(18400)).toBe('18.4k');
    expect(formatTokenCount(200000)).toBe('200k');
    expect(formatTokenCount(1048576)).toBe('1M');
  });
});
