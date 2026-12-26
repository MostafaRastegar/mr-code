import type { ChildProcess } from 'node:child_process';

export interface AgentStatus {
  state: string;
  binary?: string | null;
  version?: string | null;
  workspace?: string | null;
  port?: number | null;
  error?: string | null;
}

export interface AgentDetection {
  available: boolean;
  binary?: string | null;
  version?: string | null;
  error?: string | null;
}

export interface AgentPermission {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string | null;
  metadata?: Record<string, unknown> | null;
  save?: string[] | null;
}

export type AgentEventEmitter = (event: string, payload: unknown) => void;

export interface RunningProcess {
  child: ChildProcess | null;
  url: string;
  port: number | null;
  password: string;
  workspace: string | null;
  binary: string;
  serviceId: string | null;
}
