
export interface OpenCodeAgent {
  id: string;
  name?: string;
  description?: string;
  mode?: string;
  hidden?: boolean;
  color?: string;
  model?: AgentModelRef;
  permissions?: unknown[];
  [key: string]: unknown;
}

export interface AgentModelRef {
  id: string;
  providerID: string;
  variant?: string;
}

export interface OpenCodeModelCost {
  input?: number;
  output?: number;
  cache?: { read?: number; write?: number };
  cache_read?: number;
  cache_write?: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface OpenCodeModel {
  id: string;
  modelID?: string;
  providerID?: string;
  name?: string;
  enabled?: boolean;
  status?: string;
  variants?: Array<{ id?: string; name?: string }>;
  limit?: { context?: number; output?: number };
  cost?: OpenCodeModelCost | OpenCodeModelCost[];
  [key: string]: unknown;
}

export interface OpenCodeCommand {
  name: string;
  description?: string;
}

export interface OpenCodeSkill {
  id?: string;
  name: string;
  description?: string;
  path?: string;
  content?: string;
  [key: string]: unknown;
}

export interface OpenCodeProvider {
  id?: string;
  name?: string;
  models?: Record<string, unknown> | unknown[];
  [key: string]: unknown;
}

export interface AgentFormOption {
  value?: string;
  label?: string;
  id?: string;
  [key: string]: unknown;
}

export interface AgentFormField {
  key: string;
  type: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  placeholder?: string;
  default?: unknown;
  options?: AgentFormOption[];
  custom?: boolean;
  url?: string;
  [key: string]: unknown;
}

export interface AgentForm {
  id: string;
  sessionID?: string;
  title?: string;
  fields?: AgentFormField[];
  metadata?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface AgentContextUsage {
  sessionID: string;
  usedTokens: number;
  limit: number | null;
  estimatedTotal: number;
  measured: number;
  compacted: boolean;
  compactionCount: number;
  cacheRead?: number;
  cacheWrite?: number;
}

export interface SavedPermission {
  id: string;
  projectID?: string;
  action?: string;
  resource?: string;
  time?: { created?: number; updated?: number };
  [key: string]: unknown;
}

export interface AgentInboxItem {
  id?: string;
  inboxID?: string;
  type?: string;
  item?: Record<string, unknown>;
  payload?: Record<string, unknown>;
  delivery?: unknown;
  [key: string]: unknown;
}

export type ConfigScope = 'global' | 'workspace';

export interface ConfigSourceResult {
  path: string;
  content: string;
  scope: ConfigScope;
}

export interface SessionListOptions {
  directory?: string;
  parentId?: string;
  archived?: boolean;
  search?: string;
  limit?: number;
  order?: 'asc' | 'desc';
  cursor?: string;
}

export interface PromptExtra {
  files?: Array<Record<string, unknown>>;
  agents?: Array<Record<string, unknown>>;
  skills?: Array<Record<string, unknown>>;
  delivery?: unknown;
  resume?: boolean;
  metadata?: Record<string, unknown>;
}
