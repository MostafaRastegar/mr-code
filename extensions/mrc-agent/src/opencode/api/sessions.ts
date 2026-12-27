import type { ApiClient } from './client';
import { asRecord, asString, canonicalizeDirectory, encodeParams } from '../util';

export class SessionsApi {
  constructor(private readonly client: ApiClient) {}

  async listSessions(options: {
    directory?: string | null;
    parentId?: string | null;
    archived?: boolean | null;
    search?: string | null;
    limit?: number | null;
    order?: string | null;
    cursor?: string | null;
  }): Promise<unknown> {
    const params: Array<[string, string]> = [];
    if (options.directory && options.directory.trim()) {
      params.push(['directory', canonicalizeDirectory(options.directory)]);
    }
    if (options.parentId) {
      params.push([
        'parentID',
        options.parentId === 'root' || options.parentId === 'null' ? 'null' : options.parentId,
      ]);
    }
    if (options.archived !== undefined && options.archived !== null) {
      params.push(['archived', String(Boolean(options.archived))]);
    }
    if (options.search && options.search.trim()) {
      params.push(['search', options.search.trim()]);
    }
    if (options.limit !== undefined && options.limit !== null) {
      params.push(['limit', String(options.limit)]);
    }
    if (options.order) params.push(['order', options.order]);
    if (options.cursor) params.push(['cursor', options.cursor]);
    const path = params.length > 0 ? `/api/session?${encodeParams(params)}` : '/api/session';
    return this.client.request('GET', path);
  }

  async createSession(options: {
    title?: string | null;
    agent?: string | null;
    model?: unknown;
    parentId?: string | null;
    location?: string | null;
    permissions?: unknown;
  }): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (options.title) body.title = options.title;
    if (options.agent) body.agent = options.agent;
    if (options.model !== undefined && options.model !== null) body.model = options.model;
    if (options.parentId) body.parentID = options.parentId;
    if (Array.isArray(options.permissions)) body.permissions = options.permissions;
    const directory = options.location ?? this.client.workspace() ?? null;
    if (directory && directory.trim()) {
      body.location = { directory: canonicalizeDirectory(directory) };
    }
    return this.client.request('POST', '/api/session', body);
  }

  setSessionPermissions(sessionId: string, permissions: unknown): Promise<unknown> {
    return this.client.request('PATCH', `/api/session/${sessionId}`, { permissions });
  }

  getSession(sessionId: string): Promise<unknown> {
    return this.client.request('GET', `/api/session/${sessionId}`);
  }

  updateSession(
    sessionId: string,
    updates: { title?: string | null; archived?: boolean | null }
  ): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (updates.title !== undefined && updates.title !== null) body.title = updates.title;
    if (updates.archived !== undefined && updates.archived !== null) {
      body.archived = Boolean(updates.archived);
    }
    return this.client.request('PATCH', `/api/session/${sessionId}`, body);
  }

  deleteSession(sessionId: string): Promise<unknown> {
    return this.client.request('DELETE', `/api/session/${sessionId}`);
  }

  forkSession(sessionId: string, before?: string | null): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (before) body.before = before;
    return this.client.request('POST', `/api/session/${sessionId}/fork`, body);
  }

  compactSession(sessionId: string): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/compact`, {});
  }

  getContextUsage(sessionId: string): Promise<unknown> {
    return this.client.request(
      'GET',
      `/api/experimental/session/${sessionId}/context/usage`
    );
  }

  generateFromSession(sessionId: string, prompt: string, extra?: unknown): Promise<unknown> {
    const body: Record<string, unknown> = { prompt };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'prompt') body[key] = value;
      }
    }
    return this.client.request('POST', `/api/session/${sessionId}/generate`, body);
  }

  revertStage(sessionId: string, messageId: string, files?: boolean | null): Promise<unknown> {
    const body: Record<string, unknown> = { messageID: messageId };
    if (files !== undefined && files !== null) body.files = Boolean(files);
    return this.client.request('POST', `/api/session/${sessionId}/revert/stage`, body);
  }

  revertCommit(sessionId: string): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/revert/commit`);
  }

  revertClear(sessionId: string): Promise<unknown> {
    return this.client.request('DELETE', `/api/session/${sessionId}/revert`);
  }

  async getMessages(sessionId: string): Promise<unknown> {
    const all: unknown[] = [];
    let cursor: string | null = null;
    let page = 0;
    while (true) {
      const path = cursor
        ? `/api/session/${sessionId}/message?${encodeParams([['cursor', cursor]])}`
        : `/api/session/${sessionId}/message?${encodeParams([['order', 'asc']])}`;
      const value = asRecord(await this.client.request('GET', path));
      const pageData = Array.isArray(value?.data) ? (value.data as unknown[]) : [];
      all.push(...pageData);
      const next = asString(asRecord(value?.cursor)?.next);
      if (!next || pageData.length === 0) break;
      cursor = next;
      page += 1;
      if (page > 200 || all.length > 50_000) break;
    }
    return { data: all, cursor: { previous: null, next: null } };
  }

  sendPrompt(sessionId: string, text: string, extra?: unknown): Promise<unknown> {
    const body: Record<string, unknown> = { text };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'text') body[key] = value;
      }
    }
    return this.client.request('POST', `/api/session/${sessionId}/prompt`, body);
  }

  runCommand(
    sessionId: string,
    name: string,
    text: string,
    extra?: unknown
  ): Promise<unknown> {
    const body: Record<string, unknown> = { name, text };
    const extraRecord = asRecord(extra);
    if (extraRecord) {
      for (const [key, value] of Object.entries(extraRecord)) {
        if (key !== 'name' && key !== 'text') body[key] = value;
      }
    }
    return this.client.request('POST', `/api/session/${sessionId}/command`, body);
  }

  async setSessionAgent(sessionId: string, agent: string): Promise<unknown> {
    if (!agent.trim()) throw new Error('Agent mode is required');
    return this.client.request('POST', `/api/session/${sessionId}/agent`, { agent });
  }

  setSessionModel(sessionId: string, model: unknown): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/model`, { model });
  }

  abortSession(sessionId: string): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/interrupt`);
  }

  listActiveSessions(): Promise<unknown> {
    return this.client.request('GET', '/api/session/active');
  }

  listInbox(sessionId: string): Promise<unknown> {
    return this.client.request('GET', `/api/session/${sessionId}/inbox`);
  }

  updateInbox(sessionId: string, inboxId: string, delivery: unknown): Promise<unknown> {
    return this.client.request('PATCH', `/api/session/${sessionId}/inbox/${inboxId}`, { delivery });
  }

  cancelInbox(sessionId: string, inboxId: string): Promise<unknown> {
    return this.client.request('DELETE', `/api/session/${sessionId}/inbox/${inboxId}`);
  }
}
