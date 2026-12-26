import type { ApiClient } from './client';
import { encodeParams } from '../util';

export class FormsApi {
  constructor(private readonly client: ApiClient) {}

  listForms(): Promise<unknown> {
    return this.client.request('GET', this.client.withLocation('/api/form'));
  }

  listSessionForms(sessionId: string): Promise<unknown> {
    return this.client.request('GET', `/api/session/${sessionId}/form`);
  }

  getSessionForm(sessionId: string, formId: string): Promise<unknown> {
    return this.client.request('GET', `/api/session/${sessionId}/form/${formId}`);
  }

  replyForm(sessionId: string, formId: string, answer: unknown): Promise<unknown> {
    return this.client.request('POST', `/api/session/${sessionId}/form/${formId}/reply`, { answer });
  }

  cancelForm(sessionId: string, formId: string, message?: string | null): Promise<unknown> {
    const path = message
      ? `/api/session/${sessionId}/form/${formId}?${encodeParams([['message', message]])}`
      : `/api/session/${sessionId}/form/${formId}`;
    return this.client.request('DELETE', path);
  }
}
