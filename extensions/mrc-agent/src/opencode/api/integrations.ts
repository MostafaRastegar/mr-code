import type { ApiClient } from './client';

export class IntegrationsApi {
  constructor(private readonly client: ApiClient) {}

  listIntegrations(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/integration'));
  }

  getIntegration(integrationId: string): Promise<unknown> {
    return this.client.request('GET', `/api/integration/${integrationId}`);
  }

  connectIntegrationOAuth(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.client.request('POST', `/api/integration/${integrationId}/connect/oauth`, {
      methodID: methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  getIntegrationOAuthAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.client.request(
      'GET',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  completeIntegrationOAuth(
    integrationId: string,
    attemptId: string,
    code?: string | null
  ): Promise<unknown> {
    return this.client.request(
      'POST',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}/complete`,
      { code: code ?? null }
    );
  }

  cancelIntegrationOAuth(integrationId: string, attemptId: string): Promise<unknown> {
    return this.client.request(
      'DELETE',
      `/api/integration/${integrationId}/connect/oauth/${attemptId}`
    );
  }

  connectIntegrationKey(
    integrationId: string,
    key: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.client.request('POST', `/api/integration/${integrationId}/connect/key`, {
      key,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  connectIntegrationCommand(
    integrationId: string,
    methodId: string,
    label?: string | null
  ): Promise<unknown> {
    return this.client.request('POST', `/api/integration/${integrationId}/connect/command`, {
      methodID: methodId,
      label: label ?? null,
    });
  }

  getIntegrationCommandAttempt(integrationId: string, attemptId: string): Promise<unknown> {
    return this.client.request(
      'GET',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  cancelIntegrationCommand(integrationId: string, attemptId: string): Promise<unknown> {
    return this.client.request(
      'DELETE',
      `/api/integration/${integrationId}/connect/command/${attemptId}`
    );
  }

  connectIntegrationExternal(
    integrationId: string,
    methodId: string,
    answer?: unknown,
    label?: string | null
  ): Promise<unknown> {
    return this.client.request('POST', `/api/integration/${integrationId}/connect/external`, {
      methodID: methodId,
      answer: answer ?? null,
      label: label ?? null,
    });
  }

  listCredentials(): Promise<unknown> {
    return this.client.request('GET', '/api/credential');
  }

  createCredential(input: unknown): Promise<unknown> {
    return this.client.request('POST', '/api/credential', input);
  }

  updateCredential(credentialId: string, label: string): Promise<unknown> {
    return this.client.request('PATCH', `/api/credential/${credentialId}`, { label });
  }

  deleteCredential(credentialId: string): Promise<unknown> {
    return this.client.request('DELETE', `/api/credential/${credentialId}`);
  }

  activateCredential(credentialId: string): Promise<unknown> {
    return this.client.request('POST', `/api/credential/${credentialId}/activate`);
  }
}
