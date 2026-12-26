import type { ApiClient } from './client';

export class PermissionsApi {
  constructor(private readonly client: ApiClient, private readonly onResolved: (requestId: string) => void = () => {}) {}

  listPermissions(sessionId: string): Promise<unknown> {
    return this.client.request('GET', `/api/session/${sessionId}/permission`);
  }

  async respondPermission(
    sessionId: string,
    requestId: string,
    decision: string,
    message?: string | null
  ): Promise<unknown> {
    if (!['once', 'always', 'reject'].includes(decision)) {
      throw new Error(`Invalid permission decision: ${decision}`);
    }
    const body: Record<string, unknown> = { decision };
    if (message) body.message = message;
    const result = await this.client.request(
      'POST',
      `/api/session/${sessionId}/permission/${requestId}/reply`,
      body
    );
    this.onResolved(requestId);
    return result;
  }

  listProjects(): Promise<unknown> {
    return this.client.request('GET', '/api/project');
  }

  listPendingPermissions(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/permission/request'));
  }

  listSavedPermissions(): Promise<unknown> {
    return this.client.request('GET', '/api/permission/saved');
  }

  updateSavedPermission(
    permissionId: string,
    updates: { action?: string | null; resource?: string | null }
  ): Promise<unknown> {
    const body: Record<string, unknown> = {};
    if (updates.action !== undefined && updates.action !== null) body.action = updates.action;
    if (updates.resource !== undefined && updates.resource !== null) {
      body.resource = updates.resource;
    }
    return this.client.request('PATCH', `/api/permission/saved/${permissionId}`, body);
  }

  deleteSavedPermission(permissionId: string): Promise<unknown> {
    return this.client.request('DELETE', `/api/permission/saved/${permissionId}`);
  }
}
