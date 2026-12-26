import { canonicalizeDirectory, encodeParams } from '../util';
import { serviceAuthHeader } from '../service';

export interface ApiConnection {
  url: string;
  password: string;
  workspace: string | null;
}

export class ApiClient {
  constructor(private readonly getConnection: () => ApiConnection | null) {}

  workspace(): string | null {
    return this.getConnection()?.workspace ?? null;
  }

  withLocation(path: string, directory?: string | null): string {
    const target = directory !== undefined ? directory : this.workspace();
    if (!target || !target.trim()) return path;
    const separator = path.includes('?') ? '&' : '?';
    return `${path}${separator}${encodeParams([
      ['location[directory]', canonicalizeDirectory(target)],
    ])}`;
  }

  async request(method: string, path: string, body?: unknown): Promise<unknown> {
    const connection = this.getConnection();
    if (!connection) throw new Error('OpenCode server is not running');
    const { url, password } = connection;
    const auth = serviceAuthHeader(password);
    const response = await fetch(`${url}${path}`, {
      method,
      headers: {
        Authorization: auth,
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(120_000),
    });
    const text = await response.text();
    if (!response.ok) {
      throw new Error(`OpenCode API error (${response.status}): ${text}`);
    }
    if (!text.trim()) return null;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  }
}
