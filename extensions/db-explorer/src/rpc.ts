import type * as vscode from 'vscode';
import type { RpcEventMessage, RpcRequestMessage, RpcResponseMessage } from '../shared/types';

export type RpcHandler = (args: Record<string, any>) => unknown | Promise<unknown>;
export type RpcHandlers = Record<string, RpcHandler>;

export class RpcChannel {
  private readonly subscription: vscode.Disposable;

  constructor(
    private readonly webview: vscode.Webview,
    private readonly handlers: RpcHandlers,
    private readonly hub: RpcHub
  ) {
    this.subscription = webview.onDidReceiveMessage((message) => {
      void this.handle(message);
    });
    this.hub.register(this);
  }

  private async handle(message: unknown): Promise<void> {
    if (!message || typeof message !== 'object') return;
    const incoming = message as Partial<RpcRequestMessage>;
    if (incoming.type !== 'request' || typeof incoming.id !== 'number' || typeof incoming.method !== 'string') return;
    const response: RpcResponseMessage = { type: 'response', id: incoming.id, ok: true };
    try {
      const handler = this.handlers[incoming.method];
      if (!handler) throw new Error(`Unknown method: ${incoming.method}`);
      const args = incoming.args && typeof incoming.args === 'object' ? incoming.args : {};
      response.result = await handler(args as Record<string, any>);
    } catch (error) {
      response.ok = false;
      response.error = error instanceof Error ? error.message : String(error);
    }
    try {
      await this.webview.postMessage(response);
    } catch {
      // webview may have been disposed
    }
  }

  send(event: string, payload?: unknown): void {
    const message: RpcEventMessage = { type: 'event', event, payload };
    try {
      void Promise.resolve(this.webview.postMessage(message)).catch(() => undefined);
    } catch {
      // ignore
    }
  }

  dispose(): void {
    this.subscription.dispose();
    this.hub.unregister(this);
  }
}

export class RpcHub {
  private channels = new Set<RpcChannel>();

  register(channel: RpcChannel): void {
    this.channels.add(channel);
  }

  unregister(channel: RpcChannel): void {
    this.channels.delete(channel);
  }

  broadcast(event: string, payload?: unknown): void {
    for (const channel of this.channels) channel.send(event, payload);
  }
}
