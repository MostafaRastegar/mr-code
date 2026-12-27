/**
 * VS Code Commands API
 *
 * Handles command registration and execution
 */

import { ExtensionHostBridge } from '../bridge';

type CommandHandler = (...args: any[]) => any;

export class CommandsAPI {
  private commands = new Map<string, { owner: string; handler: CommandHandler }>();
  private currentExtensionId: string | null = null;
  private textEditorProvider?: () => any;

  constructor(private bridge: ExtensionHostBridge) {
    // Listen for command execution requests from main app
    this.bridge.on('executeCommand', async (payload: any, respond: Function) => {
      const { command, args } = payload || {};

      const record = this.commands.get(command);
      if (record) {
        try {
          const result = await this.runWithExtension(record.owner, async () =>
            await record.handler(...(Array.isArray(args) ? args : []))
          );
          respond({ success: true, result });
        } catch (error: any) {
          console.error(`[Commands] Error executing ${command}: ${error?.message || String(error)}`);
          respond({ success: false, error: error?.message || String(error) });
        }
      } else {
        console.warn(`[Commands] Command not found: ${command}`);
        respond({ success: false, error: `Command not found: ${command}` });
      }
    });
  }

  /**
   * Register a command handler
   */
  registerCommand(command: string, callback: CommandHandler): { dispose: () => void } {
    console.error(`[Commands] Registering: ${command}`);

    const owner = this.currentExtensionId ?? '__core__';

    if (this.commands.has(command)) {
      console.warn(`[Commands] Command already registered: ${command}`);
    }

    this.commands.set(command, { owner, handler: callback });

    // Notify main app that command is available
    this.bridge.send('command-registered', { command, owner });

    return {
      dispose: () => {
        if (this.commands.delete(command)) {
          this.bridge.send('command-unregistered', { command, owner });
        }
      },
    };
  }

  setTextEditorProvider(provider: () => any): void {
    this.textEditorProvider = provider;
  }

  getCurrentExtensionId(): string | null {
    return this.currentExtensionId;
  }

  /**
   * Register a text editor command
   */
  registerTextEditorCommand(
    command: string,
    callback: (textEditor: any, edit: any, ...args: any[]) => void | Promise<void>
  ): { dispose: () => void } {
    return this.registerCommand(command, async (...args: any[]) => {
      const editor = this.textEditorProvider?.();
      if (!editor) {
        return undefined;
      }
      const result = await editor.edit(async (editBuilder: any) => {
        await callback(editor, editBuilder, ...args);
      });
      return result;
    });
  }

  /**
   * Execute a command
   */
  async executeCommand<T = any>(command: string, ...args: any[]): Promise<T> {
    const record = this.commands.get(command);
    if (record) {
      return this.runWithExtension(record.owner, async () => await record.handler(...args));
    }
    const result = (await this.bridge.request('executeCommandRequest', {
      command,
      args,
    })) as { success?: boolean; error?: string; result?: T } | null;
    if (!result || result.success === false) {
      throw new Error(result?.error || `Failed to execute command: ${command}`);
    }
    return (result.result ?? undefined) as T;
  }

  /**
   * Get all registered commands
   */
  getCommands(filterInternal?: boolean): Promise<string[]> {
    return Promise.resolve(Array.from(this.commands.keys()));
  }

  async runWithExtension<T>(extensionId: string, callback: () => T | Promise<T>): Promise<T> {
    const previous = this.currentExtensionId;
    this.currentExtensionId = extensionId;
    try {
      return await callback();
    } finally {
      this.currentExtensionId = previous;
    }
  }
}
