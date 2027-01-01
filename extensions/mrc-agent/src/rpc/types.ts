import type { AgentManager } from '../opencode/manager';
import type { AutoApproveSettings, AutoApproveSettingKey } from '../autoApprove';
import type { TerminalContentSnapshot, TerminalReadOptions } from '../terminalContent';

export interface AgentModelProfile {
  providerID: string;
  id: string;
  variant?: string;
}

export type AgentModelProfileMap = Record<string, AgentModelProfile>;

export interface AgentProfileSettingsUpdate {
  enabled?: boolean;
  profiles?: Record<string, AgentModelProfile | null>;
}

export interface HostConfig {
  workspaceRoot: string | null;
  binaryPath: string;
  readPermissionPolicy: string;
  autoApprove: AutoApproveSettings;
  isolateAgentProfiles: boolean;
  agentProfiles: AgentModelProfileMap;
}

export interface HostDeps {
  manager: AgentManager;
  getWorkspaceRoot(): string | null;
  getHostConfig(): HostConfig;
  openFileDialog(multiple: boolean, title?: string): Promise<string[] | null>;
  openSettings(): Promise<void>;
  reloadWindow(): Promise<void>;
  openCenter(tab?: string): Promise<void>;
  closeCenter(): Promise<void>;
  openAgentFullscreen(): Promise<void>;
  closeAgentFullscreen(): Promise<void>;
  confirm(
    message: string,
    options: {
      level?: string;
      confirmLabel?: string;
      cancelLabel?: string;
      secondaryLabel?: string;
    }
  ): Promise<boolean | undefined>;
  input(
    prompt: string,
    options: { placeholder?: string; value?: string }
  ): Promise<string | null>;
  notify(type: string, message: string): Promise<void>;
  updateAutoApprove(
    updates: Partial<Record<AutoApproveSettingKey, boolean>>,
    scope?: 'workspace' | 'global'
  ): Promise<AutoApproveSettings>;
  updateAgentProfiles(updates: AgentProfileSettingsUpdate): Promise<HostConfig>;
  syncSessionPermissions(sessionId: string): Promise<void>;
  readFile(path: string): Promise<string>;
  openTextDocument(path: string): Promise<void>;
  readTerminalContent(options: TerminalReadOptions): Promise<TerminalContentSnapshot>;
  setBinaryPath(path: string): Promise<void>;
  runInTerminal(command: string, title?: string): Promise<void>;
  openExternal(url: string): Promise<void>;
}

export type RpcRoute = (
  args: Record<string, any>,
  deps: HostDeps
) => Promise<unknown> | unknown;

export function value<T = any>(
  args: Record<string, any>,
  key: string,
  fallback: T | null = null
): T | null {
  return args[key] === undefined || args[key] === null ? fallback : (args[key] as T);
}

export function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
