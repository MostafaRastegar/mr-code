import type { AgentMessage, AgentMessagePart } from '../../stores/agent';

export interface StreamingPart {
  key: string;
  kind: 'text' | 'reasoning' | 'tool';
  ordinal?: number;
  id?: string;
  text: string;
  name?: string;
  input?: string;
  status?: string;
  output?: string;
}

export interface StreamingProjection {
  sessionId: string;
  messageId: string;
  parts: StreamingPart[];
  updatedAt: number;
}

export interface StreamingEventResult {
  projection: StreamingProjection | null;
  changed: boolean;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asString(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined;
}

function asNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined;
}

function contentToText(value: unknown): string {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    return value
      .map((item) => {
        if (typeof item === 'string') return item;
        const record = asRecord(item);
        if (record && typeof record.text === 'string') return record.text;
        try {
          return JSON.stringify(item, null, 2);
        } catch {
          return String(item);
        }
      })
      .filter(Boolean)
      .join('\n');
  }
  const record = asRecord(value);
  if (record && typeof record.text === 'string') return record.text;
  if (value === undefined || value === null) return '';
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

function stringifyValue(value: unknown): string {
  if (typeof value === 'string') return value;
  try {
    return JSON.stringify(value);
  } catch {
    return String(value);
  }
}

function sessionIdFrom(data: Record<string, unknown>): string {
  return (
    asString(data.sessionID) ??
    asString(data.sessionId) ??
    asString(data.session_id) ??
    ''
  );
}

function messageIdFrom(data: Record<string, unknown>): string {
  return (
    asString(data.assistantMessageID) ??
    asString(data.assistantMessageId) ??
    asString(data.messageID) ??
    asString(data.messageId) ??
    ''
  );
}

function ensurePart(
  parts: StreamingPart[],
  key: string,
  create: () => StreamingPart
): StreamingPart {
  let part = parts.find((item) => item.key === key);
  if (!part) {
    part = create();
    parts.push(part);
  }
  return part;
}

function parseToolInput(input: string | undefined): Record<string, unknown> | undefined {
  if (!input) return undefined;
  try {
    const parsed: unknown = JSON.parse(input);
    const record = asRecord(parsed);
    if (record) return record;
  } catch {
    // Tool input is still streaming or not JSON.
  }
  return { raw: input };
}

export function applyStreamingEvent(
  current: StreamingProjection | null,
  eventType: string,
  rawData: unknown,
  activeSessionId: string | null
): StreamingEventResult {
  const data = asRecord(rawData);
  if (!data) return { projection: current, changed: false };

  const sessionId = sessionIdFrom(data);
  if (activeSessionId ? sessionId && sessionId !== activeSessionId : false) {
    return { projection: current, changed: false };
  }

  const messageId = messageIdFrom(data);
  if (!sessionId && eventType.startsWith('session.')) {
    return { projection: current, changed: false };
  }

  const base =
    current && current.sessionId === sessionId && (!messageId || current.messageId === messageId)
      ? current
      : {
          sessionId,
          messageId: messageId || `stream-${sessionId}`,
          parts: [] as StreamingPart[],
          updatedAt: Date.now(),
        };
  const parts = base.parts.map((part) => ({ ...part }));
  let changed = false;

  const ordinal = asNumber(data.ordinal) ?? 0;

  if (eventType === 'session.text.started' || eventType === 'session.text.delta' || eventType === 'session.text.ended') {
    const key = `text:${ordinal}`;
    const part = ensurePart(parts, key, () => {
      changed = true;
      return { key, kind: 'text', ordinal, text: '' };
    });
    if (eventType === 'session.text.delta') {
      const delta = asString(data.delta) ?? '';
      if (delta) {
        part.text += delta;
        changed = true;
      }
    } else if (eventType === 'session.text.ended') {
      const text = asString(data.text);
      if (typeof text === 'string' && text !== part.text) {
        part.text = text;
        changed = true;
      }
    }
  } else if (
    eventType === 'session.reasoning.started' ||
    eventType === 'session.reasoning.delta' ||
    eventType === 'session.reasoning.ended'
  ) {
    const key = `reasoning:${ordinal}`;
    const part = ensurePart(parts, key, () => {
      changed = true;
      return { key, kind: 'reasoning', ordinal, text: '' };
    });
    if (eventType === 'session.reasoning.delta') {
      const delta = asString(data.delta) ?? '';
      if (delta) {
        part.text += delta;
        changed = true;
      }
    } else if (eventType === 'session.reasoning.ended') {
      const text = asString(data.text);
      if (typeof text === 'string' && text !== part.text) {
        part.text = text;
        changed = true;
      }
    }
  } else if (eventType.startsWith('session.tool.')) {
    const toolId = asString(data.id);
    if (!toolId) return { projection: current, changed: false };
    const key = `tool:${toolId}`;

    if (eventType === 'session.tool.input.started') {
      const name = asString(data.name) ?? 'tool';
      const part = ensurePart(parts, key, () => {
        changed = true;
        return { key, kind: 'tool', id: toolId, text: '', name, status: 'streaming' };
      });
      part.name = name;
      part.status = 'streaming';
      changed = true;
    } else if (eventType === 'session.tool.input.delta') {
      const part = ensurePart(parts, key, () => {
        return { key, kind: 'tool', id: toolId, text: '', name: 'tool', status: 'streaming' };
      });
      const delta = asString(data.delta) ?? '';
      part.input = (part.input ?? '') + delta;
      part.status = 'streaming';
      changed = true;
    } else if (eventType === 'session.tool.input.ended') {
      const part = ensurePart(parts, key, () => {
        return { key, kind: 'tool', id: toolId, text: '', name: 'tool', status: 'streaming' };
      });
      const text = asString(data.text) ?? part.input ?? '';
      part.input = text;
      changed = true;
    } else if (eventType === 'session.tool.called') {
      const part = ensurePart(parts, key, () => {
        return { key, kind: 'tool', id: toolId, text: '', name: 'tool', status: 'running' };
      });
      if (data.input !== undefined) {
        part.input = stringifyValue(data.input);
      }
      part.status = 'running';
      changed = true;
    } else if (eventType === 'session.tool.success') {
      const part = ensurePart(parts, key, () => {
        return { key, kind: 'tool', id: toolId, text: '', name: 'tool', status: 'completed' };
      });
      part.status = 'completed';
      part.output = contentToText(data.content);
      changed = true;
    } else if (eventType === 'session.tool.failed') {
      const part = ensurePart(parts, key, () => {
        return { key, kind: 'tool', id: toolId, text: '', name: 'tool', status: 'error' };
      });
      part.status = 'error';
      part.output = contentToText(data.error);
      changed = true;
    } else if (eventType === 'session.tool.progress') {
      const part = parts.find((item) => item.key === key);
      if (part) {
        const output = contentToText(data.content);
        if (output) {
          part.output = output;
          changed = true;
        }
      }
    }
  }

  if (!changed) return { projection: current, changed: false };
  return {
    projection: {
      sessionId: base.sessionId,
      messageId: base.messageId,
      parts,
      updatedAt: Date.now(),
    },
    changed: true,
  };
}

export function projectionToMessageParts(projection: StreamingProjection): AgentMessagePart[] {
  const parts: AgentMessagePart[] = [];
  for (const part of projection.parts) {
    if (part.kind === 'text') {
      parts.push({ id: part.key, type: 'text', text: part.text });
    } else if (part.kind === 'reasoning') {
      parts.push({ id: part.key, type: 'reasoning', text: part.text });
    } else {
      parts.push({
        id: part.id ?? part.key,
        type: 'tool',
        name: part.name ?? 'tool',
        state: {
          status: part.status ?? 'running',
          input: parseToolInput(part.input),
          output: part.output || undefined,
        },
      });
    }
  }
  return parts;
}

export function mergeMessagesWithStreaming(
  messages: AgentMessage[],
  projection: StreamingProjection | null
): AgentMessage[] {
  if (!projection) return messages;
  const projectedParts = projectionToMessageParts(projection);
  if (projectedParts.length === 0) return messages;

  const existingIndex = messages.findIndex((message) => message.id === projection.messageId);
  if (existingIndex >= 0) {
    const existing = messages[existingIndex];
    const hasContent = Array.isArray(existing.content) && existing.content.length > 0;
    if (hasContent) return messages;
    const next = messages.slice();
    next[existingIndex] = { ...existing, content: projectedParts };
    return next;
  }

  return [
    ...messages,
    {
      id: projection.messageId,
      type: 'assistant',
      content: projectedParts,
      time: { created: projection.updatedAt },
    },
  ];
}
