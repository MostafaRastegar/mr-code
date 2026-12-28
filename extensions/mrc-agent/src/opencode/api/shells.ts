import type { ApiClient } from './client';
import { encodeParams } from '../util';

export class ShellsApi {
  constructor(private readonly client: ApiClient) {}

  runSessionShell(sessionId: string, command: string): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/shell`, { command });
  }

  listShells(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/shell'));
  }

  runShell(command: string): Promise<unknown> {
    return this.client.request('POST', this.client.withLocation('/api/shell'), { command });
  }

  getShell(shellId: string): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation(`/api/shell/${shellId}`));
  }

  deleteShell(shellId: string): Promise<unknown> {
    return this.client.request('DELETE', this.client.withLocation(`/api/shell/${shellId}`));
  }

  getShellOutput(shellId: string, cursor?: number | null, limit?: number | null): Promise<unknown> {
    const params: Array<[string, string]> = [];
    if (cursor !== undefined && cursor !== null) params.push(['cursor', String(cursor)]);
    if (limit !== undefined && limit !== null) params.push(['limit', String(limit)]);
    const path =
      params.length > 0
        ? `/api/shell/${shellId}/output?${encodeParams(params)}`
        : `/api/shell/${shellId}/output`;
    return this.client.request('GET', this.client.withLocation(path));
  }
}
