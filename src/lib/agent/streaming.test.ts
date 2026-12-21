import { describe, expect, it } from 'vitest';
import type { AgentMessage } from '../../stores/agent';
import {
  applyStreamingEvent,
  mergeMessagesWithStreaming,
  projectionToMessageParts,
  type StreamingProjection,
} from './streaming';

describe('agent streaming projection', () => {
  it('accumulates text and reasoning deltas for the active session', () => {
    let projection: StreamingProjection | null = null;
    let result = applyStreamingEvent(projection, 'session.text.delta', {
      sessionID: 'ses_1',
      assistantMessageID: 'msg_1',
      ordinal: 0,
      delta: 'Hello ',
    }, 'ses_1');
    expect(result.changed).toBe(true);
    projection = result.projection;

    result = applyStreamingEvent(projection, 'session.text.delta', {
      sessionID: 'ses_1',
      assistantMessageID: 'msg_1',
      ordinal: 0,
      delta: 'world',
    }, 'ses_1');
    projection = result.projection;

    result = applyStreamingEvent(projection, 'session.reasoning.delta', {
      sessionID: 'ses_1',
      assistantMessageID: 'msg_1',
      ordinal: 0,
      delta: 'thinking',
    }, 'ses_1');
    projection = result.projection;

    expect(projection?.parts).toHaveLength(2);
    expect(projection?.parts[0]).toMatchObject({ kind: 'text', text: 'Hello world' });
    expect(projection?.parts[1]).toMatchObject({ kind: 'reasoning', text: 'thinking' });
  });

  it('ignores events for inactive sessions', () => {
    const result = applyStreamingEvent(null, 'session.text.delta', {
      sessionID: 'ses_other',
      assistantMessageID: 'msg_1',
      ordinal: 0,
      delta: 'nope',
    }, 'ses_1');
    expect(result.changed).toBe(false);
    expect(result.projection).toBeNull();
  });

  it('projects tool input, success and failure events', () => {
    let projection: StreamingProjection | null = null;
    const events: Array<[string, Record<string, unknown>]> = [
      ['session.tool.input.started', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'tool_1', name: 'bash' }],
      ['session.tool.input.delta', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'tool_1', delta: '{"command":"ls"}' }],
      ['session.tool.input.ended', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'tool_1', text: '{"command":"ls"}' }],
      ['session.tool.called', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'tool_1', input: { command: 'ls' }, executed: true }],
      ['session.tool.success', { sessionID: 'ses_1', assistantMessageID: 'msg_1', id: 'tool_1', content: [{ text: 'a.ts' }], executed: true }],
    ];
    for (const [type, data] of events) {
      projection = applyStreamingEvent(projection, type, data, 'ses_1').projection;
    }

    const parts = projectionToMessageParts(projection!);
    expect(parts).toHaveLength(1);
    expect(parts[0]).toMatchObject({
      type: 'tool',
      name: 'bash',
      state: {
        status: 'completed',
        input: { command: 'ls' },
        output: 'a.ts',
      },
    });

    const failed = applyStreamingEvent(projection, 'session.tool.failed', {
      sessionID: 'ses_1',
      assistantMessageID: 'msg_1',
      id: 'tool_1',
      error: { message: 'exit 1' },
    }, 'ses_1').projection;
    expect(failed?.parts[0]).toMatchObject({ status: 'error' });
    expect(failed?.parts[0].output).toContain('exit 1');
  });

  it('replaces streaming deltas once the final message arrives', () => {
    const projection: StreamingProjection = {
      sessionId: 'ses_1',
      messageId: 'msg_1',
      updatedAt: 10,
      parts: [{ key: 'text:0', kind: 'text', ordinal: 0, text: 'partial' }],
    };

    const streaming = mergeMessagesWithStreaming([], projection);
    expect(streaming).toHaveLength(1);
    expect(streaming[0].content?.[0]).toMatchObject({ type: 'text', text: 'partial' });

    const existing: AgentMessage[] = [
      { id: 'msg_1', type: 'assistant', content: [] },
    ];
    const merged = mergeMessagesWithStreaming(existing, projection);
    expect(merged).toHaveLength(1);
    expect(merged[0].content?.[0]).toMatchObject({ type: 'text', text: 'partial' });

    const finalMessages: AgentMessage[] = [
      { id: 'msg_1', type: 'assistant', content: [{ type: 'text', text: 'final' }] },
    ];
    expect(mergeMessagesWithStreaming(finalMessages, projection)).toBe(finalMessages);
  });
});
