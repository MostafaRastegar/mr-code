import type { OpenCodeAgent, OpenCodeCommand, OpenCodeModel, OpenCodeSkill, SavedPermission } from '../../lib/agent/api';
import { parseJsonc } from '../../lib/agent/jsonc';

export const TABS = [
  { id: 'overview', label: 'Overview' },
  { id: 'models', label: 'Models' },
  { id: 'agents', label: 'Agents' },
  { id: 'profiles', label: 'Agent Profiles' },
  { id: 'commands', label: 'Commands' },
  { id: 'skills', label: 'Skills' },
  { id: 'integrations', label: 'Integrations' },
  { id: 'mcp', label: 'MCP' },
  { id: 'plugins', label: 'Plugins' },
  { id: 'permissions', label: 'Permissions' },
  { id: 'config', label: 'Config' },
] as const;

export type TabId = (typeof TABS)[number]['id'];

export interface AgentCenterProps {
  visible?: boolean;
  initialTab?: string;
  onClose: () => void;
}

export function asArray<T = unknown>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

export function textValue(value: unknown, fallback = ''): string {
  return typeof value === 'string' ? value : fallback;
}

export function methodType(method: Record<string, unknown>): string {
  const type = textValue(method.type);
  if (type) return type;
  if (method.oauth || method.url) return 'oauth';
  if (method.key) return 'key';
  if (method.command) return 'command';
  if (method.env) return 'env';
  return 'external';
}

export interface ConfigSourceState {
  path: string;
  content: string;
}

export function normalizeConfigSource(value: unknown): ConfigSourceState {
  const record = asRecord(value);
  return {
    path: textValue(record.path),
    content: textValue(record.content),
  };
}

export function safeParseConfig(source: string): Record<string, unknown> {
  try {
    return asRecord(parseJsonc(source));
  } catch {
    return {};
  }
}

export function pluginNameFromResource(resource: string): string {
  const clean = resource.replace(/[\\/]+$/, '');
  const base = clean.split(/[\\/]/).pop() || resource;
  return base.replace(/\.(ts|js|mjs|cjs)$/i, '') || base;
}

export function mcpStatusDetails(record: Record<string, unknown>): { status: string; error: string } {
  const raw = record.status;
  if (typeof raw === 'string') return { status: raw, error: '' };
  const statusRecord = asRecord(raw);
  return {
    status: textValue(statusRecord.status, 'unknown'),
    error: textValue(statusRecord.error),
  };
}

const MCP_STATUS_LABELS: Record<string, string> = {
  connected: 'Connected',
  disabled: 'Disabled',
  failed: 'Failed',
  needs_auth: 'Needs auth',
  pending: 'Starting',
  unknown: 'Unknown',
};

export function mcpStatusLabel(status: string): string {
  return MCP_STATUS_LABELS[status.toLowerCase()] ?? status.replace(/_/g, ' ');
}

export function statusTone(status: string): string {
  const normalized = status.toLowerCase();
  if (normalized.includes('fail') || normalized.includes('error')) return 'error';
  if (
    normalized.includes('auth') ||
    normalized.includes('pending') ||
    normalized.includes('starting') ||
    normalized.includes('unknown')
  ) {
    return 'warn';
  }
  if (normalized.includes('disabled') || normalized.includes('inactive') || normalized.includes('blocked')) {
    return 'off';
  }
  return 'on';
}

export function pluginResource(plugin: Record<string, unknown>): string {
  const source = asRecord(plugin.source);
  return textValue(source.target) || textValue(source.path) || textValue(plugin.id);
}

export function pluginStatus(plugin: Record<string, unknown>): string {
  const state = asRecord(plugin.state);
  return textValue(state.status, textValue(plugin.status, 'active'));
}

export function pluginSourceSummary(plugin: Record<string, unknown>): string {
  const source = asRecord(plugin.source);
  const type = textValue(source.type);
  if (type === 'local') {
    return `Local · ${textValue(source.path) || textValue(plugin.id)}`;
  }
  if (type === 'package') {
    return `Package · ${textValue(source.target) || textValue(source.spec) || textValue(plugin.id)}`;
  }
  return type ? `${type} · ${textValue(source.target) || textValue(source.spec) || textValue(plugin.id)}` : 'Installed plugin';
}

export function mcpConfigSummary(entry: Record<string, unknown>): string {
  if (Object.keys(entry).length === 0) return '';
  const type = textValue(entry.type);
  const url = textValue(entry.url);
  const commandValue = entry.command;
  const command = Array.isArray(commandValue)
    ? commandValue.map((part) => String(part)).join(' ')
    : textValue(commandValue);
  const target = url || command;
  const typeLabel = type === 'remote' ? 'Remote' : type === 'local' ? 'Local' : type;
  if (typeLabel && target) return `${typeLabel} · ${target}`;
  if (target) return target;
  if (typeLabel) return typeLabel;
  return 'Configured in OpenCode';
}


